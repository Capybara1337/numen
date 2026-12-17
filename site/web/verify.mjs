#!/usr/bin/env node
/* numen verify: rebuild a model from Solana and check it, with nothing but ordinary RPC calls.
   One file, no dependencies, Node 20 or newer. Read it before you run it: it is short on purpose.
     node verify.mjs                              list the models on the shelf
     node verify.mjs <model address> --rpc <URL>  rebuild that model and check its hash against its address
   It trusts nothing from numen.computer. It reads transactions from the RPC you give it, keeps the pieces
   paid by the uploader wallet, puts them in order, and the SHA 256 of the result has to be the address. */
import fs from 'node:fs';
import nodeCrypto from 'node:crypto';
/* numen: the format. No dependencies, runs in Node and in a browser tab.

   A model is one file. Its address is the SHA 256 of the file, written the way Solana writes addresses.
   The file is cut into pieces of PIECE bytes. Every piece is the instruction data of one call to the carrier
   program, in one version 1 transaction, and that call names the model's address as its only account, so
   every piece of a model can be listed with one ordinary RPC call (getSignaturesForAddress).

   instruction data = "mn", version (1), kind, index (u32, little endian), then the bytes
     kind 0  PIECE  index = which piece, bytes = that piece of the file
     kind 1  OPEN   index = 0, bytes = JSON about the file (name, size, piece count, license, source)
     kind 2  SEAL   index = 0, bytes = JSON written after every piece was read back from the chain and the hash matched

   OPEN and SEAL also name the shelf address, so the list of all models is one RPC call too.
   A reader trusts nothing here: it keeps only pieces signed by the uploader wallet, puts them in order, and the
   SHA 256 of the result has to equal the model's address. */

const PIECE = 3840;
const KIND = { PIECE: 0, OPEN: 1, SEAL: 2 };
const HEADER = 8;
const MAGIC0 = 0x6d, MAGIC1 = 0x6e, VERSION = 1; // "mn": numen's records

function encodeData(kind, index, bytes) {
  const out = new Uint8Array(HEADER + bytes.length);
  out[0] = MAGIC0; out[1] = MAGIC1; out[2] = VERSION; out[3] = kind;
  out[4] = index & 255; out[5] = (index >>> 8) & 255; out[6] = (index >>> 16) & 255; out[7] = (index >>> 24) & 255;
  out.set(bytes, HEADER);
  return out;
}

function decodeData(data) {
  if (!data || data.length < HEADER || data[0] !== MAGIC0 || data[1] !== MAGIC1 || data[2] !== VERSION) return null;
  const kind = data[3];
  if (kind !== KIND.PIECE && kind !== KIND.OPEN && kind !== KIND.SEAL) return null;
  const index = (data[4] | (data[5] << 8) | (data[6] << 16) | (data[7] << 24)) >>> 0;
  return { kind, index, bytes: data.subarray(HEADER) };
}

/* ---------- base58, as Solana writes addresses and signatures ---------- */
const ALPHA = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const AMAP = new Int8Array(128).fill(-1); for (let i = 0; i < 58; i++) AMAP[ALPHA.charCodeAt(i)] = i;

function b58encode(bytes) {
  let zeros = 0; while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  const digits = [];
  for (let i = zeros; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) { carry += digits[j] << 8; digits[j] = carry % 58; carry = (carry / 58) | 0; }
    while (carry) { digits.push(carry % 58); carry = (carry / 58) | 0; }
  }
  let s = '1'.repeat(zeros);
  for (let i = digits.length - 1; i >= 0; i--) s += ALPHA[digits[i]];
  return s;
}

function b58decode(str) {
  let zeros = 0; while (zeros < str.length && str[zeros] === '1') zeros++;
  const bytes = [];
  for (let i = zeros; i < str.length; i++) {
    const c = str.charCodeAt(i), v = c < 128 ? AMAP[c] : -1;
    if (v < 0) throw new Error('not base58');
    let carry = v;
    for (let j = 0; j < bytes.length; j++) { carry += bytes[j] * 58; bytes[j] = carry & 255; carry >>= 8; }
    while (carry) { bytes.push(carry & 255); carry >>= 8; }
  }
  const out = new Uint8Array(zeros + bytes.length);
  for (let i = 0; i < bytes.length; i++) out[zeros + i] = bytes[bytes.length - 1 - i];
  return out;
}

