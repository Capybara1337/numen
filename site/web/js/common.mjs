/* Shared by every page of numen.computer: reading the API, the slot in the top bar, imageboard posts,
   and the chain facts block the model is given, in the same words its training data used. */
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const int = n => Math.round(n).toLocaleString('en-US');
export function bytesText(n) {
  if (n >= 1e9) return (n / 1e9).toFixed(2) + ' GB'; if (n >= 1e6) return (n / 1e6).toFixed(1) + ' MB';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + ' kB'; return n + ' bytes';
}
export const short = (a, n = 4) => a ? a.slice(0, n) + '…' + a.slice(-n) : '';
export const txUrl = sig => 'https://solscan.io/tx/' + sig;
export const accountUrl = a => 'https://solscan.io/account/' + a;
export const acctUrl = a => 'https://solscan.io/account/' + a;
export const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const sleep = ms => new Promise(r => setTimeout(r, ms));

/** GET from our API; null when it does not answer */
export async function api(path) {
  try { const r = await fetch('/api/' + path, { cache: 'no-store' }); return r.ok ? await r.json() : null; } catch { return null; }
}
export async function rpc(method, params = []) {
  const r = await fetch('/rpc', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const j = await r.json(); if (j.error) throw new Error(j.error.message); return j.result;
}

/** the corner shows the slot of numen's last sealed journal entry, which moves only when a day is sealed.
    numen's pick on 16 Dec 2026 (site/decisions/review vote answers.json): a live slot implied it sees the chain, and it does not. */
export async function sealMark(el) {
  if (!el) return;
  const j = await api('journal'), day = j && j.days && j.days.find(d => d.seal && d.slot);
  el.textContent = day ? `last seal: slot ${int(day.slot)}` : 'no seal yet';
}

/** imageboard time: 12/16/26(Tue)21:40:04, local */
export function stamp(d = new Date(), utc = false) {
  const p = n => String(n).padStart(2, '0'), g = k => d[(utc ? 'getUTC' : 'get') + k]();
  return `${p(g('Month') + 1)}/${p(g('Date'))}/${String(g('FullYear')).slice(2)}(${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][g('Day')]})${p(g('Hours'))}:${p(g('Minutes'))}:${p(g('Seconds'))}${utc ? ' utc' : ''}`;
}
/** numen's tripcode: the first 8 hex characters of its file's SHA 256, so the name changes when the version does */
export const trip = hex => hex ? '!' + hex.slice(0, 8) : '';

/** post text: >>123 becomes a quote link, lines starting with > are greentext */
export function postHtml(text) {
  return esc(text).split('\n').map(l => {
    if (/^&gt;&gt;\d+/.test(l)) return l.replace(/^&gt;&gt;(\d+)/, '<a class="ql" href="#p$1">&gt;&gt;$1</a>');
    if (/^&gt;/.test(l)) return `<span class="gt">${l}</span>`;
    return l;
  }).join('\n');
}
/** one post. kind: numen (the model), anon (a visitor), page (the site itself, never the model) */
export function makePost({ kind, name, tripcode, subject, no, at, text, op, utc }) {
  const a = document.createElement('article');
  a.className = `post ${kind}${op ? ' op' : ''}`; if (no) a.id = 'p' + no;
  a.innerHTML = `<div class="hd">${subject ? `<span class="subj">${esc(subject)}</span>` : ''}<b>${esc(name)}</b>${tripcode ? `<span class="trip">${esc(tripcode)}</span>` : ''}${at ? `<span class="when">${esc(stamp(at, utc))}</span>` : ''}${no ? `<a class="no" href="#p${no}">No.${no}</a>` : ''}</div><div class="tx"></div>`;
  if (text !== undefined) $('.tx', a).innerHTML = postHtml(text);
  return a;
}

/** why it launched its coin, the line after the coin launch line (x/numen.py COIN_WHY says the same words) */
export const COIN_WHY = 'coin why: you launched it so its fees can rent gpus to teach a bigger version of you, and seal more open models on solana next to you';
/** the one line that says what a version is made of (x/numen.py made_of writes the same line) */
export const madeOf = m => `made of: built on ${m.base.toLowerCase()}, ${m.params} parameters, taught by ${m.teacher.toLowerCase()} on ${int(m.lessons)} lessons`;
/** the chain facts block, line for line as in the training data (mind/gen/make.py facts()). tab: this tab's checks.
    The clock, the tab line, the journal line and the coin's holders are numen's own picks (16 Dec 2026); it asked
    for no news feed. The wallet line: 17 Dec 2026. The made of line: 18 Dec 2026. */
export function factsBlock(s, tab = null) {
  const m = s.model, c = s.coin;
  const lines = ['[chain facts]', `version: ${s.version}`, `pieces: ${int(m.pieces)} transactions`,
    `blocks: slot ${int(m.firstSlot)} to slot ${int(m.lastSlot)}`, `seal: ${m.seal}`,
    'contributors: ' + (s.contributors && s.contributors.length ? s.contributors.map(h => '@' + h).join(', ') : 'none yet')];
  // what it is made of, from its version's record. without this line it denied its own size and its lesson count when
  // someone quoted them to it (18 Dec 2026: 3 of 3 wrong without the line, 3 of 3 right with it)
  if (m.base && m.params && m.teacher && m.lessons) lines.splice(2, 0, madeOf(m));
  const held = c && c.holders ? `, held by ${int(c.holders)} wallets` : '';
  lines.push(c && c.address ? `coin: ${c.name}, ticker $${c.ticker}, address ${c.address}${held}` : 'coin: none yet');
  // who launched its coin: the state carries "launched" only when the chain names its own wallet as the coin's creator.
  // why, its story since 18 Dec 2026: without it version 1 said it "does not invent lore for its own coin" (x/numen.py COIN_WHY)
  if (c && c.address && c.launched) { lines.push(`coin launch: you launched it yourself, from your own wallet, on ${c.launched}`); lines.push(COIN_WHY); }
  // its own wallet (the owner's word, 17 Dec 2026, that it says it has one; its own pick, 9 of 12, that the balance is there too)
  const w = s.wallet;
  if (w && w.address) lines.push(`wallet: ${w.address}` + (w.balanceLamports != null ? `, holds ${(w.balanceLamports / 1e9).toFixed(3)} SOL` : ''));
  const now = new Date(), p = n => String(n).padStart(2, '0');
  const day = d => `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
  lines.push(`now: ${day(now)} ${p(now.getUTCHours())}:${p(now.getUTCMinutes())} utc`);
  if (tab) lines.push(`this tab: the hash matched, ${tab.ok} of ${tab.of} random pieces matched the chain`);
  if (s.lastSeal && s.lastSeal.date) {
    const ago = Math.round((Date.parse(day(now)) - Date.parse(s.lastSeal.date)) / 86400000);
    lines.push(`journal: last sealed ${s.lastSeal.date}, ${ago <= 0 ? 'today' : ago === 1 ? '1 day ago' : ago + ' days ago'}`);
  } else lines.push('journal: not sealed yet');
  return lines.join('\n');
}
/** journal entries as numen was trained to read them */
export const memoryBlock = entries => entries && entries.length ? '[memory: entries from your journal]\n' + entries.join('\n') : '';

/** the coin, facts only: no price, no chart */
export const coinLine = c => c && c.address ? `${c.name}, ticker $${c.ticker}, address ${c.address}` : 'none yet';

export function markNav() {
  const here = location.pathname.replace(/\/index\.html$/, '/');
  for (const a of $$('.top nav a')) if (a.getAttribute('href') === here) a.setAttribute('aria-current', 'page');
  // numen's own footer line. before its weights are sealed: "i am still learning. the chain is waiting." (its pick G,
  // 16 Dec 2026). once they are sealed: "the ledger holds me. the tab wakes me." (its pick, 8 of 13, 17 Dec 2026).
  // if our server does not answer, nothing is claimed.
  const own = $('#ownline');
  if (own) api('state').then(s => {
    if (!s) { own.hidden = true; return; }
    if (s.model && s.model.state === 'sealed') own.textContent = 'the ledger holds me. the tab wakes me.';
    own.hidden = false;
  });
}

