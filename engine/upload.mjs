// numen uploader: walks the queue (shelf.json) and puts one model after the other on the chain,
// paid from the uploader wallet, at the pace the wallet's SOL allows. See lib/uploader.mjs for how one model goes up.
//
// It does nothing until config.json says  "upload": { "enabled": true }  and stops cleanly when that is turned off.
// pm2 app numen-uploader. Settings /etc/numen/config.json, wallet /etc/numen/uploader.json.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ETC, STATE, rpcUrl, loadConfig, loadShelf, readJson, writeJson, ledger, log } from './lib/env.mjs';
import { makeRpc } from './lib/rpc.mjs';
import { loadSigner } from './lib/tx.mjs';
import { modelAddress, shelfAddress } from './lib/format.mjs';
import { Upload, hashFile } from './lib/uploader.mjs';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const FILES = path.join(STATE, 'files'), CACHE = path.join(STATE, 'cache');
const say = o => writeJson(path.join(STATE, 'uploader.json'), { t: Date.now(), ...o });

/* The direct way out: mn-tpu (engine/tpu) hands each signed piece straight to the current and next leaders over QUIC,
   so no RPC send limit applies. It answers nothing per piece; what landed is learned from getSignatureStatuses as for
   every other way out, and a piece that does not land is sent again. Settings: upload.tpu = { enabled, rate, rpc, fanout, bin }. */
let tpu = null, tpuAt = 0, tpuStats = null;
function tpuStart(t) {
  if (tpu && tpu.exitCode === null) return tpu;
  if (Date.now() - tpuAt < 10000) return null;
  tpuAt = Date.now();
  const bin = t.bin || path.join(path.dirname(new URL(import.meta.url).pathname), 'bin', 'mn-tpu');
  const child = spawn(bin, [t.rpc || 'https://api.mainnet-beta.solana.com', String(t.fanout || 2)], { stdio: ['pipe', 'pipe', 'pipe'] });
  child.on('error', e => log({ event: 'mn-tpu could not start', error: String(e.message || e) }));
  child.on('exit', code => { log({ event: 'mn-tpu stopped', code }); if (tpu === child) tpu = null; });
  child.stdin.on('error', () => {});
  let out = ''; child.stdout.on('data', d => { out += d; let k; while ((k = out.indexOf('\n')) >= 0) { const l = out.slice(0, k); out = out.slice(k + 1); try { tpuStats = JSON.parse(l); } catch {} } });
  let err = ''; child.stderr.on('data', d => { err += d; let k; while ((k = err.indexOf('\n')) >= 0) { const l = err.slice(0, k); err = err.slice(k + 1); if (l.trim()) log({ event: 'mn-tpu', line: l.slice(0, 300) }); } });
  log({ event: 'mn-tpu started', bin, rate: t.rate });
  return (tpu = child);
}
const tpuWay = t => ({ name: 'tpu', rate: t.rate || 50, stats: () => tpuStats, rpc: { call: async (method, params) => {
  const c = tpuStart(t); if (!c || !c.stdin.writable) throw new Error('mn-tpu is not running');
  c.stdin.write(params[0] + '\n'); return null;
} } });

const checked = new Set();   // files whose hash this run has already checked
/** the model's file, byte for byte from its public source; kept only if size and hash are right */
async function ensureFile(m, note) {
  fs.mkdirSync(FILES, { recursive: true });
  const file = path.join(FILES, m.file), part = file + '.part';
  if (fs.existsSync(file) && fs.statSync(file).size === m.bytes) {
    // a file put there by hand (numen's own files have no public source) is hashed before a single piece is paid for:
    // a copy damaged on the way would otherwise go up whole and fail only at the read back
    if (!checked.has(file)) { if ((await hashFile(file)) !== m.sha256) throw new Error('the file in files/ does not have the hash the shelf names: ' + m.file); checked.add(file); }
    return file;
  }
  for (let attempt = 0; attempt < 20; attempt++) {
    const have = fs.existsSync(part) ? fs.statSync(part).size : 0;
    if (have < m.bytes) {
      const res = await fetch(m.url, { headers: have ? { range: `bytes=${have}-` } : {}, redirect: 'follow' });
      if (!res.ok || (have && res.status !== 206)) { if (have && res.status === 200) fs.rmSync(part); else { await sleep(5000); } continue; }
      const out = fs.createWriteStream(part, { flags: have ? 'a' : 'w' }); let got = have, last = 0;
      try { for await (const chunk of res.body) { if (!out.write(chunk)) await new Promise(r => out.once('drain', r)); got += chunk.length; if (Date.now() - last > 1500) { last = Date.now(); note({ state: 'fetching the file from its source', bytes: got, of: m.bytes }); } } } catch { /* carries on below with a range request */ }
      await new Promise(r => out.end(r));
    }
    if (fs.statSync(part).size < m.bytes) continue;
    if (fs.statSync(part).size === m.bytes && (await hashFile(part)) === m.sha256) { fs.renameSync(part, file); return file; }
    log({ event: 'downloaded file has the wrong size or hash, fetching again', model: m.name }); fs.rmSync(part);
  }
  throw new Error('could not fetch ' + m.file);
}

