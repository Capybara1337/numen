/* The keeper's claim for a coin with no fee split, tried against mainnet without sending anything.

   node "engine/tests/keeper creator.mjs" <mint of a live pump.fun coin whose creator is a plain wallet>

   It reads who the creator is and what is waiting for it (creatorDue), builds the same claim the keeper would send
   (creatorIxs) with the creator as the payer, and asks the chain to simulate it with no signature check. Nothing is
   signed and nothing is sent. It passes when the simulation has no error and the creator's balance would go up by
   about what was due.

   NUMEN_ETC names the folder with helius.env (or set NUMEN_RPC). */
import { createRequire } from 'node:module';
import { rpcUrl } from '../lib/env.mjs';
const require = createRequire(import.meta.url);
const { Connection, PublicKey, TransactionMessage, VersionedTransaction, ComputeBudgetProgram } = require('@solana/web3.js');
process.env.KEEPER_LIB = '1';                                   // its functions only: do not start its loop
const { creatorDue, creatorIxs } = require('../keeper.cjs');

const mintText = process.argv[2];
if (!mintText) { console.log('usage: node "engine/tests/keeper creator.mjs" <mint>'); process.exitCode = 2; }

async function run() {
  const conn = new Connection(rpcUrl(), 'confirmed'), mint = new PublicKey(mintText);

  const c = await creatorDue(conn, mint);
  if (!c) { console.log('FAIL: no pump.fun curve for this mint'); return 1; }
  console.log('creator   ', c.creator.toBase58());
  console.log('in SOL    ', c.sol, '| graduated', c.graduated);
  console.log('waiting   ', Number(c.due) / 1e9, 'SOL');
  if (!c.sol) { console.log('SKIP: not a SOL coin'); return 0; }

  // the keeper only claims when the creator is its own wallet, a plain wallet that pays the network fee. A creator that is
  // a program's address (a fee split, holder rewards) cannot stand in for it here.
  const who = await conn.getAccountInfo(c.creator, 'confirmed');
  if (!who || who.owner.toBase58() !== '11111111111111111111111111111111' || c.creator.toBase58() === '11111111111111111111111111111111') { console.log('SKIP: the creator is not a plain wallet, pick another coin'); return 0; }

  const ixs = [ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }), ...(await creatorIxs(conn, mint, c, c.creator))];
  const { blockhash } = await conn.getLatestBlockhash('confirmed');
  const tx = new VersionedTransaction(new TransactionMessage({ payerKey: c.creator, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message());
  const before = await conn.getBalance(c.creator, 'confirmed');
  const sim = await conn.simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: true, commitment: 'confirmed', accounts: { encoding: 'base64', addresses: [c.creator.toBase58()] } });
  if (sim.value.err) {
    console.log('FAIL: the claim would not go through:', JSON.stringify(sim.value.err));
    for (const l of (sim.value.logs || []).slice(-8)) console.log('   ', l);
    return 1;
  }
  const after = sim.value.accounts && sim.value.accounts[0] ? sim.value.accounts[0].lamports : null;
  const gain = after === null ? null : after - before;
  console.log('instructions', ixs.length - 1, '| units used', sim.value.unitsConsumed);
  console.log('creator would gain', gain === null ? 'unknown' : gain / 1e9, 'SOL (after the network fee)');
  // the claim pays out everything that was waiting, less the network fee of this one transaction
  const ok = gain !== null && Math.abs(gain - Number(c.due)) <= 20_000 + Number(c.due) * 0.02;
  console.log(ok ? 'PASS: the claim simulates and pays the creator what was waiting. nothing was signed, nothing was sent.' : 'CHECK: it simulates, but the gain is not what was read as waiting (trades may have landed in between)');
  return ok ? 0 : 3;
}
if (mintText) process.exitCode = await run();
