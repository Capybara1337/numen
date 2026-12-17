// The uploader against an RPC that behaves like a real one: it takes only so many sends a second and refuses the rest
// ("too many requests"), and some sends it takes never reach the chain. Local validator, test keys, no real money.
//   node tests/limited.mjs            2 MB of random bytes, two senders (5 and 3 a second allowed, asked for 7 and 3)
//   BYTES=4000000 node tests/limited.mjs   long enough for lost sends to expire and be cut and sent again
//   DROP=1 node tests/limited.mjs          as for a big model: source deleted before the read back, no copy kept
// It has to end sealed, with the hash equal, and with no piece on the chain twice.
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
const work = path.join(here, '../local/limited'); fs.rmSync(work, { recursive: true, force: true }); fs.mkdirSync(work, { recursive: true });
const file = path.join(work, 'random.bin'); fs.writeFileSync(file, crypto.randomBytes(Number(process.env.BYTES || 2_000_000)));
const keyFile = path.join(work, 'wallet.json');
{ const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  fs.writeFileSync(keyFile, JSON.stringify([...privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(-32), ...publicKey.export({ format: 'der', type: 'spki' }).subarray(-32)])); }
const signer = await loadSigner(keyFile);
const rpc = makeRpc(L.rpc, { rps: 3000, name: 'local' });
const drop = await rpc.call('requestAirdrop', [signer.address, 1_000_000_000]);
for (let i = 0; i < 60; i++) { await new Promise(r => setTimeout(r, 300)); const st = (await rpc.call('getSignatureStatuses', [[drop]])).value[0]; if (st?.confirmationStatus && st.confirmationStatus !== 'processed') break; }

/** takes `allowed` sends in any one second and refuses the rest; `lose` of the ones it takes go nowhere */
const limited = (allowed, lose) => { const times = []; const seen = { taken: 0, refused: 0, lost: 0 };
  return { seen, call: async (m, p) => {
    const t = Date.now(); while (times.length && t - times[0] > 1000) times.shift();
    if (times.length >= allowed) { seen.refused++; const e = new Error('rpc test http 429'); e.status = 429; throw e; }
    times.push(t); seen.taken++;
    if (Math.random() < lose) { seen.lost++; return 'lost'; }
    return rpc.call(m, p);
  } }; };
const a = limited(5, 0.06), b = limited(3, 0.06);
const sha = await hashFile(file), address = modelAddress(sha);
const up = await new Upload({ rpc, senders: [{ name: 'main', rate: 7, rpc: a }, { name: 'extra 1', rate: 3, rpc: b }], signer, program: L.program, shelf: await shelfAddress(), file,
  dir: path.join(work, 'state'), cacheDir: path.join(work, 'cache'), info: { name: 'random test', sha256: sha, license: 'none', source: 'local' },
  // DROP=1: the big model path (the source file is deleted before the read back, the rebuilt copy is not kept)
  cfg: { window: 600, readConcurrency: 32, ...(process.env.DROP ? { dropSourceAbove: 0, keepCopy: false } : {}) } }).init();
const t0 = Date.now();
const every = setInterval(() => { const p = up.p; console.log(`  ${((Date.now() - t0) / 1000).toFixed(0)}s ${p.state}: landed ${p.landed}/${p.pieces} in the air ${up.inflight.size} sent ${p.sent} refused ${p.refused} resent ${p.resent} expired ${p.expired} rate ${p.rate}/s senders ${JSON.stringify(p.senders)}`); }, 15000);
const p = await up.run(); clearInterval(every);
const secs = (Date.now() - t0) / 1000;
console.log(`\nDONE in ${secs.toFixed(0)} s | ${p.state} | pieces ${p.pieces} landed ${p.landed} final ${p.final} | sent ${p.sent} refused ${p.refused} resent ${p.resent} expired ${p.expired}`);
console.log('the fake RPCs saw', JSON.stringify(a.seen), JSON.stringify(b.seen), '| senders', JSON.stringify(p.senders));
console.log('read back', JSON.stringify(p.readBack));
// with DROP the source is gone and no copy is kept: the hash the read back computed is the one to check
const same = process.env.DROP ? p.readBack?.sha256 === sha && !fs.existsSync(file) && !fs.existsSync(path.join(work, 'cache', address + '.gguf'))
  : (await hashFile(path.join(work, 'cache', address + '.gguf'))) === sha;
const once = p.readBack && p.readBack.signatures === p.pieces + 1;       // every piece and the OPEN record, nothing twice
const paid = p.feesLamports === (p.pieces + 2) * 5000;
console.log('hash equal:', same, '| no piece on the chain twice:', once, `(${p.readBack?.signatures} transactions for ${p.pieces} pieces and 1 open record)`, '| fees counted right:', paid, '| sealed:', !!p.sealSig);
console.log('average landed a second while sending:', (p.pieces / secs).toFixed(1));
const pass = same && once && paid && !!p.sealSig && p.refused > 0 && p.resent + p.expired > 0;     // refusals happened, and lost sends were made good
console.log(pass ? 'PASS' : 'FAIL'); fs.rmSync(work, { recursive: true, force: true }); process.exitCode = pass ? 0 : 1;
