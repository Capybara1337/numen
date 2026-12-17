/* Where things live, the same for every program of the engine.
   /etc/numen        config.json (public settings), helius.env (the RPC key), uploader.json (the wallet)
   /var/lib/numen    state: models/<address>/, cache/<address>.gguf, files/, ledger.jsonl, keeper.json
   NUMEN_ETC, NUMEN_STATE and NUMEN_RPC move them for a test. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ETC = process.env.NUMEN_ETC || '/etc/numen';
export const STATE = process.env.NUMEN_STATE || '/var/lib/numen';
export const CODE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

export function rpcUrl() {
  if (process.env.NUMEN_RPC) return process.env.NUMEN_RPC;
  const line = fs.readFileSync(path.join(ETC, 'helius.env'), 'utf8').split('\n').find(l => l.startsWith('HELIUS_API_KEY='));
  return 'https://mainnet.helius-rpc.com/?api-key=' + line.split('=')[1].trim();
}
export const loadConfig = () => JSON.parse(fs.readFileSync(path.join(ETC, 'config.json'), 'utf8'));
export const loadShelf = () => JSON.parse(fs.readFileSync(process.env.NUMEN_SHELF || path.join(CODE, 'shelf.json'), 'utf8'));
export const readJson = (file, or = null) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return or; } };
export function writeJson(file, obj) { fs.mkdirSync(path.dirname(file), { recursive: true }); const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(obj)); fs.renameSync(tmp, file); }
export const ledger = obj => { fs.mkdirSync(STATE, { recursive: true }); fs.appendFileSync(path.join(STATE, 'ledger.jsonl'), JSON.stringify({ t: Date.now(), ...obj }) + '\n'); };
export const log = obj => console.log(JSON.stringify({ t: new Date().toISOString(), ...obj }));
