// Seals numen's journal to Solana, one transaction a day from the mind wallet (numen's pick, 16 Dec 2026, 8 of 12;
// the owner's word: "yes: each seal is a real transaction, a fraction of a cent, but real money").
// The transaction carries a memo (the standard SPL Memo program) that anyone can read on an explorer:
//   numen journal 2026-12-15 sha256 <hex> entries 2
// <hex> is the SHA 256 of the day's canonical entries: the JSON {"date","entries":[{"time","source","text"}]} in that
// key order, no spaces, UTF-8. Anyone can hash the entries the site serves and compare.
//
//   node "tools/seal journal.mjs" --dir <journal folder> [--rpc URL] [--wallet file] [--day YYYY-MM-DD] [--dry]
// Without --day it seals every finished day (before today, UTC) that has entries and no seal. It writes seal, slot,
// sha256 and sealedAt into <dir>/<date>.json, and never changes a day that is already sealed.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { Connection, Keypair, PublicKey, Transaction, TransactionInstruction } from '@solana/web3.js';

/** send, then ask for the status every second until confirmed or the blockhash runs out (no websocket needed) */
async function sendAndPoll(conn, tx, signer) {
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash('confirmed');
  tx.recentBlockhash = blockhash; tx.feePayer = signer.publicKey; tx.sign(signer);
  const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: false, preflightCommitment: 'confirmed' });
  for (;;) {
    const s = (await conn.getSignatureStatuses([sig])).value[0];
    if (s && s.err) throw new Error(`the seal transaction failed: ${JSON.stringify(s.err)}`);
    if (s && (s.confirmationStatus === 'confirmed' || s.confirmationStatus === 'finalized')) return sig;
    if ((await conn.getBlockHeight('confirmed')) > lastValidBlockHeight) throw new Error(`the seal transaction ${sig} expired before it landed; run again`);
    await new Promise(r => setTimeout(r, 1000));
  }
}

const MEMO = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const canonical = day => JSON.stringify({ date: day.date, entries: (day.entries || []).map(e => ({ time: e.time, source: e.source, text: e.text })) });
export const memoOf = (day, hex) => `numen journal ${day.date} sha256 ${hex} entries ${(day.entries || []).length}`;

async function main() {
  const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
  const dir = opt('dir', null), only = opt('day', null), dry = args.includes('--dry');
  const rpc = opt('rpc', 'https://api.mainnet-beta.solana.com');
  const walletFile = opt('wallet', path.join(process.env.USERPROFILE || process.env.HOME, 'numen keys', 'mind wallet.json'));
  if (!dir) throw new Error('--dir <journal folder> is required');
  if (only && !DAY.test(only)) throw new Error('--day must be YYYY-MM-DD');
  const today = new Date().toISOString().slice(0, 10);
  const days = fs.readdirSync(dir).filter(f => DAY.test(f.slice(0, 10)) && f.length === 15 && f.endsWith('.json')).sort();
  const todo = [];
  for (const f of days) {
    const file = path.join(dir, f), day = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (day.seal) continue;                                   // a sealed day never changes
    if (!(day.entries || []).length) continue;
    if (only ? day.date !== only : day.date >= today) continue;   // only finished days, unless one is named
    todo.push({ file, day });
  }
  if (!todo.length) { console.log('nothing to seal'); return; }
  const wallet = dry ? null : Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(walletFile, 'utf8'))));
  const conn = new Connection(rpc, 'confirmed');
  if (wallet) {
    const bal = await conn.getBalance(wallet.publicKey);
    console.log(`wallet ${wallet.publicKey.toBase58()} holds ${bal / 1e9} SOL`);
    if (bal < 10_000 * todo.length) throw new Error(`the wallet needs at least ${10_000 * todo.length} lamports: send a little SOL to ${wallet.publicKey.toBase58()}`);
  }
  for (const { file, day } of todo) {
    const hex = crypto.createHash('sha256').update(canonical(day), 'utf8').digest('hex'), memo = memoOf(day, hex);
    if (dry) { console.log('would seal:', memo); continue; }
    const tx = new Transaction().add(new TransactionInstruction({ programId: MEMO, keys: [], data: Buffer.from(memo, 'utf8') }));
    const sig = await sendAndPoll(conn, tx, wallet);
    let got = null;
    for (let i = 0; i < 20 && !got; i++) { got = await conn.getTransaction(sig, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 }); if (!got) await new Promise(r => setTimeout(r, 1500)); }
    if (!got || !(got.meta.logMessages || []).some(l => l.includes(memo))) throw new Error(`sent ${sig} but could not read the memo back`);
    Object.assign(day, { seal: sig, slot: got.slot, sha256: hex, sealedAt: new Date().toISOString() });
    fs.writeFileSync(file, JSON.stringify(day, null, 1));
    console.log(`sealed ${day.date}: ${sig} at slot ${got.slot}, fee ${got.meta.fee} lamports`);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(e => { console.error('STOPPED:', e.message); process.exitCode = 1; });
