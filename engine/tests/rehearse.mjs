// Launch day rehearsal (docs/launch day.md, step 2): the real uploader program (upload.mjs), a real shelf, the local
// validator. Test keys only, no real money. The shelf's files go up in order, the way they will on mainnet: the soul
// first, then the weights. KILL_AT stops the uploader dead once the biggest file has that share landed, then starts
// it again, to prove the restart: nothing may be sent twice and the hash must still be equal.
//   node tests/rehearse.mjs <shelf.json> <folder with the files> [state folder]
//   KILL_AT=0.4 node tests/rehearse.mjs ...
// shelf.json is { "models": [ <entries as they will stand in engine/shelf.json> ] }. Start carrier/localnet.sh first.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeRpc } from '../lib/rpc.mjs';
import { loadSigner } from '../lib/tx.mjs';
import { modelAddress } from '../lib/format.mjs';
import { hashFile } from '../lib/uploader.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const [shelfFile, filesDir, stateArg] = process.argv.slice(2);
if (!shelfFile || !filesDir) { console.log('usage: node tests/rehearse.mjs <shelf.json> <folder with the files> [state folder]'); process.exit(2); }
const L = JSON.parse(fs.readFileSync(path.join(here, '../../carrier/tests/local.json'), 'utf8'));
const root = path.resolve(stateArg || path.join(here, '../local/rehearsal'));
const ETC = path.join(root, 'etc'), STATE = path.join(root, 'state'), keyFile = path.join(here, '../../carrier/tests/keys/uploader.json');
const killAt = Number(process.env.KILL_AT || 0), sleep = ms => new Promise(r => setTimeout(r, ms));
const shelf = JSON.parse(fs.readFileSync(shelfFile, 'utf8'));
const signer = await loadSigner(keyFile), rpc = makeRpc(L.rpc, { rps: 3000, name: 'local' });

fs.rmSync(root, { recursive: true, force: true });
fs.mkdirSync(ETC, { recursive: true }); fs.mkdirSync(path.join(STATE, 'files'), { recursive: true });
for (const m of shelf.models) {
  const src = path.join(filesDir, m.file); if (!fs.existsSync(src)) { console.log('missing file:', src); process.exit(2); }
  if (fs.statSync(src).size !== m.bytes || (await hashFile(src)) !== m.sha256) { console.log('the shelf entry does not match the file:', m.file); process.exit(2); }
  fs.copyFileSync(src, path.join(STATE, 'files', m.file));
}
fs.writeFileSync(path.join(root, 'shelf.json'), JSON.stringify(shelf, null, 1));
fs.writeFileSync(path.join(ETC, 'config.json'), JSON.stringify({ mint: null, carrier: L.program, uploader: signer.address,
  upload: { enabled: true, tps: Number(process.env.TPS || 400), rps: 3000, window: 4000, readConcurrency: 48 }, keeper: { enabled: false } }, null, 1));

const airdrop = async lamports => { const s = await rpc.call('requestAirdrop', [signer.address, lamports]); for (let i = 0; i < 60; i++) { await sleep(300); const st = (await rpc.call('getSignatureStatuses', [[s]])).value[0]; if (st?.confirmationStatus) return; } throw new Error('the airdrop did not land'); };
const need = shelf.models.reduce((a, m) => a + (Math.ceil(m.bytes / 3840) + 2) * 5000, 0) + 50_000_000;
await airdrop(need);
const balance = async () => (await rpc.call('getBalance', [signer.address, { commitment: 'confirmed' }])).value;
const start = await balance();
console.log('wallet', signer.address, 'holds', start / 1e9, 'SOL | carrier', L.program, '| state', root);

const env = { ...process.env, NUMEN_ETC: ETC, NUMEN_STATE: STATE, NUMEN_RPC: L.rpc, NUMEN_SHELF: path.join(root, 'shelf.json'), NUMEN_WALLET: keyFile };
const out = fs.openSync(path.join(root, 'uploader.log'), 'a');
let child = null, kills = 0;
const startChild = () => { child = spawn(process.execPath, [path.join(here, '../upload.mjs')], { env, stdio: ['ignore', out, out] }); child.on('exit', c => { if (child && child.killed !== true) console.log('uploader exited, code', c); }); };
const prog = m => { try { return JSON.parse(fs.readFileSync(path.join(STATE, 'models', modelAddress(m.sha256), 'progress.json'), 'utf8')); } catch { return null; } };
const big = shelf.models.reduce((a, m) => (m.bytes > a.bytes ? m : a));
startChild();
const t0 = Date.now(); let last = '';
for (;;) {
  await sleep(1000);
  const ps = shelf.models.map(prog), line = shelf.models.map((m, i) => `${m.name}: ${ps[i] ? `${ps[i].state} ${ps[i].landed}/${ps[i].pieces}` : 'queued'}`).join(' | ');
  if (line !== last && (Date.now() - t0) % 10000 < 1000 || ps.every(p => p && p.sealSig)) { console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] ${line}`); last = line; }
  const pb = prog(big);
  if (killAt && !kills && pb && pb.landed >= pb.pieces * killAt && !pb.sealSig) {
    kills++; console.log(`HARD STOP at ${pb.landed} of ${pb.pieces} landed (${big.name}); starting the uploader again in 5 s`);
    const c = child; child = null; c.kill('SIGKILL'); await sleep(5000); startChild();
  }
  if (ps.every(p => p && p.sealSig)) break;
  if (child && child.exitCode !== null && child.exitCode !== undefined) { console.log('the uploader stopped by itself: see', path.join(root, 'uploader.log')); process.exit(1); }
}
await sleep(4000); { const c = child; child = null; c.kill(); }
const end = await balance(); let fails = 0;
console.log('\nDONE in', ((Date.now() - t0) / 1000).toFixed(0), 's | hard stops', kills, '| wallet spent', (start - end) / 1e9, 'SOL');
for (const m of shelf.models) {
  const p = prog(m), address = modelAddress(m.sha256), copy = path.join(STATE, 'cache', address + '.' + (m.format || 'gguf'));
  const same = fs.existsSync(copy) && (await hashFile(copy)) === m.sha256;
  const open = await rpc.call('getTransaction', [p.openSig, { encoding: 'json', maxSupportedTransactionVersion: 1, commitment: 'confirmed' }]);
  const ok = !!p.sealSig && same && p.landed === p.pieces && p.readBack && p.readBack.ok;
  if (!ok) fails++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${m.name} | ${address} | pieces ${p.landed}/${p.pieces} | sent ${p.sent} resent ${p.resent} expired ${p.expired} | read back ${JSON.stringify(p.readBack)} | the copy rebuilt from the chain equals the file: ${same} | open ${p.openSig?.slice(0, 12)} (found: ${!!open}) seal ${p.sealSig?.slice(0, 12)}`);
}
console.log(fails ? 'REHEARSAL FAILED' : 'REHEARSAL PASSED: every file sealed, read back from the chain and equal to its source');
fs.closeSync(out); process.exitCode = fails ? 1 : 0;