function b64decode(s) {
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(s, 'base64'));
  const bin = atob(s), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function sha256(bytes) { return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)); }
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
const unhex = s => Uint8Array.from(s.match(/../g).map(h => parseInt(h, 16)));
const utf8 = new TextEncoder();

/** the address of a model: the SHA 256 of its file, as a Solana address */
const modelAddress = sha256hex => b58encode(unhex(sha256hex));
/** the SHA 256 a model address stands for */
const addressHash = addr => hex(b58decode(addr));
/** the one address every OPEN and SEAL record names */
async function shelfAddress() { return b58encode(await sha256(utf8.encode('numen shelf'))); }

/* ---------- a version 1 transaction, read from its raw bytes ----------
   0x81 | signers, readonly signers, readonly others | config mask u32 | lifetime 32 | instruction count | address count
   | addresses 32 each | config values | per instruction: program index, account count, data length u16
   | per instruction: account indexes, data | signatures 64 each */
function parseV1(raw) {
  if (raw[0] !== 0x81) throw new Error('not a version 1 transaction');
  const signers = raw[1]; let o = 4;
  const mask = (raw[o] | (raw[o + 1] << 8) | (raw[o + 2] << 16) | (raw[o + 3] << 24)) >>> 0; o += 4;
  o += 32;
  const nIx = raw[o++], nAddr = raw[o++];
  const addresses = []; for (let i = 0; i < nAddr; i++) { addresses.push(raw.subarray(o, o + 32)); o += 32; }
  if (mask & 3) o += 8;          // priority fee, lamports
  if (mask & 4) o += 4;          // compute unit limit
  if (mask & 8) o += 4;          // loaded accounts data size limit
  if (mask & 16) o += 4;         // heap size
  if (mask >>> 5) throw new Error('unknown config field');
  const heads = []; for (let i = 0; i < nIx; i++) { heads.push({ program: raw[o], nAcc: raw[o + 1], len: raw[o + 2] | (raw[o + 3] << 8) }); o += 4; }
  const instructions = heads.map(h => { const accounts = Array.from(raw.subarray(o, o + h.nAcc)); o += h.nAcc; const data = raw.subarray(o, o + h.len); o += h.len; return { program: addresses[h.program], accounts: accounts.map(a => addresses[a]), data }; });
  if (o + 64 * signers !== raw.length) throw new Error('length does not add up');
  return { payer: addresses[0], addresses, instructions, signature: raw.subarray(o, o + 64) };
}

const same = (a, b) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };

/** One transaction as getTransaction (encoding base64) returns it. Gives the record it carries for this model,
    or null. Kept only if it succeeded, was paid by the uploader, calls the carrier, and names the model. */
function recordOf(tx, { program, uploader, model }) {
  if (!tx || !tx.transaction || (tx.meta && tx.meta.err)) return null;
  let p; try { p = parseV1(b64decode(tx.transaction[0])); } catch { return null; }
  if (uploader && !same(p.payer, uploader)) return null;
  for (const ix of p.instructions) {
    if (!same(ix.program, program) || ix.accounts.length < 1 || !same(ix.accounts[0], model)) continue;
    const d = decodeData(ix.data); if (d) return { ...d, slot: tx.slot, blockTime: tx.blockTime ?? null };
  }
  return null;
}

/* A plain JSON RPC client: fetch, a rate limit, retries. No dependencies.
   Every call is an ordinary Solana RPC call, so any RPC provider can stand in. */

const sleep = ms => new Promise(r => setTimeout(r, ms));

