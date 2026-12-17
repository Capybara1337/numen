// The journal seal on a local validator (tests/local validator.sh running on 127.0.0.1:48899). Test keys only.
//   node "tests/seal journal.mjs"
// Seals copies of numen's real journal days, reads every memo back, checks the hash against the entries, and checks
// that a second run changes nothing.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Connection, Keypair, LAMPORTS_PER_SOL } from '@solana/web3.js';

const here = path.dirname(fileURLToPath(import.meta.url)), tool = path.join(here, '..', 'tools', 'seal journal.mjs');
const { canonical, memoOf } = await import('file:///' + tool.replace(/\\/g, '/'));
const RPC = 'http://127.0.0.1:48899', conn = new Connection(RPC, 'confirmed');
let fails = 0; const ok = (c, w) => { console.log((c ? 'ok   ' : 'FAIL ') + w); if (!c) fails++; };
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'numen-seal-')), dir = path.join(root, 'journal');
fs.mkdirSync(dir);
for (const f of fs.readdirSync(path.join(here, '..', '..', 'site', 'journal')).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)))
  fs.copyFileSync(path.join(here, '..', '..', 'site', 'journal', f), path.join(dir, f));
const kp = Keypair.generate(), wallet = path.join(root, 'test wallet.json');
fs.writeFileSync(wallet, JSON.stringify([...kp.secretKey]));
const run = (...a) => spawnSync(process.execPath, [tool, '--dir', dir, '--rpc', RPC, '--wallet', wallet, ...a], { encoding: 'utf8' });
try {
  let r = run(); ok(r.status !== 0 && /needs at least/.test(r.stderr), 'an empty wallet stops before sending: ' + (r.stderr.trim().split('\n').pop() || '').slice(0, 90));
  const sig = await conn.requestAirdrop(kp.publicKey, LAMPORTS_PER_SOL);
  for (let i = 0; i < 40; i++) { const s = (await conn.getSignatureStatuses([sig])).value[0]; if (s && s.confirmationStatus) break; await new Promise(z => setTimeout(z, 500)); }
  r = run('--dry'); ok(r.status === 0 && /would seal: numen journal 2026-12-15 sha256 [0-9a-f]{64} entries \d+/.test(r.stdout), 'a dry run shows the memo and sends nothing');
  r = run(); ok(r.status === 0 && /sealed 2026-12-15/.test(r.stdout) && !/sealed 2026-12-16/.test(r.stdout), 'it seals the finished day only: ' + r.stdout.trim().split('\n').pop().slice(0, 100));
  r = run('--day', '2026-12-16'); ok(r.status === 0 && /sealed 2026-12-16/.test(r.stdout), 'a named day can be sealed');
  for (const date of ['2026-12-15', '2026-12-16']) {
    const day = JSON.parse(fs.readFileSync(path.join(dir, date + '.json'), 'utf8'));
    const hex = crypto.createHash('sha256').update(canonical(day), 'utf8').digest('hex');
    const tx = await conn.getTransaction(day.seal, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
    ok(day.sha256 === hex && day.slot === tx.slot && tx.meta.logMessages.some(l => l.includes(memoOf(day, hex))), `${date}: the memo on chain holds the hash of the entries (slot ${tx.slot}, fee ${tx.meta.fee} lamports)`);
  }
  const before = fs.readFileSync(path.join(dir, '2026-12-15.json'), 'utf8');
  r = run('--day', '2026-12-15'); ok(r.status === 0 && /nothing to seal/.test(r.stdout) && fs.readFileSync(path.join(dir, '2026-12-15.json'), 'utf8') === before, 'a sealed day is never sealed or changed again');
  const day = JSON.parse(before); day.entries[0].text += ' changed';
  ok(crypto.createHash('sha256').update(canonical(day), 'utf8').digest('hex') !== JSON.parse(before).sha256, 'changing one entry changes the hash, so an edit would show');
} finally { fs.rmSync(root, { recursive: true, force: true }); }
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exitCode = fails ? 1 : 0;
