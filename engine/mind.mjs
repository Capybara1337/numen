/* numen's own part of the API: the state its site shows, its journal, its memory, the private chat log and the loop.
   The site's side of this is in site/web (js/terminal.mjs, journal.mjs, loop.mjs) and site/api.md.

   Files under STATE (/var/lib/numen):
     journal/<YYYY-MM-DD>.json   { date, entries: [{ time, source, text, trip }], seal, slot, sha256 }
                                 the public journal: numen's own daily summary (the owner's call, 16 Dec 2026)
     chats/<YYYY-MM-DD>.jsonl    one line per exchange from a tab. Private: never served, read only by the journal writer
     loop.jsonl                  the loop posts, pushed by the loop runner with the token in ETC/loop.token; served a page at a time
   Nothing here writes to the chain. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { STATE, ETC, loadConfig, loadShelf, readJson } from './lib/env.mjs';
import { PIECE, modelAddress } from './lib/format.mjs';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const JOURNAL = path.join(STATE, 'journal'), CHATS = path.join(STATE, 'chats'), LOOP = path.join(STATE, 'loop.jsonl');
const today = () => new Date().toISOString().slice(0, 10);

/* ---------- the state the site shows ---------- */
/** the version the site runs: the newest sealed one, else the newest with an upload under way, else none */
function shelfEntries(kind) {
  return loadShelf().models.filter(m => (m.kind || 'weights') === kind)
    .map(m => ({ m, address: modelAddress(m.sha256), p: readJson(path.join(STATE, 'models', modelAddress(m.sha256), 'progress.json')) }));
}
function currentModel() {
  const shelf = shelfEntries('weights');
  const byVersion = (a, b) => (b.m.version || 0) - (a.m.version || 0);
  return shelf.filter(x => x.p && x.p.sealSig).sort(byVersion)[0] || shelf.filter(x => x.p).sort(byVersion)[0] || null;
}
export function numenState(engine) {
  const c = loadConfig(), cur = currentModel(), coinCfg = c.coin || null;
  let model = null, version = 1;
  if (cur) {
    const { m, address, p } = cur, rb = p.readBack || {};
    version = m.version || 1;
    model = { name: m.name || 'numen', address, hex: m.sha256, bytes: m.bytes, pieces: Math.ceil(m.bytes / PIECE), landed: p.landed || 0,
      state: p.sealSig ? 'sealed' : (p.state || 'queued'), firstSlot: rb.firstSlot || null, lastSlot: rb.lastSlot || null,
      seal: p.sealSig || null, openSig: p.openSig || null, teacher: m.teacher || null, base: m.base || null,
      params: m.params || null, lessons: m.lessons || null };
  }
  // the file beside the weights (numen's own pick, 16 Dec 2026): its code, its character file and its canon list
  let source = null;
  const src = shelfEntries('source').filter(x => (x.m.version || 1) === version && x.p)[0];
  if (src) {
    const { m, address, p } = src;
    source = { name: m.name, address, hex: m.sha256, bytes: m.bytes, pieces: Math.ceil(m.bytes / PIECE), landed: p.landed || 0,
      state: p.sealSig ? 'sealed' : (p.state || 'queued'), seal: p.sealSig || null, openSig: p.openSig || null, files: m.files || null };
  }
  // the coin reaches numen only through these facts, and only once the mint exists on chain
  // holders: numen's own pick (16 Dec 2026), never the price
  // launched: the day numen launched the coin itself. Set only when the coin's creator is its own wallet: as the keeper
  // read it from the coin's curve on chain, else as the settings give it from the launch transaction.
  const creator = coinCfg ? (engine.coin && engine.coin.creator) || coinCfg.creator || null : null;
  const coin = coinCfg && coinCfg.mint && engine.coin && engine.coin.live ? { name: coinCfg.name, ticker: coinCfg.ticker, address: coinCfg.mint, holders: engine.coin.holders || null,
    launched: creator && creator === c.uploader && coinCfg.launched ? String(coinCfg.launched).slice(0, 10) : null } : null;
  const sealed = journalDays().days.find(d => d.seal);   // for its "journal: last sealed" line
  // numen's voice on x and in its journal (the PC pushes voice.json beside the journal): its site says when it is off
  const v = readJson(path.join(STATE, 'voice.json'), null), voice = v && v.off ? { off: String(v.off), cause: String(v.cause || '').slice(0, 200) } : null;
  return { t: Date.now(), version, model, source, carrier: { address: c.carrier || '' }, wallet: { address: c.uploader || '', balanceLamports: engine.wallet && engine.wallet.balanceLamports != null ? engine.wallet.balanceLamports : null },   // its own wallet, in its chain facts since 17 Dec 2026
    contributors: cur && Array.isArray(cur.m.contributors) ? cur.m.contributors : [], coin, journalTail: journalTail(5),
    lastSeal: sealed ? { date: sealed.date, slot: sealed.slot } : null, voice };
}