function makeRpc(url, { rps = 20, retries = 6, timeout = 30000, name = '', slowMax = 8 } = {}) {
  let next = 0, id = 0, slow = 1;          // slow grows when the provider says "too many requests", up to slowMax times slower
  const stats = { calls: 0, limited: 0, errors: 0 };
  const gate = async () => { const now = Date.now(), gap = (1000 / rps) * slow; const at = Math.max(now, next); next = at + gap; if (at > now) await sleep(at - now); };
  async function post(body) {
    for (let attempt = 0; ; attempt++) {
      await gate(); stats.calls++;
      try {
        const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(timeout) });
        if (res.status === 429 || res.status >= 500) {
          if (res.status === 429) { stats.limited++; slow = Math.min(slow * 1.5, slowMax); }
          if (attempt >= retries) { const e = new Error(`rpc ${name} http ${res.status}`); e.status = res.status; e.last = true; throw e; }
          await sleep(Math.min(250 * 2 ** attempt, 8000)); continue;
        }
        slow = Math.max(1, slow * 0.95);
        return await res.json();
      } catch (e) {
        stats.errors++;
        if (e.last || attempt >= retries) throw e;
        await sleep(Math.min(250 * 2 ** attempt, 8000));
      }
    }
  }
  async function call(method, params = []) {
    const j = await post(JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }));
    if (j.error) { const e = new Error(`${method}: ${j.error.message}`); e.code = j.error.code; e.data = j.error.data; throw e; }
    return j.result;
  }
  /** several calls in one request; falls back to one by one if the provider refuses batches */
  let batchOk = true;
  async function batch(calls) {
    if (batchOk && calls.length > 1) {
      const body = calls.map(([method, params], k) => ({ jsonrpc: '2.0', id: k, method, params }));
      const j = await post(JSON.stringify(body));
      if (Array.isArray(j)) { const out = new Array(calls.length); for (const r of j) out[r.id] = r.error ? { error: r.error } : { result: r.result }; return out; }
      batchOk = false;
    }
    return Promise.all(calls.map(([m, p]) => call(m, p).then(result => ({ result }), error => ({ error }))));
  }
  return { call, batch, stats, url, get slow() { return slow; } };
}

/* Reads a model back from the chain with ordinary RPC calls only. No dependencies, runs in Node and in a browser.
   1. getSignaturesForAddress(model address): every transaction that names the model
   2. getTransaction for each one (base64, version 1 allowed)
   3. keep the records paid by the uploader wallet, put the pieces in order
   4. the SHA 256 of the result has to equal the model's address
   With bulk, steps 1 and 2 are one call per 1,000 transactions instead (getTransactionsForAddress, oldest first, full
   transactions). Only some RPC providers offer it (Helius does); a 12 GB model reads back in minutes instead of a day. */

/** every signature that names an address and did not fail, newest first */
async function listSignatures(rpc, addr, { commitment = 'finalized', onPage } = {}) {
  const out = []; let before;
  for (;;) {
    const page = await rpc.call('getSignaturesForAddress', [addr, { limit: 1000, commitment, ...(before ? { before } : {}) }]);
    for (const s of page) if (!s.err) out.push(s.signature);
    if (onPage) onPage(out.length);
    if (page.length < 1000) return out;
    before = page[page.length - 1].signature;
  }
}

/** the records of some signatures. onRecord(record, signature) for each one that counts. */
async function readRecords(rpc, sigs, { program, uploader, model, commitment = 'finalized', concurrency = 16, batch = 1, onRecord, onProgress }) {
  const want = { program: b58decode(program), uploader: uploader ? b58decode(uploader) : null, model: b58decode(model) };
  const opts = { encoding: 'base64', maxSupportedTransactionVersion: 1, commitment };
  let next = 0, done = 0; const missing = [];
  async function worker() {
    for (;;) {
      const at = next; next += batch; if (at >= sigs.length) return;
      const part = sigs.slice(at, at + batch);
      const res = part.length === 1 ? [await rpc.call('getTransaction', [part[0], opts]).then(result => ({ result }), error => ({ error }))]
        : await rpc.batch(part.map(s => ['getTransaction', [s, opts]]));
      res.forEach((r, k) => {
        if (!r || r.error || !r.result) { missing.push(part[k]); return; }
        const rec = recordOf(r.result, want); if (rec) onRecord(rec, part[k]);
      });
      done += part.length; if (onProgress) onProgress(done, sigs.length);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, Math.ceil(sigs.length / batch))) }, worker));
  return { missing };
}

