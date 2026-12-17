// /soul, the browser's own code (site/web/js/soul.mjs), against real signed version 1 records served by a fake RPC.
// No chain and no money: the records are built and signed here, the RPC answers the way the site's relay does.
//   py -3.11 "mind/tools/make source.py" --draft --out <dir>      then
//   node tests/soul.mjs "<dir>/numen v1 soul DRAFT.tar"
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadSigner, buildRecord } from '../lib/tx.mjs';
import { KIND, PIECE, b58encode, modelAddress, shelfAddress } from '../lib/format.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const { readSoul, listing, untar } = await import(pathToFileURL(path.join(here, '../../site/web/js/soul.mjs')).href);
const file = process.argv[2];
if (!file || !fs.existsSync(file)) { console.log('usage: node tests/soul.mjs <a soul tar, e.g. a --draft build of mind/tools/make source.py>'); process.exit(2); }

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok   ' : 'FAIL ') + what); if (!c) fails++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'numen-soul-'));
async function wallet(name) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519'), f = path.join(tmp, name + '.json');
  fs.writeFileSync(f, JSON.stringify([...privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(-32), ...publicKey.export({ format: 'der', type: 'spki' }).subarray(-32)]));
  return loadSigner(f);
}
const uploader = await wallet('uploader'), stranger = await wallet('stranger');
const program = b58encode(crypto.randomBytes(32)), blockhash = b58encode(crypto.randomBytes(32)), shelf = await shelfAddress();
const data = fs.readFileSync(file), sha = crypto.createHash('sha256').update(data).digest('hex'), model = modelAddress(sha);
const pieces = Math.ceil(data.length / PIECE);

// every record, oldest first, as the uploader sends them: OPEN, the pieces, SEAL
const txs = []; let slot = 400_000_000;
async function add(signer, kind, index, bytes) {
  const r = await buildRecord({ signer, program, model, shelf, kind, index, bytes, blockhash, lastValidBlockHeight: 1000 });
  txs.push({ signature: r.signature, tx: { slot: slot++, blockTime: 1797400000, meta: { err: null }, transaction: [r.wire, 'base64'] } });
}
await add(uploader, KIND.OPEN, 0, Buffer.from(JSON.stringify({ name: 'numen v1 soul', format: 'tar', bytes: data.length, pieces, sha256: sha })));
for (let i = 0; i < pieces; i++) await add(uploader, KIND.PIECE, i, data.subarray(i * PIECE, Math.min(data.length, (i + 1) * PIECE)));
await add(uploader, KIND.SEAL, 0, Buffer.from(JSON.stringify({ sha256: sha })));

/** answers like the relay: newest first for the list, one transaction a call */
const fakeRpc = list => ({ calls: 0, async call(method, params) {
  this.calls++;
  if (method === 'getSignaturesForAddress') { if (params[0] !== model) return []; return list.slice().reverse().map(t => ({ signature: t.signature, err: null })); }
  if (method === 'getTransaction') { const t = list.find(x => x.signature === params[0]); return t ? t.tx : null; }
  throw new Error('not relayed: ' + method);
} });
const source = { name: 'numen v1 soul', address: model, bytes: data.length, pieces };
const who = { program, uploader: uploader.address };

let r = await readSoul(fakeRpc(txs), source, who);
ok(r.match && r.address === model && r.sealed, `the whole soul: rebuilt from ${r.signatures} transactions, hash equal, sealed`);
ok(r.files.length > 50 && ['README.md', 'character.md', 'canon.json', 'weights.json', 'LICENSE', 'MANIFEST.json', 'mind/train.py', 'site/web/js/soul.mjs'].every(p => r.files.some(f => f.path === p)),
  `the tar opens: ${r.files.length} files, with the character file, the canon list and the code`);
const manifest = JSON.parse(execTar(data, 'numen-v1/MANIFEST.json'));
ok(r.files.filter(f => f.path !== 'MANIFEST.json').every(f => manifest[f.path] && manifest[f.path].bytes === f.size), 'every file is in the manifest with its size');

// a stranger's wallet sends a piece with other bytes for the same address: never counted
const forged = await buildRecord({ signer: stranger, program, model, shelf, kind: KIND.PIECE, index: 3, bytes: Buffer.alloc(PIECE, 7), blockhash, lastValidBlockHeight: 1000 });
r = await readSoul(fakeRpc([...txs, { signature: forged.signature, tx: { slot: slot++, blockTime: 1797400001, meta: { err: null }, transaction: [forged.wire, 'base64'] } }]), source, who);
ok(r.match, 'a forged piece from another wallet is ignored, the hash still matches');

// one piece gone: no match, nothing listed
r = await readSoul(fakeRpc(txs.filter((t, k) => k !== 5)), source, who);
ok(!r.match && r.files.length === 0 && r.pieces === pieces - 1, 'one piece missing: no match, and nothing is listed');

const lines = listing(untar(new Uint8Array(data)).map(f => ({ ...f, path: f.path.replace(/^numen-v\d+\//, '') })));
ok(lines[0] === 'LICENSE' && lines.some(l => l.startsWith('mind/ (')) && lines.some(l => l.startsWith('engine/ (')), 'the listing: top files, then one line a folder');
console.log('\n' + lines.slice(0, 7).join('\n') + '\n...');

fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exitCode = fails ? 1 : 0;

/** one file out of the tar, by name, for the manifest check */
function execTar(buf, want) {
  for (let o = 0; o + 512 <= buf.length;) {
    const name = buf.subarray(o, o + 100).toString('utf8').replace(/\0.*$/s, ''), size = parseInt(buf.subarray(o + 124, o + 136).toString().replace(/\0/g, '').trim() || '0', 8);
    if (!name) break;
    if (name === want) return buf.subarray(o + 512, o + 512 + size).toString('utf8');
    o += 512 + Math.ceil(size / 512) * 512;
  }
  throw new Error('not in the tar: ' + want);
}
