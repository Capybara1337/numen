// Makes a new Solana wallet file and prints only its public address. It never overwrites a wallet that exists.
//   node "tools/new wallet.mjs" <file>
import fs from 'node:fs';
import path from 'node:path';
import { Keypair } from '@solana/web3.js';

const file = process.argv[2];
if (!file) { console.error('give the file to write'); process.exit(1); }
if (fs.existsSync(file)) { console.error('a wallet is already there, left as it is: ' + file); process.exit(1); }
fs.mkdirSync(path.dirname(file), { recursive: true });
const kp = Keypair.generate();
fs.writeFileSync(file, JSON.stringify(Array.from(kp.secretKey)), { mode: 0o600, flag: 'wx' });
console.log(kp.publicKey.toBase58());
