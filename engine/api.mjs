// numen API: everything the site shows, read from the engine's state folder, plus a narrow relay so a
// browser can read our own records from Solana without ever seeing the RPC key.
//
//   GET  /api/state               what numen's site shows: version, model, chain facts, coin, the journal's tail (mind.mjs)
//   GET  /api/journal             the journal's days; /api/journal/<YYYY-MM-DD> or /latest, one day's entries
//   GET  /api/memory?q=<text>     journal lines that share words with what a visitor wrote
//   GET  /api/loop?after=<n>      the loop's posts after post n
//   GET  /api/loop?page=<n>&per=<k>   one page of the loop, with the count of pages and posts
//   POST /api/log                 one exchange from a tab, kept privately for the journal writer
//   POST /api/loop/push           a loop post from the loop runner (Bearer token in ETC/loop.token)
//   GET  /api/engine              the engine's own state: the coin's fees, the wallet, the carrier, the shelf with progress
//   GET  /api/wall/<model>        2 bits a piece: 0 not yet, 1 landed, 2 final
//   GET  /api/piece/<model>/<i>   the transaction that carries piece i
//   GET  /api/ledger              the last fee claims and model records
//   POST /rpc                     getTransaction, getSignaturesForAddress (our addresses), getAccountInfo (the carrier),
//                                 getBalance (the uploader wallet), getSlot. Nothing else passes.
// pm2 app numen-api on 127.0.0.1:8660; nginx puts it behind https and limits each visitor.
// NUMEN_SITE_DIR=<folder> also serves the site and the model files, for a local test without nginx.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { STATE, CODE, rpcUrl, loadConfig, loadShelf, readJson, log } from './lib/env.mjs';
import { PIECE, modelAddress, shelfAddress, b58encode, b64decode } from './lib/format.mjs';
import { numenState, journalDays, journalDay, memory, logChat, loopAfter, loopPage, loopPush, readBody, TOO_BIG } from './mind.mjs';

const PORT = Number(process.env.NUMEN_API_PORT || 8660);
const SITE = process.env.NUMEN_SITE_DIR || '';
const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/, SIG = /^[1-9A-HJ-NP-Za-km-z]{80,90}$/;
const SHELF = await shelfAddress();
const TAB_MAX_BYTES = 2_000_000_000;   // a bigger model does not fit in a browser tab's memory (WebAssembly)
const ADDR = readJson(path.join(CODE, 'addresses.json'), {});
let UPSTREAM = null; try { UPSTREAM = rpcUrl(); } catch { log({ event: 'no RPC key: chain reads are off' }); }

async function upstream(method, params) {
  const r = await fetch(UPSTREAM, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(20000) });
  return r.json();
}

/* ---------- what the chain says about the carrier and the wallet, refreshed in the background ---------- */
const chain = { balance: null, carrier: null, programData: null, mintLive: null, at: 0 };
async function watchChain() {
  if (!UPSTREAM) return;
  try {
    const c = loadConfig();
    const bal = await upstream('getBalance', [c.uploader, { commitment: 'confirmed' }]); if (bal.result) chain.balance = bal.result.value;
    if (!chain.carrier || !chain.carrier.onChain || Date.now() - chain.carrier.at > 60000) {
      const a = await upstream('getAccountInfo', [c.carrier, { encoding: 'base64', commitment: 'confirmed' }]);
      if (a.result && a.result.value && a.result.value.executable) {
        const pd = b58encode(b64decode(a.result.value.data[0]).subarray(4, 36)); chain.programData = pd;
        const d = await upstream('getAccountInfo', [pd, { encoding: 'base64', dataSlice: { offset: 0, length: 45 }, commitment: 'confirmed' }]);
        const b = d.result && d.result.value ? b64decode(d.result.value.data[0]) : null;
        const key = b && b[12] === 1 ? b58encode(b.subarray(13, 45)) : null;
        chain.carrier = { onChain: true, programData: pd, changeKey: b ? (key && key !== '11111111111111111111111111111111' ? key : 'none') : null, at: Date.now() };
      } else if (a.result) chain.carrier = { onChain: false, at: Date.now() };
    }
    if (chain.mintLive !== true) { const m = await upstream('getAccountInfo', [c.mint, { encoding: 'base64', dataSlice: { offset: 0, length: 0 } }]); if (m.result) chain.mintLive = !!m.result.value; }
    chain.at = Date.now();
  } catch (e) { /* next round */ }
}
watchChain(); setInterval(watchChain, 5000);

