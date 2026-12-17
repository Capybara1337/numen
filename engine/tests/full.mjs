// A whole real model through the uploader on the local validator. Test keys only, no real money.
//   node tests/full.mjs [file]                 fresh run: the wallet starts nearly empty and is topped up in steps,
//                                              the way creator fees arrive
//   KILL_AT=0.4 node tests/full.mjs            stop dead at 40 percent (then run again with RESUME=1 to carry on)
//   RESUME=1 node tests/full.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { makeRpc } from '../lib/rpc.mjs';
import { loadSigner } from '../lib/tx.mjs';
import { shelfAddress, modelAddress } from '../lib/format.mjs';
import { Upload, hashFile } from '../lib/uploader.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const L = JSON.parse(fs.readFileSync(path.join(here, '../../carrier/tests/local.json'), 'utf8'));
const file = process.argv[2] || path.join(here, '../models/SmolLM2-135M-Instruct-Q4_K_M.gguf');
const resume = !!process.env.RESUME, killAt = Number(process.env.KILL_AT || 0);
const keyFile = path.join(here, '../../carrier/tests/keys/uploader full.json');
if (!resume || !fs.existsSync(keyFile)) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const seed = privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(-32), pub = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  fs.writeFileSync(keyFile, JSON.stringify([...seed, ...pub]));
}
const signer = await loadSigner(keyFile);
const rpc = makeRpc(L.rpc, { rps: 3000, name: 'local' });
const sha = await hashFile(file), address = modelAddress(sha);
const dir = path.join(here, '../local/state/models', address), cacheDir = path.join(here, '../local/state/cache');
if (!resume) fs.rmSync(dir, { recursive: true, force: true });
const airdrop = async lamports => { const s = await rpc.call('requestAirdrop', [signer.address, lamports]); for (let i = 0; i < 60; i++) { await new Promise(r => setTimeout(r, 300)); const st = (await rpc.call('getSignatureStatuses', [[s]])).value[0]; if (st?.confirmationStatus && st.confirmationStatus !== 'processed') return; } };
const balance = async () => (await rpc.call('getBalance', [signer.address, { commitment: 'confirmed' }])).value;
if (!resume) await airdrop(30_000_000);
const start = await balance(); let given = resume ? 0 : 30_000_000;
console.log('wallet', signer.address, 'starts with', start / 1e9, 'SOL | model', address, '|', fs.statSync(file).size, 'bytes');

const up = await new Upload({ rpc, signer, program: L.program, shelf: await shelfAddress(), file, dir, cacheDir,
  info: { name: 'SmolLM2 135M Instruct', sha256: sha, license: 'Apache 2.0', source: 'huggingface.co/bartowski/SmolLM2-135M-Instruct-GGUF' },
  cfg: { tps: Number(process.env.TPS || 400), window: 4000, readConcurrency: 48 }, ledger: e => console.log('ledger', JSON.stringify(e)) }).init();
const t0 = Date.now(); let waits = 0, lastState = '', topping = false;
const tick = setInterval(async () => {
  const p = up.p;
  if (p.state !== lastState) { console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] ${p.state} | landed ${p.landed}/${p.pieces} final ${p.final} in the air ${up.inflight.size}`); lastState = p.state; }
  if (killAt && p.landed >= p.pieces * killAt) { console.log('KILL at', p.landed, 'landed,', up.inflight.size, 'in the air'); process.exit(9); }
  if (p.state === 'waiting for fees' && !topping) { topping = true; waits++; const add = waits < 3 ? 40_000_000 : 400_000_000; await airdrop(add); given += add; console.log(`   topped up ${add / 1e9} SOL (wait number ${waits})`); topping = false; }
}, 500);
const every = setInterval(() => { const p = up.p; console.log(`   ${((Date.now() - t0) / 1000).toFixed(0)}s  ${p.state}: landed ${p.landed} final ${p.final} sent ${p.sent} resent ${p.resent} expired ${p.expired} rate ${p.rate}/s ${p.readBack && p.readBack.stage ? JSON.stringify(p.readBack) : ''}`); }, 10000);
const p = await up.run(); clearInterval(tick); clearInterval(every);
const end = await balance(), spent = start + (given - (resume ? 0 : 30_000_000)) - end;
console.log('\nDONE in', ((Date.now() - t0) / 1000).toFixed(0), 's | state', p.state);
console.log('pieces', p.pieces, 'landed', p.landed, 'final', p.final, '| sent', p.sent, 'resent', p.resent, 'expired', p.expired);
console.log('read back', JSON.stringify(p.readBack));
console.log('wallet spent this run', spent, 'lamports =', spent / 1e9, 'SOL | counted fees (all runs)', p.feesLamports, '| per GB', (spent / p.bytes * 1e9 / 1e9).toFixed(3), 'SOL');
const outFile = path.join(cacheDir, address + '.gguf');
console.log('rebuilt file hash equals the source:', (await hashFile(outFile)) === sha, '| open', p.openSig?.slice(0, 12), '| seal', p.sealSig?.slice(0, 12));
// leave the folder the way the box holds it, so the API and the site can be run against this result (README, step 5)
fs.mkdirSync(path.join(here, '../local/etc'), { recursive: true });
fs.writeFileSync(path.join(here, '../local/etc/config.json'), JSON.stringify({ mint: null, carrier: L.program, uploader: signer.address, upload: { enabled: false }, keeper: { enabled: false } }, null, 1));
fs.writeFileSync(path.join(here, '../local/state/ledger.jsonl'), JSON.stringify({ t: p.startedAt, kind: 'open', model: address, name: p.name, sig: p.openSig }) + '\n' + JSON.stringify({ t: p.sealedAt, kind: 'seal', model: address, name: p.name, sig: p.sealSig, pieces: p.pieces, bytes: p.bytes, feesLamports: p.feesLamports }) + '\n');
process.exitCode = 0;