/** Every successful transaction that names an address, read in pages of 1,000 full transactions, oldest first.
    onRecord(record) for each one that counts. Returns how many successful transactions there were. */
async function readAllBulk(rpc, { program, uploader, model, commitment = 'finalized', onRecord, onProgress }) {
  const want = { program: b58decode(program), uploader: uploader ? b58decode(uploader) : null, model: b58decode(model) };
  let token = null, n = 0;
  for (;;) {
    const opts = { transactionDetails: 'full', sortOrder: 'asc', limit: 1000, encoding: 'base64', maxSupportedTransactionVersion: 1, commitment, ...(token ? { paginationToken: token } : {}) };
    let res;
    for (let a = 0; ; a++) {
      try { res = await rpc.call('getTransactionsForAddress', [model, opts]); break; }
      catch (e) { if (a >= 8) throw e; await new Promise(r => setTimeout(r, 1000 * (a + 1))); }
    }
    const items = (res && res.data) || [];
    for (const tx of items) { if (tx.meta && tx.meta.err) continue; n++; const rec = recordOf(tx, want); if (rec) onRecord(rec); }
    if (onProgress) onProgress(n);
    token = res && res.paginationToken; if (!token || !items.length) return { signatures: n };
  }
}

/** Rebuild a whole model. write(offset, bytes) receives each piece; returns what was found.
    The caller hashes the result and compares it with the address. */
async function readModel(rpc, { program, uploader, model, write, commitment = 'finalized', concurrency = 16, batch = 1, onProgress, bulk = false, expect = null }) {
  let open = null, seal = null, pieces = 0, top = -1, lastLen = PIECE, firstSlot = null, lastSlot = null; const seen = new Set();
  const onRecord = rec => {
    if (rec.kind === KIND.OPEN) { try { open = JSON.parse(new TextDecoder().decode(rec.bytes)); } catch {} return; }
    if (rec.kind === KIND.SEAL) { try { seal = JSON.parse(new TextDecoder().decode(rec.bytes)); } catch {} return; }
    if (seen.has(rec.index) || rec.bytes.length > PIECE) return;
    seen.add(rec.index); pieces++; write(rec.index * PIECE, rec.bytes);
    if (rec.slot) { if (firstSlot === null || rec.slot < firstSlot) firstSlot = rec.slot; if (lastSlot === null || rec.slot > lastSlot) lastSlot = rec.slot; }   // the blocks it lives in
    if (rec.index > top) { top = rec.index; lastLen = rec.bytes.length; }
  };
  let sigs, retry = [];
  if (bulk) {
    const r = await readAllBulk(rpc, { program, uploader, model, commitment, onRecord, onProgress: n => onProgress && onProgress({ stage: 'reading', done: n, of: expect || n, pieces }) });
    sigs = { length: r.signatures };
  } else {
    sigs = await listSignatures(rpc, model, { commitment, onPage: n => onProgress && onProgress({ stage: 'listing', signatures: n }) });
    retry = sigs; let rounds = 0;
    while (retry.length && rounds++ < 4) {
      const r = await readRecords(rpc, retry, { program, uploader, model, commitment, concurrency, batch, onRecord,
        onProgress: (d, t) => onProgress && onProgress({ stage: 'reading', done: d, of: t, pieces }) });
      retry = r.missing;
    }
  }
  const expected = open && Number.isInteger(open.pieces) ? open.pieces : top + 1;
  const absent = []; for (let i = 0; i < expected; i++) if (!seen.has(i)) absent.push(i);
  return { signatures: sigs.length, open, seal, pieces, expected, absent, unread: retry.length, bytes: top < 0 ? 0 : top * PIECE + lastLen, firstSlot, lastSlot };
}

/* ---------- the tool ---------- */