/* ---------- state ---------- */
let stateCache = null, stateAt = 0;
function buildState() {
  const c = loadConfig(), keeper = readJson(path.join(STATE, 'keeper.json'), {}), upl = readJson(path.join(STATE, 'uploader.json'), {});
  const totals = { bytes: 0, pieces: 0, feesLamports: 0, sealed: 0, models: 0 };
  // a quiet model is left out until its upload has started
  const models = loadShelf().models.filter(m => !m.quiet || fs.existsSync(path.join(STATE, 'models', modelAddress(m.sha256), 'progress.json'))).map(m => {
    const address = modelAddress(m.sha256), pieces = Math.ceil(m.bytes / PIECE), p = readJson(path.join(STATE, 'models', address, 'progress.json'));
    const landed = p ? p.landed : 0;
    totals.models++; totals.pieces += landed; totals.bytes += Math.min(landed * PIECE, m.bytes); if (p) totals.feesLamports += p.feesLamports || 0; if (p && p.sealSig) totals.sealed++;
    return { address, name: m.name, by: m.by, quant: m.quant, file: m.file, source: m.source, license: m.license, notice: m.notice || null, licenseUrl: m.licenseUrl || null, bytes: m.bytes, pieces, sha256: m.sha256,
      state: p ? p.state : 'queued', landed, final: p ? p.final : 0, inflight: p ? p.inflight : 0, rate: p && Date.now() - p.updatedAt < 15000 ? p.rate : 0,
      feesLamports: p ? p.feesLamports : 0, startedAt: p ? p.startedAt : null, openSig: p ? p.openSig : null, sealSig: p ? p.sealSig : null, sealedAt: p ? p.sealedAt : null,
      readBack: p && p.readBack ? { ok: p.readBack.ok, stage: p.readBack.stage, done: p.readBack.done, of: p.readBack.of, signatures: p.readBack.signatures, seconds: p.readBack.seconds } : null,
      kind: m.kind || 'weights', format: m.format || 'gguf',
      ready: !!(p && p.sealSig) && fs.existsSync(path.join(STATE, 'cache', address + '.' + (m.format || 'gguf'))),
      tab: m.bytes <= TAB_MAX_BYTES };   // small enough to run inside a browser tab
  });
  return { t: Date.now(), piece: PIECE,
    coin: { mint: c.mint, live: keeper.live ?? chain.mintLive ?? false, creator: keeper.creator ?? null, holders: keeper.holders ?? null, split: keeper.split ?? null, dueLamports: keeper.due ?? null, claimedLamports: keeper.claimedLamports || 0, projectLamports: keeper.othersLamports || 0, claims: keeper.claims || 0, lastClaim: keeper.lastClaim || null, keeper: keeper.state || 'off', keeperAt: keeper.t || null },
    wallet: { address: c.uploader, balanceLamports: chain.balance ?? keeper.balance ?? null },
    project: (c.project || ADDR.project) ? { address: c.project || ADDR.project, bps: c.projectBps ?? ADDR.projectBps ?? 1000 } : null,   // the share of the fees that pays for the RPC and the server
    carrier: { address: c.carrier, shelf: SHELF, onChain: chain.carrier ? chain.carrier.onChain : null, changeKey: chain.carrier ? chain.carrier.changeKey ?? null : null, programData: chain.programData },
    uploader: { state: upl.state || 'off', model: upl.model || null, at: upl.t || null, bytes: upl.bytes, of: upl.of },
    totals, models };
}
function getState() { if (!stateCache || Date.now() - stateAt > 800) { stateCache = JSON.stringify(buildState()); stateAt = Date.now(); } return stateCache; }
let numenCache = null, numenAt = 0;
function getNumenState() { if (!numenCache || Date.now() - numenAt > 800) { numenCache = JSON.stringify(numenState(buildState())); numenAt = Date.now(); } return numenCache; }