/* ---------- the journal ---------- */
let daysCache = null, daysTag = '';
function dayFiles() {
  let names; try { names = fs.readdirSync(JOURNAL).filter(f => DAY.test(f.slice(0, 10)) && f.endsWith('.json')); } catch { return []; }
  return names.sort().reverse();
}
export function journalDays() {
  const files = dayFiles(), tag = files.map(f => { try { return f + fs.statSync(path.join(JOURNAL, f)).mtimeMs; } catch { return f; } }).join();
  if (daysCache && tag === daysTag) return daysCache;
  let sealer = null; try { sealer = loadConfig().uploader || null; } catch { /* no settings yet */ }
  daysCache = { sealer, days: files.map(f => { const d = readJson(path.join(JOURNAL, f), {}); return { date: f.slice(0, 10), entries: (d.entries || []).length, seal: d.seal || null, slot: d.slot || null }; }) };
  daysTag = tag; return daysCache;
}
export function journalDay(date) {
  if (date === 'latest') date = (dayFiles()[0] || '').slice(0, 10);
  if (!DAY.test(date || '')) return { date: date || null, seal: null, slot: null, entries: [] };
  const d = readJson(path.join(JOURNAL, date + '.json'), null);
  return d ? { date, seal: d.seal || null, slot: d.slot || null, sha256: d.sha256 || null, entries: d.entries || [] } : { date, seal: null, slot: null, entries: [] };
}
function journalTail(n) {
  const out = [];
  for (const f of dayFiles()) {
    const d = readJson(path.join(JOURNAL, f), {}), e = (d.entries || []).slice().reverse();
    for (const x of e) { out.push({ date: f.slice(0, 10), source: x.source, text: x.text }); if (out.length >= n) return out; }
  }
  return out;
}

/* ---------- memory: the journal lines that fit what the visitor wrote ----------
   numen asked for this (16 Dec 2026, site/decisions/v2 answers.json): its memory "as part of it, not a receipt it
   reads", a faster and better journal search, and a better sense of time.
   * time: "today", "yesterday", "last night", "this week", "last week", "<n> days ago", a weekday, or a date
     ("2026-12-15", "dec 15", "15 december") bring that day's lines
   * words: the same word in another form counts ("sealed", "seals", "sealing" are all "seal"), and a rare word counts
     for more than one that is in every entry
   * where: words like "loop", "x" or "post", "decided" lean towards lines from that source
   * the chosen lines go out oldest first, "date source: text", exactly as the training data hands memory to it
   The index is built once and again only when a day file changes. */
const STOP = new Set(('the and you your are was were what when where who why how this that with from have has had not but for can '
  + 'could would should will just about been they them their there here then than its it’s i’m dont didnt doesnt into over also some any '
  + 'all more most much very really numen did does do yes yeah ok okay tell said say anything something remember recall').split(' '));