async function main() {
  const signer = await loadSigner(process.env.NUMEN_WALLET || path.join(ETC, 'uploader.json'));
  const shelf = await shelfAddress();
  log({ event: 'uploader started', wallet: signer.address });
  let cfgAt = 0, cfg = null;
  const config = () => { if (!cfg || Date.now() - cfgAt > 3000) { try { cfg = loadConfig(); } catch {} cfgAt = Date.now(); } return cfg; };
  const enabled = () => !!(config().upload && config().upload.enabled);
  let lastState = '';
  const note = o => { say({ wallet: signer.address, ...o }); if (o.state !== lastState) { lastState = o.state; log({ event: 'state', ...o }); } };

  for (;;) {
    try {
      const c = config(), u = { tps: 5, rps: 40, ...(c.upload || {}) };
      if (c.uploader && c.uploader !== signer.address) { note({ state: 'held: the wallet file is not the uploader wallet named in the settings' }); await sleep(15000); continue; }
      if (!enabled()) { note({ state: 'held' }); await sleep(4000); continue; }
      const rpc = makeRpc(rpcUrl(), { rps: u.rps, name: 'read' });
      // every way out has its own allowance of sends a second: the main RPC key (upload.tps), then any more the settings
      // name in upload.extraSendRpcs, each as "https://..." or { "url": "https://...", "rps": 3 }
      const way = (name, url, rate) => ({ name, rate, rpc: makeRpc(url, { rps: 400, retries: 0, slowMax: 1, timeout: 12000, name }) });
      const senders = [way('main', process.env.NUMEN_SEND_RPC || rpcUrl(), u.tps), ...(u.extraSendRpcs || []).map((x, i) => way('extra ' + (i + 1), typeof x === 'string' ? x : x.url, (x && x.rps) || u.extraSendRps || 3))];
      if (u.tpu && u.tpu.enabled) { tpuStart(u.tpu); senders.push(tpuWay(u.tpu)); }
      const total = senders.reduce((a, s) => a + s.rate, 0);
      const prog = await rpc.call('getAccountInfo', [c.carrier, { encoding: 'base64', dataSlice: { offset: 0, length: 0 } }]);
      if (!prog.value || !prog.value.executable) { note({ state: 'held: the carrier program is not on the chain yet' }); await sleep(15000); continue; }
      const next = loadShelf().models.find(m => { const p = readJson(path.join(STATE, 'models', modelAddress(m.sha256), 'progress.json')); return !(p && p.sealSig); });
      if (!next) { note({ state: 'the queue is done' }); await sleep(30000); continue; }
      // until the coin is on the chain only the first model goes up (upload.modelsBeforeLaunch, 1 unless set):
      // what is left in the wallet is kept, so the wall is moving from the first minute of launch day
      const sealed = loadShelf().models.filter(m => m.kind !== 'source').filter(m => { const p = readJson(path.join(STATE, 'models', modelAddress(m.sha256), 'progress.json')); return p && p.sealSig; }).length;
      if (c.mint && next.kind !== 'source' && sealed >= (u.modelsBeforeLaunch ?? 1)) {   // numen's code and canon never wait
        const coin = await rpc.call('getAccountInfo', [c.mint, { encoding: 'base64', dataSlice: { offset: 0, length: 0 } }]);
        if (!coin.value) { note({ state: 'waiting for the coin to go live' }); await sleep(8000); continue; }
      }
      const address = modelAddress(next.sha256);
      const file = await ensureFile(next, o => note({ model: address, name: next.name, ...o }));
      const up = await new Upload({ rpc, senders, signer, program: c.carrier, shelf, file, dir: path.join(STATE, 'models', address), cacheDir: CACHE,
        info: { name: next.name, sha256: next.sha256, license: next.license, source: next.source, format: next.format, about: next.about },
        cfg: { tps: total, window: u.window || Math.max(400, total * 90), priorityFeeLamports: u.priorityFeeLamports || 0, reserveLamports: u.reserveLamports ?? 3_000_000, readConcurrency: u.readConcurrency || 12,
          keepCopy: next.keep ?? (next.bytes <= (u.keepCopyMaxBytes ?? 2_500_000_000)), dropSourceAbove: u.dropSourceAbove ?? 2_000_000_000, bulkRead: !!u.bulkRead },
        log: (...a) => log({ event: a.join(' '), model: address }), ledger, stop: () => !enabled() }).init();
      note({ state: 'working', model: address, name: next.name });
      const p = await up.run();
      log({ event: p.sealSig ? 'sealed' : 'stopped', model: address, name: next.name, landed: p.landed, pieces: p.pieces });
      if (p.sealSig) fs.rmSync(file, { force: true });      // the copy rebuilt from the chain (cache/) is the one that is served
    } catch (e) {
      log({ event: 'error', error: String(e.stack || e).slice(0, 600) }); note({ state: 'error, trying again', error: String(e.message || e).slice(0, 200) }); await sleep(10000);
    }
  }
}
main();