/* ---------- wall and pieces ---------- */
const wallCache = new Map();
function wall(address) {
  const file = path.join(STATE, 'models', address, 'status.bin'); let st; try { st = fs.statSync(file); } catch { return null; }
  const tag = `"${st.mtimeMs.toFixed(0)}.${st.size}"`, hit = wallCache.get(address); if (hit && hit.tag === tag) return hit;
  const s = fs.readFileSync(file), out = Buffer.alloc(Math.ceil(s.length / 4));
  for (let i = 0; i < s.length; i++) out[i >> 2] |= (s[i] & 3) << ((i & 3) * 2);
  const v = { tag, body: out }; wallCache.set(address, v); return v;
}
function piece(address, i) {
  const dir = path.join(STATE, 'models', address); let fd;
  try {
    const n = fs.statSync(path.join(dir, 'status.bin')).size; if (i < 0 || i >= n) return null;
    const one = Buffer.alloc(1), sig = Buffer.alloc(64);
    fd = fs.openSync(path.join(dir, 'status.bin'), 'r'); fs.readSync(fd, one, 0, 1, i); fs.closeSync(fd);
    fd = fs.openSync(path.join(dir, 'sigs.bin'), 'r'); fs.readSync(fd, sig, 0, 64, i * 64); fs.closeSync(fd);
    return { index: i, state: one[0], sig: one[0] ? b58encode(sig) : null };
  } catch { return null; }
}
function ledgerTail(n = 80) {
  try {
    const file = path.join(STATE, 'ledger.jsonl'), size = fs.statSync(file).size, len = Math.min(size, 64 * 1024), b = Buffer.alloc(len), fd = fs.openSync(file, 'r');
    fs.readSync(fd, b, 0, len, size - len); fs.closeSync(fd);
    return b.toString('utf8').split('\n').filter(l => l.startsWith('{')).slice(-n).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).reverse();
  } catch { return []; }
}

/* ---------- the relay ---------- */
function allowed(method, params) {
  const c = loadConfig(), first = Array.isArray(params) ? params[0] : undefined, o = (Array.isArray(params) && params[1]) || {};
  switch (method) {
    case 'getTransaction': return typeof first === 'string' && SIG.test(first) ? { ttl: Infinity, params: [first, { encoding: 'base64', maxSupportedTransactionVersion: 1, commitment: 'confirmed' }] } : null;
    case 'getSignaturesForAddress': {
      const ok = first === SHELF || first === c.uploader || loadShelf().models.some(m => modelAddress(m.sha256) === first); if (!ok) return null;
      const q = { limit: Math.max(1, Math.min(1000, o.limit | 0 || 1000)), commitment: 'confirmed' }; if (typeof o.before === 'string' && SIG.test(o.before)) q.before = o.before;
      return { ttl: 4000, params: [first, q] };
    }
    case 'getAccountInfo': return first === c.carrier || (chain.programData && first === chain.programData) ? { ttl: 30000, params: [first, { encoding: 'base64', dataSlice: { offset: 0, length: 45 }, commitment: 'confirmed' }] } : null;
    case 'getBalance': return first === c.uploader ? { ttl: 3000, params: [first, { commitment: 'confirmed' }] } : null;
    case 'getSlot': return { ttl: 2000, params: [{ commitment: 'confirmed' }] };
    default: return null;
  }
}
const cache = new Map(), flying = new Map();
function remember(key, ttl, body) { cache.set(key, { at: Date.now(), ttl, body }); if (cache.size > 1500) cache.delete(cache.keys().next().value); }
function relay(req, res) {
  const reply = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(obj)); };
  let raw = '';
  req.on('data', d => { raw += d; if (raw.length > 2048) req.destroy(); });
  req.on('end', async () => {
    let q; try { q = JSON.parse(raw); } catch { return reply(400, { error: 'bad json' }); }
    if (Array.isArray(q) || !q || typeof q.method !== 'string') return reply(400, { error: 'one call at a time' });
    const id = q.id ?? 1; let rule = null; try { rule = allowed(q.method, q.params); } catch {}
    if (!rule || !UPSTREAM) return reply(403, { jsonrpc: '2.0', id, error: { code: -32601, message: 'not relayed' } });
    const key = q.method + JSON.stringify(rule.params), hit = cache.get(key);
    if (hit && Date.now() - hit.at < hit.ttl) return reply(200, { ...hit.body, id });
    try {
      if (!flying.has(key)) flying.set(key, upstream(q.method, rule.params).finally(() => flying.delete(key)));
      const body = await flying.get(key);
      if (!body.error && !(q.method === 'getTransaction' && body.result == null)) remember(key, rule.ttl, body);
      reply(200, { ...body, id });
    } catch (e) { reply(502, { jsonrpc: '2.0', id, error: { code: -32000, message: 'upstream failed' } }); }
  });
}