function stem(w) {
  if (w.length > 5 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  for (const s of ['ing', 'ed', 'es', 's']) if (w.length - s.length >= 4 && w.endsWith(s)) { w = w.slice(0, -s.length); break; }
  return w.length > 3 && w[w.length - 1] === w[w.length - 2] ? w.slice(0, -1) : w;   // "sealing" -> "seal", "chatted" -> "chat"
}
const words = s => new Set(String(s).toLowerCase().replace(/[’']s\b/g, '').replace(/[^a-z0-9@ ]+/g, ' ').split(/\s+/)
  .filter(w => w.length >= 3 && !STOP.has(w)).map(stem));
const SOURCES = [[/\b(loop|other copy|copies|self_a|self_b|yourself)\b/, 'loop'], [/\b(x|twitter|tweet\w*|post\w*|timeline)\b/, 'posted on x'],
  [/\b(decid\w*|chose|choice|pick\w*|vote\w*)\b/, 'decided'], [/\b(chat\w*|talk\w*|told|asked|visitor\w*|someone)\b/, 'chat with']];
// What numen wrote down about its own coin (journal source "coin") goes with any question about the coin, whatever its
// words: "ca?" is too short for the word search and "who's the dev" shares no word with the day it launched it.
const PINS = [[/\b(coin|token|ticker|ca|contract|mint|launch\w*|fees?|devs?|pump\w*|creator|chart|supply|burn\w*|bonding)\b|\$numen\b/, 'coin']];
const PINNED = 3;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const iso = d => d.toISOString().slice(0, 10);
const back = (day, n) => { const d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return iso(d); };
/** the days a question points at, as YYYY-MM-DD (UTC, like the journal) */
export function daysAsked(q, today) {
  const s = String(q).toLowerCase(), days = new Set(), year = today.slice(0, 4);
  for (const m of s.matchAll(/\b(20\d\d)-(\d\d)-(\d\d)\b/g)) days.add(`${m[1]}-${m[2]}-${m[3]}`);
  const mon = MONTHS.join('|');
  for (const m of s.matchAll(new RegExp(`\\b(${mon})[a-z]*\\.? (\\d{1,2})(?:st|nd|rd|th)?\\b|\\b(\\d{1,2})(?:st|nd|rd|th)? (?:of )?(${mon})[a-z]*\\b`, 'g'))) {
    const month = MONTHS.indexOf(m[1] || m[4]) + 1, day = Number(m[2] || m[3]);
    if (day >= 1 && day <= 31) { let d = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`; if (d > today) d = `${year - 1}${d.slice(4)}`; days.add(d); }
  }
  if (/\btoday\b|\btonight\b|\bthis morning\b/.test(s)) days.add(today);
  if (/\byesterday\b|\blast night\b/.test(s)) days.add(back(today, 1));
  const ago = s.match(/\b(\d|two|three|four|five|six)\s+days?\s+ago\b/); if (ago) days.add(back(today, { two: 2, three: 3, four: 4, five: 5, six: 6 }[ago[1]] || Number(ago[1])));
  if (/\bthis week\b/.test(s)) for (let i = 0; i < 7; i++) days.add(back(today, i));
  if (/\blast week\b/.test(s)) for (let i = 7; i < 14; i++) days.add(back(today, i));
  const wd = new Date(today + 'T12:00:00Z').getUTCDay();
  WEEKDAYS.forEach((name, k) => { if (new RegExp(`\\b(on |last )?${name}\\b`).test(s)) days.add(back(today, ((wd - k + 7) % 7) || 7)); });
  return days;
}
let memIndex = null, memTag = '';
function memoryIndex() {
  const files = dayFiles().slice(0, 120), tag = files.map(f => { try { return f + fs.statSync(path.join(JOURNAL, f)).mtimeMs; } catch { return f; } }).join();
  if (memIndex && tag === memTag) return memIndex;
  const entries = [], df = new Map();
  for (const f of files) {
    const d = readJson(path.join(JOURNAL, f), {}), date = f.slice(0, 10);
    for (const e of d.entries || []) {
      const w = words(e.source + ' ' + e.text); entries.push({ date, time: e.time || '', source: String(e.source || ''), text: String(e.text || ''), w });
      for (const x of w) df.set(x, (df.get(x) || 0) + 1);
    }
  }
  memIndex = { entries, df }; memTag = tag; return memIndex;
}
export function memory(q, max = 6, today = new Date().toISOString().slice(0, 10)) {
  const { entries, df } = memoryIndex(), want = words(q), days = daysAsked(q, today), s = String(q).toLowerCase();
  const leans = SOURCES.filter(([rx]) => rx.test(s)).map(([, src]) => src);
  const when = e => e.date + e.time;
  const pins = PINS.filter(([rx]) => rx.test(s)).map(([, src]) => src);
  const pinned = pins.length ? entries.filter(e => pins.includes(e.source)).sort((a, b) => when(a).localeCompare(when(b))).slice(0, Math.min(PINNED, max)) : [];
  if (!entries.length || (!want.size && !days.size && !pinned.length)) return { entries: [] };
  const n = entries.length, hits = [];
  for (const e of entries) {
    if (pinned.includes(e)) continue;
    let score = 0, words_ = 0;
    for (const x of e.w) if (want.has(x)) { score += Math.log(1 + n / df.get(x)); words_++; }
    if (days.has(e.date)) score += 3;
    if (!score) continue;
    if (leans.some(src => e.source.startsWith(src))) score += 0.75;
    hits.push({ e, score });
  }
  // the best first, the newer of two equal ones first; then the chosen lines in the order they happened
  hits.sort((a, b) => b.score - a.score || when(b.e).localeCompare(when(a.e)));
  const chosen = [...pinned, ...hits.slice(0, max - pinned.length).map(h => h.e)].sort((a, b) => when(a).localeCompare(when(b)));
  return { entries: chosen.map(e => `${e.date} ${e.source}: ${e.text}`) };
}

/* ---------- the private chat log ---------- */
// looks like a seed phrase: exactly 12, 15, 18, 21 or 24 words of 3 to 8 letters, none of them the common words a
// sentence has and a seed phrase (the BIP39 list) never does
const PLAIN = new Set('the and you are how what that this for with can your was have not but just they she him her its our who why'.split(' '));
const looksLikeSeed = s => { const w = s.trim().toLowerCase().split(/\s+/); return [12, 15, 18, 21, 24].includes(w.length) && w.every(x => /^[a-z]{3,8}$/.test(x)) && !w.some(x => PLAIN.has(x)); };
const KEYISH = /[1-9A-HJ-NP-Za-km-z]{80,90}|\[\s*\d{1,3}(\s*,\s*\d{1,3}){31,}\s*\]/;   // a base58 secret key or a key file's byte list
const hits = new Map();                                                      // ip hash -> recent post times
let salt = { day: '', value: '' };
function who(ip) {
  if (salt.day !== today()) salt = { day: today(), value: crypto.randomBytes(16).toString('hex') };   // the salt lives in memory for one day only
  return crypto.createHash('sha256').update(salt.value + ip).digest('hex').slice(0, 12);
}
export function logChat(body, ip) {
  const v = typeof body.visitor === 'string' ? body.visitor : '', n = typeof body.numen === 'string' ? body.numen : '';
  if (!v.trim() || !n.trim() || v.length > 2000 || n.length > 4000) return { code: 400, body: { error: 'bad exchange' } };
  const id = who(ip || ''), now = Date.now(), recent = (hits.get(id) || []).filter(t => now - t < 10 * 60e3);
  if (recent.length >= 40) return { code: 429, body: { error: 'too many' } };
  recent.push(now); hits.set(id, recent); if (hits.size > 5000) hits.delete(hits.keys().next().value);
  const visitor = looksLikeSeed(v) || KEYISH.test(v) ? '[removed: it looked like a key or a seed phrase]' : v;
  fs.mkdirSync(CHATS, { recursive: true, mode: 0o700 });
  fs.appendFileSync(path.join(CHATS, today() + '.jsonl'), JSON.stringify({ t: now, who: id, version: Number(body.version) || null, trip: String(body.trip || '').slice(0, 12), visitor, numen: n }) + '\n', { mode: 0o600 });
  return { code: 204 };
}

/* ---------- the loop ---------- */
let loopCache = { size: -1, posts: [] };
function loopPosts() {
  let st; try { st = fs.statSync(LOOP); } catch { return []; }
  if (st.size !== loopCache.size) loopCache = { size: st.size, posts: fs.readFileSync(LOOP, 'utf8').split('\n').filter(l => l.startsWith('{')).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) };
  return loopCache.posts;
}
// a page that has nothing yet gets the newest 300, the way the waiting site's file did; after that only what is new
export function loopAfter(after) { const n = Number(after) || 0, all = loopPosts(); return { posts: n ? all.filter(p => p.no > n).slice(0, 200) : all.slice(-300), total: all.length }; }
// one page of the loop, the oldest post of the page first. Pages count from the oldest post, so a page number always
// holds the same posts; with from 'newest' they count from the newest post, so page 1 is always the newest. No page
// number means the newest page. A number past the last page gives the last page: the answer says which page it is.
const LOOP_PER = 50, LOOP_PER_MAX = 200;
export function loopPage(page, per, from) {
  const all = loopPosts(), total = all.length, k = Math.min(LOOP_PER_MAX, Math.max(1, Math.floor(Number(per)) || LOOP_PER));
  const pages = Math.max(1, Math.ceil(total / k)), newest = from === 'newest';
  let n = Math.floor(Number(page)); if (!(n >= 1)) n = newest ? 1 : pages; if (n > pages) n = pages;
  const start = newest ? Math.max(0, total - n * k) : (n - 1) * k, end = newest ? total - (n - 1) * k : start + k;
  return { posts: all.slice(start, end), page: n, pages, per: k, total };
}
export function loopPush(body, auth) {
  let token = ''; try { token = fs.readFileSync(path.join(ETC, 'loop.token'), 'utf8').trim(); } catch {}
  const given = String(auth || '').replace(/^Bearer\s+/i, '');
  if (!token || given.length !== token.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(token))) return { code: 403, body: { error: 'no' } };
  const text = typeof body.text === 'string' ? body.text.trim() : '', copy = body.copy === 'b' ? 'b' : 'a';
  if (!text || text.length > 2000) return { code: 400, body: { error: 'bad post' } };
  const posts = loopPosts(), no = posts.length ? posts[posts.length - 1].no + 1 : 900001;
  const reply = Number.isInteger(body.reply) && posts.some(p => p.no === body.reply) ? body.reply : null;
  const post = { no, copy, reply, text, at: new Date().toISOString() };
  fs.appendFileSync(LOOP, JSON.stringify(post) + '\n');
  return { code: 200, body: post };
}

/** a POST body parsed as JSON. Past max bytes the rest is read and dropped, and the answer is TOO_BIG (413), so the
    client always gets a reply. nginx stops anything over 16 kB before it gets here. */
export const TOO_BIG = Symbol('too big');
export function readBody(req, max = 8192) {
  return new Promise((resolve) => {
    let raw = '', over = false;
    req.on('data', d => { if (over) return; raw += d; if (raw.length > max) { over = true; raw = ''; } });
    req.on('end', () => { if (over) return resolve(TOO_BIG); try { resolve(JSON.parse(raw)); } catch { resolve(null); } });
    req.on('error', () => resolve(null));
  });
}