const CARRIER = 'numen4Ds6zEKMPZLiFKzWuRZRBmhB4KQnc8EYRz2NEj', UPLOADER = '4mtV2hAvvJuoxY8V6uq9Cayh2ugq2bNzjnYFRuj2XRNr';
const args = process.argv.slice(2), opt = (n, or) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : or; };
const model = args[0] && !args[0].startsWith('--') ? args[0] : null;
const url = opt('rpc', 'https://api.mainnet-beta.solana.com'), carrier = opt('carrier', CARRIER), uploader = opt('uploader', UPLOADER);
const rpc = makeRpc(url, { rps: Number(opt('rps', url.includes('api.mainnet-beta') ? 4 : 25)) });
if (args.includes('--help')) { console.log('node verify.mjs                      list the models on the shelf\nnode verify.mjs <model address>      rebuild that model from the chain and check its hash\n  --rpc URL     your Solana RPC (the public one works but is slow)\n  --rps N       calls a second your RPC allows\n  --out FILE    where to write it (default <address>.gguf, or .tar for the file of code and canon)'); process.exit(0); }
console.log('carrier ', carrier, '\nuploader', uploader, '\nrpc     ', new URL(url).host);
if (!model) {
  const shelf = await shelfAddress(), sigs = await listSignatures(rpc, shelf), seen = new Map();
  for (const s of sigs) {
    const tx = await rpc.call('getTransaction', [s, { encoding: 'base64', maxSupportedTransactionVersion: 1, commitment: 'finalized' }]); if (!tx || (tx.meta && tx.meta.err)) continue;
    let p; try { p = parseV1(b64decode(tx.transaction[0])); } catch { continue; }
    if (b58encode(p.payer) !== uploader) continue;
    for (const ix of p.instructions) { if (b58encode(ix.program) !== carrier) continue; const d = decodeData(ix.data); if (!d || d.kind === KIND.PIECE) continue;
      const addr = b58encode(ix.accounts[0]), e = seen.get(addr) || {}; try { Object.assign(e, d.kind === KIND.OPEN ? { open: JSON.parse(new TextDecoder().decode(d.bytes)) } : { sealed: true }); } catch {} seen.set(addr, e); }
  }
  console.log('\nmodels on the shelf (' + shelf + '):'); for (const [a, e] of seen) console.log(' ', a, e.sealed ? 'sealed ' : 'open   ', e.open ? e.open.name + ', ' + (e.open.format || 'gguf') + ', ' + e.open.bytes + ' bytes, ' + e.open.pieces + ' pieces' : '');
  if (!seen.size) console.log('  none yet');
} else {
let out = opt('out', model + '.part'); const fd = fs.openSync(out, 'w'); let last = 0;
const r = await readModel(rpc, { program: carrier, uploader, model, concurrency: Number(opt('parallel', 16)), write: (off, b) => fs.writeSync(fd, b, 0, b.length, off),
  onProgress: s => { if (Date.now() - last > 2000) { last = Date.now(); console.log(s.stage === 'listing' ? '  listing transactions: ' + s.signatures : '  reading: ' + s.done + ' of ' + s.of + ' transactions, ' + s.pieces + ' pieces'); } } });
fs.closeSync(fd);
if (!args.includes('--out')) { const ext = r.open && /^[a-z0-9]{1,8}$/.test(r.open.format || '') ? r.open.format : 'gguf'; fs.renameSync(out, model + '.' + ext); out = model + '.' + ext; }   // weights: .gguf, numen's code and canon: .tar
const sum = await new Promise((res, rej) => { const h = nodeCrypto.createHash('sha256'); fs.createReadStream(out).on('data', d => h.update(d)).on('end', () => res(h.digest('hex'))).on('error', rej); });
const got = modelAddress(sum);
console.log('\ntransactions that name the model:', r.signatures, '\npieces found:', r.pieces, 'of', r.expected, r.absent.length ? '(missing ' + r.absent.length + ')' : '', r.unread ? '(' + r.unread + ' transactions could not be read, run again)' : '');
console.log('bytes:', fs.statSync(out).size, '\nsha256:', sum, '\nas an address:', got, '\nsealed by the uploader:', r.seal ? 'yes' : 'not yet');
console.log(got === model ? '\nMATCH. The file ' + out + ' is exactly the model at this address.' : '\nNO MATCH. The file is not the model at this address' + (r.absent.length || r.unread ? ' (pieces are missing).' : '.'));
process.exitCode = got === model ? 0 : 1;
}