/* ---------- local test only: the site and the model files, with the headers nginx sends in production ---------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.gguf': 'application/octet-stream', '.txt': 'text/plain; charset=utf-8' };
function serveFile(res, file) {
  let st; try { st = fs.statSync(file); if (st.isDirectory()) { file = path.join(file, 'index.html'); st = fs.statSync(file); } } catch { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'content-length': st.size, 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp', 'cache-control': 'no-store' });
  fs.createReadStream(file).pipe(res);
}

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x'), p = url.pathname;
  const json = (code, body, extra = {}) => { if (code === 204) { res.writeHead(204, { 'cache-control': 'no-store' }); return res.end(); } res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
  const ip = req.headers['x-real-ip'] || req.socket.remoteAddress || '';   // nginx sets X-Real-IP
  try {
    if (p === '/rpc') return req.method === 'POST' ? relay(req, res) : json(405, { error: 'POST only' });
    if (p === '/api/log' || p === '/api/loop/push') {
      if (req.method !== 'POST') return json(405, { error: 'POST only' });
      return void readBody(req).then(body => {
        if (body === TOO_BIG) return json(413, { error: 'too large' });
        if (!body || typeof body !== 'object') return json(400, { error: 'bad json' });
        const r = p === '/api/log' ? logChat(body, ip) : loopPush(body, req.headers.authorization);
        json(r.code, r.body);
      }).catch(e => { log({ event: 'error', path: p, error: String(e.message || e).slice(0, 200) }); json(500, { error: 'server error' }); });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(405, { error: 'GET only' });
    if (p === '/api/state') return json(200, getNumenState());
    if (p === '/api/engine') return json(200, getState());
    if (p === '/api/journal') return json(200, journalDays());
    let j = p.match(/^\/api\/journal\/(latest|\d{4}-\d{2}-\d{2})$/);
    if (j) return json(200, journalDay(j[1]));
    if (p === '/api/memory') return json(200, memory((url.searchParams.get('q') || '').slice(0, 400)));
    if (p === '/api/loop') { const q = url.searchParams; return json(200, q.has('page') || q.has('per') ? loopPage(q.get('page'), q.get('per'), q.get('from')) : loopAfter(q.get('after'))); }
    if (p === '/api/ledger') return json(200, ledgerTail());
    let m = p.match(/^\/api\/wall\/([^/]+)$/);
    if (m) { if (!B58.test(m[1])) return json(400, { error: 'bad address' }); const w = wall(m[1]); if (!w) return json(404, { error: 'no such model yet' });
      if (req.headers['if-none-match'] === w.tag) { res.writeHead(304, { etag: w.tag }); return res.end(); }
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-cache', etag: w.tag, 'content-length': w.body.length }); return res.end(w.body); }
    m = p.match(/^\/api\/piece\/([^/]+)\/(\d{1,9})$/);
    if (m) { if (!B58.test(m[1])) return json(400, { error: 'bad address' }); const r = piece(m[1], Number(m[2])); return r ? json(200, r) : json(404, { error: 'no such piece' }); }
    if (SITE) {
      m = p.match(/^\/models\/([1-9A-HJ-NP-Za-km-z]{32,44})\.(gguf|tar)$/);
      if (m) return serveFile(res, path.join(STATE, 'cache', m[1] + '.' + m[2]));
      const file = path.normalize(path.join(SITE, decodeURIComponent(p))); if (!file.startsWith(path.normalize(SITE))) return json(400, { error: 'bad path' });
      return serveFile(res, file);
    }
    json(404, { error: 'not found' });
  } catch (e) { log({ event: 'error', path: p, error: String(e.message || e).slice(0, 200) }); json(500, { error: 'server error' }); }
}).listen(PORT, '127.0.0.1', () => log({ event: 'api listening', port: PORT, site: SITE || undefined }));
