// One OPEN record and three pieces on the local validator, read back and parsed. Test keys only.
import fs from 'node:fs';
import { makeRpc } from '../lib/rpc.mjs';
import { loadSigner, buildRecord } from '../lib/tx.mjs';
import { KIND, PIECE, b58decode, b58encode, recordOf, sha256, hex, modelAddress, shelfAddress, parseV1, b64decode } from '../lib/format.mjs';
const L = JSON.parse(fs.readFileSync(new URL('../../carrier/tests/local.json', import.meta.url)));
if (process.env.PROGRAM) L.program = process.env.PROGRAM;      // a rehearsal program, deployed through the loader
const rpc = makeRpc(L.rpc, { rps: 200 });
const signer = await loadSigner(new URL('../../carrier/tests/keys/uploader.json', import.meta.url));
console.log('uploader', signer.address, 'program', L.program);
if ((await rpc.call('getBalance', [signer.address])).value < 1e9) { const s = await rpc.call('requestAirdrop', [signer.address, 100e9]); for (let i = 0; i < 40; i++) { await new Promise(r => setTimeout(r, 400)); const st = (await rpc.call('getSignatureStatuses', [[s]])).value[0]; if (st?.confirmationStatus) break; } }
const before = (await rpc.call('getBalance', [signer.address])).value;
const file = new Uint8Array(PIECE * 2 + 1000); for (let i = 0; i < file.length; i++) file[i] = (i * 31 + (i >> 8)) & 255;
const model = modelAddress(hex(await sha256(file))), shelf = await shelfAddress();
console.log('model', model, 'shelf', shelf);
const { value: bh } = await rpc.call('getLatestBlockhash', [{ commitment: 'confirmed' }]);
const recs = [{ kind: KIND.OPEN, index: 0, bytes: new TextEncoder().encode(JSON.stringify({ name: 'smoke', bytes: file.length, pieces: 3 })) }];
for (let i = 0; i < 3; i++) recs.push({ kind: KIND.PIECE, index: i, bytes: file.subarray(i * PIECE, (i + 1) * PIECE) });
const sigs = [];
for (const r of recs) {
  const t = await buildRecord({ signer, program: L.program, model, shelf, ...r, blockhash: bh.blockhash, lastValidBlockHeight: bh.lastValidBlockHeight });
  const sig = await rpc.call('sendTransaction', [t.wire, { encoding: 'base64', skipPreflight: false, preflightCommitment: 'confirmed', maxRetries: 3 }]);
  console.log('sent kind', r.kind, 'index', r.index, 'tx bytes', t.bytes, 'signature ok', sig === t.signature); sigs.push(sig);
}
for (let i = 0; i < 60; i++) { await new Promise(r => setTimeout(r, 500)); const st = (await rpc.call('getSignatureStatuses', [sigs])).value; if (st.every(s => s && s.confirmationStatus !== 'processed')) { console.log('all confirmed, errors:', st.map(s => s.err)); break; } }
const after = (await rpc.call('getBalance', [signer.address, { commitment: 'confirmed' }])).value;
console.log('cost', before - after, 'lamports for', sigs.length, 'transactions =', (before - after) / sigs.length, 'each');
const list = await rpc.call('getSignaturesForAddress', [model, { limit: 1000, commitment: 'confirmed' }]);
console.log('signatures naming the model:', list.length, '| naming the shelf:', (await rpc.call('getSignaturesForAddress', [shelf, { limit: 1000, commitment: 'confirmed' }])).length);
const out = new Uint8Array(file.length); let got = 0;
for (const s of list) {
  const tx = await rpc.call('getTransaction', [s.signature, { encoding: 'base64', maxSupportedTransactionVersion: 1, commitment: 'confirmed' }]);
  if (!got) console.log('version', tx.version, 'compute units used', tx.meta.computeUnitsConsumed, 'fee', tx.meta.fee, 'logs', JSON.stringify(tx.meta.logMessages));
  const rec = recordOf(tx, { program: b58decode(L.program), uploader: b58decode(signer.address), model: b58decode(model) });
  if (rec?.kind === KIND.PIECE) { out.set(rec.bytes, rec.index * PIECE); got++; } else if (rec) console.log('record kind', rec.kind, new TextDecoder().decode(rec.bytes));
}
console.log('pieces read back', got, '| hash equals the address:', modelAddress(hex(await sha256(out))) === model);
const pa = await rpc.call('getAccountInfo', [L.program, { encoding: 'base64' }]);
const pd = b58encode(b64decode(pa.value.data[0]).subarray(4, 36)), pdi = await rpc.call('getAccountInfo', [pd, { encoding: 'base64', dataSlice: { offset: 0, length: 45 } }]);
console.log('carrier owner', pa.value.owner, '| upgrade authority present:', b64decode(pdi.value.data[0])[12] === 1);
