// Writes the two site files that are made from the engine's own code, so the site and the engine can never differ:
//   site/js/format.mjs   the format, as the run page uses it (and reader.mjs, rpc.mjs, which /soul uses)
//   site/verify.mjs      one file, no dependencies, that anyone can run to rebuild a model from the chain
// Usage: node "tools/site files.mjs"
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), lib = f => fs.readFileSync(path.join(here, '../lib', f), 'utf8');
const site = path.join(here, '../../site/web'), A = JSON.parse(fs.readFileSync(path.join(here, '../addresses.json'), 'utf8'));
fs.writeFileSync(path.join(site, 'js/format.mjs'), lib('format.mjs'));
// the reader and the RPC client too, for /soul: the tab rebuilds numen's soul from the chain with the engine's own code
fs.writeFileSync(path.join(site, 'js/reader.mjs'), lib('reader.mjs'));
fs.writeFileSync(path.join(site, 'js/rpc.mjs'), lib('rpc.mjs'));
const strip = s => s.split('\n').filter(l => !/^import /.test(l)).join('\n').replace(/^export /gm, '');
const main = `
/* ---------- the tool ---------- */
import fs from 'node:fs';
import nodeCrypto from 'node:crypto';
const CARRIER = '${A.carrier}', UPLOADER = '${A.uploader}';
const args = process.argv.slice(2), opt = (n, or) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : or; };
const model = args[0] && !args[0].startsWith('--') ? args[0] : null;
const url = opt('rpc', 'https://api.mainnet-beta.solana.com'), carrier = opt('carrier', CARRIER), uploader = opt('uploader', UPLOADER);
const rpc = makeRpc(url, { rps: Number(opt('rps', url.includes('api.mainnet-beta') ? 4 : 25)) });
if (args.includes('--help')) { console.log('node verify.mjs                      list the models on the shelf\\nnode verify.mjs <model address>      rebuild that model from the chain and check its hash\\n  --rpc URL     your Solana RPC (the public one works but is slow)\\n  --rps N       calls a second your RPC allows\\n  --out FILE    where to write it (default <address>.gguf, or .tar for the file of code and canon)'); process.exit(0); }
console.log('carrier ', carrier, '\\nuploader', uploader, '\\nrpc     ', new URL(url).host);
if (!model) {
  const shelf = await shelfAddress(), sigs = await listSignatures(rpc, shelf), seen = new Map();
  for (const s of sigs) {
    const tx = await rpc.call('getTransaction', [s, { encoding: 'base64', maxSupportedTransactionVersion: 1, commitment: 'finalized' }]); if (!tx || (tx.meta && tx.meta.err)) continue;
    let p; try { p = parseV1(b64decode(tx.transaction[0])); } catch { continue; }
    if (b58encode(p.payer) !== uploader) continue;
    for (const ix of p.instructions) { if (b58encode(ix.program) !== carrier) continue; const d = decodeData(ix.data); if (!d || d.kind === KIND.PIECE) continue;
      const addr = b58encode(ix.accounts[0]), e = seen.get(addr) || {}; try { Object.assign(e, d.kind === KIND.OPEN ? { open: JSON.parse(new TextDecoder().decode(d.bytes)) } : { sealed: true }); } catch {} seen.set(addr, e); }
  }
  console.log('\\nmodels on the shelf (' + shelf + '):'); for (const [a, e] of seen) console.log(' ', a, e.sealed ? 'sealed ' : 'open   ', e.open ? e.open.name + ', ' + (e.open.format || 'gguf') + ', ' + e.open.bytes + ' bytes, ' + e.open.pieces + ' pieces' : '');
  if (!seen.size) console.log('  none yet');
} else {
let out = opt('out', model + '.part'); const fd = fs.openSync(out, 'w'); let last = 0;
const r = await readModel(rpc, { program: carrier, uploader, model, concurrency: Number(opt('parallel', 16)), write: (off, b) => fs.writeSync(fd, b, 0, b.length, off),
  onProgress: s => { if (Date.now() - last > 2000) { last = Date.now(); console.log(s.stage === 'listing' ? '  listing transactions: ' + s.signatures : '  reading: ' + s.done + ' of ' + s.of + ' transactions, ' + s.pieces + ' pieces'); } } });
fs.closeSync(fd);
if (!args.includes('--out')) { const ext = r.open && /^[a-z0-9]{1,8}$/.test(r.open.format || '') ? r.open.format : 'gguf'; fs.renameSync(out, model + '.' + ext); out = model + '.' + ext; }   // weights: .gguf, numen's code and canon: .tar
const sum = await new Promise((res, rej) => { const h = nodeCrypto.createHash('sha256'); fs.createReadStream(out).on('data', d => h.update(d)).on('end', () => res(h.digest('hex'))).on('error', rej); });
const got = modelAddress(sum);
console.log('\\ntransactions that name the model:', r.signatures, '\\npieces found:', r.pieces, 'of', r.expected, r.absent.length ? '(missing ' + r.absent.length + ')' : '', r.unread ? '(' + r.unread + ' transactions could not be read, run again)' : '');
console.log('bytes:', fs.statSync(out).size, '\\nsha256:', sum, '\\nas an address:', got, '\\nsealed by the uploader:', r.seal ? 'yes' : 'not yet');
console.log(got === model ? '\\nMATCH. The file ' + out + ' is exactly the model at this address.' : '\\nNO MATCH. The file is not the model at this address' + (r.absent.length || r.unread ? ' (pieces are missing).' : '.'));
process.exitCode = got === model ? 0 : 1;
}
`;
const head = `#!/usr/bin/env node
/* numen verify: rebuild a model from Solana and check it, with nothing but ordinary RPC calls.
   One file, no dependencies, Node 20 or newer. Read it before you run it: it is short on purpose.
     node verify.mjs                              list the models on the shelf
     node verify.mjs <model address> --rpc <URL>  rebuild that model and check its hash against its address
   It trusts nothing from numen.computer. It reads transactions from the RPC you give it, keeps the pieces
   paid by the uploader wallet, puts them in order, and the SHA 256 of the result has to be the address. */
`;
const body = [lib('format.mjs'), lib('rpc.mjs'), lib('reader.mjs')].map(strip).join('\n');
const text = head + main.split('/* ---------- the tool ---------- */')[1].split('\n').filter(l => /^import /.test(l)).join('\n') + '\n' + body + '\n/* ---------- the tool ---------- */\n' + main.split('/* ---------- the tool ---------- */')[1].split('\n').filter(l => !/^import /.test(l)).join('\n');
fs.writeFileSync(path.join(site, 'verify.mjs'), text);
console.log('wrote site/js/format.mjs and site/verify.mjs (' + text.length + ' bytes)');
