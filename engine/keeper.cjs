// numen keeper: turns the coin's creator fees into SOL in the uploader wallet.
//
// The coin's creator fees are set, at launch, to a pump.fun fee split: 90 percent to the uploader wallet (block space)
// and 10 percent to the project wallet (the RPC and the server). Moving fees through a split is open to anyone and pays
// every holder of the split at once, so this program only needs the uploader wallet to pay the small network fee.
// Every pass:
//   1. is the coin on chain yet?                    (it waits until it is)
//   2. read the split and write down who it pays    (shown on the site, so anyone can check it)
//   3. ask the chain how much is due; claim it when it is worth a transaction
// It writes state/keeper.json and one line per claim to state/ledger.jsonl. It never moves SOL anywhere else.
//
// pm2 app numen-keeper. Settings /etc/numen/config.json, wallet /etc/numen/uploader.json.
//   KEEPER_DRY=1   read and simulate only, send nothing
"use strict";
const fs = require("fs");
const path = require("path");
const { Connection, Keypair, PublicKey, TransactionMessage, VersionedTransaction, ComputeBudgetProgram } = require("@solana/web3.js");
const pump = require("@pump-fun/pump-sdk");

const ETC = process.env.NUMEN_ETC || "/etc/numen";
const STATE = process.env.NUMEN_STATE || "/var/lib/numen";
const DRY = !!process.env.KEEPER_DRY;
const DEFAULTS = { everySec: 20, waitSec: 5, minClaimLamports: 5_000_000, minGasLamports: 1_000_000, priorityMicroLamports: 20_000 };
const log = (o) => console.log(JSON.stringify({ t: new Date().toISOString(), ...o }));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function rpcUrl() {
  if (process.env.NUMEN_RPC) return process.env.NUMEN_RPC;
  const line = fs.readFileSync(path.join(ETC, "helius.env"), "utf8").split("\n").find((l) => l.startsWith("HELIUS_API_KEY="));
  return "https://mainnet.helius-rpc.com/?api-key=" + line.split("=")[1].trim();
}
function loadCfg() {
  const c = JSON.parse(fs.readFileSync(path.join(ETC, "config.json"), "utf8"));
  return { mint: c.mint, enabled: !c.keeper || c.keeper.enabled !== false, ...DEFAULTS, ...(c.keeper || {}) };
}
function writeState(o) {
  fs.mkdirSync(STATE, { recursive: true });
  const tmp = path.join(STATE, "keeper.tmp");
  fs.writeFileSync(tmp, JSON.stringify(o)); fs.renameSync(tmp, path.join(STATE, "keeper.json"));
}
function readState() { try { return JSON.parse(fs.readFileSync(path.join(STATE, "keeper.json"), "utf8")); } catch { return {}; } }
const ledger = (o) => fs.appendFileSync(path.join(STATE, "ledger.jsonl"), JSON.stringify({ t: Date.now(), ...o }) + "\n");

/** what a transaction paid to some addresses, in lamports */
function othersIn(t, addresses) {
  const keys = t.transaction.message.accountKeys; let sum = 0;
  for (const a of addresses) { const i = keys.indexOf(a); if (i >= 0) sum += t.meta.postBalances[i] - t.meta.preBalances[i]; }
  return sum;
}
/** once, for claims made before this was counted: read them again from the chain */
async function countOthersSoFar(conn) {
  let project; try { project = JSON.parse(fs.readFileSync(path.join(__dirname, "addresses.json"), "utf8")).project; } catch { return 0; }
  let lines = []; try { lines = fs.readFileSync(path.join(STATE, "ledger.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((l) => l.kind === "claim" && l.sig); } catch {}
  let sum = 0;
  for (const l of lines) {
    if (typeof l.others === "number") { sum += l.others; continue; }
    const t = await conn._rpcRequest("getTransaction", [l.sig, { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 1 }]).then((x) => x.result, () => null);
    if (t && t.meta && project) sum += othersIn(t, [project]);
  }
  return sum;
}

/** Simulates, then sends if the simulation passed. Never throws. */
async function trySend(conn, wallet, ixs, micro) {
  const all = [ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }), ...(micro ? [ComputeBudgetProgram.setComputeUnitPrice({ microLamports: micro })] : []), ...ixs];
  try {
    const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
    const tx = new VersionedTransaction(new TransactionMessage({ payerKey: wallet.publicKey, recentBlockhash: blockhash, instructions: all }).compileToV0Message());
    tx.sign([wallet]);
    const sim = await conn.simulateTransaction(tx, { commitment: "confirmed" });
    if (sim.value.err) return { ok: false, err: JSON.stringify(sim.value.err), logs: (sim.value.logs || []).slice(-4) };
    if (DRY) return { ok: false, dry: true, err: "dry run: simulated fine, not sent" };
    const sig = await conn.sendTransaction(tx, { skipPreflight: true, maxRetries: 5 });
    const res = await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
    if (res.value.err) return { ok: false, err: JSON.stringify(res.value.err), sig };
    return { ok: true, sig };
  } catch (e) {
    return { ok: false, err: String(e.message || e).slice(0, 300) };
  }
}

async function pass(ctx) {
  const { conn, wallet, cfg } = ctx;
  const mint = new PublicKey(cfg.mint);
  const out = { mint: cfg.mint, wallet: wallet.publicKey.toBase58(), live: false };
  out.balance = await conn.getBalance(wallet.publicKey, "confirmed");
  const info = await conn.getAccountInfo(mint, "confirmed");
  if (!info) return { ...out, state: "the coin is not live yet" };
  out.live = true; out.tokenProgram = info.owner.toBase58();           // pump coins are Token 2022: read the owner, never assume

  const sc = await conn.getAccountInfo(pump.feeSharingConfigPda(mint), "confirmed");
  if (!sc) return { ...out, split: null, state: "the coin has no fee split, so there is nothing this program may claim" };
  const s = pump.PUMP_SDK.decodeSharingConfig(sc);
  const to = s.shareholders.map((h) => ({ address: h.address.toBase58(), bps: Number(h.shareBps) }));
  out.split = { to, locked: !!s.adminRevoked, admin: s.admin.toBase58(), allToUploader: to.length === 1 && to[0].address === out.wallet && to[0].bps === 10000 };

  const sdk = new pump.OnlinePumpSdk(conn);
  let m;
  try { m = await sdk.getMinimumDistributableFee(mint, undefined, { payer: wallet.publicKey }); }
  catch (e) { return { ...out, state: "could not read what is due", error: String(e.message || e).slice(0, 200) }; }
  out.due = Number(m.distributableFees); out.minimum = Number(m.minimumRequired); out.graduated = !!m.isGraduated;
  if (!m.canDistribute || out.due < cfg.minClaimLamports) return { ...out, state: "nothing to claim yet" };
  if (out.balance < cfg.minGasLamports) return { ...out, state: "the wallet cannot pay for a claim: it needs a little SOL once" };

  const d = await sdk.buildDistributeCreatorFeesInstructions(mint, { payer: wallet.publicKey });
  const r = await trySend(conn, wallet, d.instructions, cfg.priorityMicroLamports);
  if (!r.ok) return { ...out, state: r.dry ? "dry run" : "claim did not go through", error: r.err, logs: r.logs };
  let got = null, others = null;
  for (let i = 0; i < 8 && got === null; i++) {
    // asked for raw: the library cannot read every transaction version, the balances are all that is needed
    const t = await conn._rpcRequest("getTransaction", [r.sig, { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 1 }]).then((x) => x.result, () => null);
    if (t && t.meta) { got = t.meta.postBalances[0] - t.meta.preBalances[0]; others = othersIn(t, to.filter((h) => h.address !== out.wallet).map((h) => h.address)); break; }
    await sleep(800);
  }
  out.claim = { sig: r.sig, lamports: got, others };      // others: what the same claim paid to the other wallets of the split
  ledger({ kind: "claim", sig: r.sig, lamports: got, others, due: out.due });
  log({ event: "claimed", lamports: got, sig: r.sig });
  return { ...out, state: "claimed" };
}

async function main() {
  const wallet = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(process.env.NUMEN_WALLET || path.join(ETC, "uploader.json"), "utf8"))));
  const conn = new Connection(rpcUrl(), "confirmed");
  const keep = readState();
  const totals = { claimedLamports: keep.claimedLamports || 0, claims: keep.claims || 0, lastClaim: keep.lastClaim || null,
    othersLamports: typeof keep.othersLamports === "number" ? keep.othersLamports : await countOthersSoFar(conn).catch(() => 0) };
  log({ event: "keeper started", wallet: wallet.publicKey.toBase58(), dry: DRY });
  let last = "";
  for (;;) {
    let cfg, out;
    try {
      cfg = loadCfg();
      out = cfg.enabled ? await pass({ conn, wallet, cfg }) : { state: "held", mint: cfg.mint, wallet: wallet.publicKey.toBase58() };
    } catch (e) { out = { state: "error", error: String(e.message || e).slice(0, 300) }; cfg = cfg || DEFAULTS; }
    if (out.claim && out.claim.lamports > 0) { totals.claimedLamports += out.claim.lamports; totals.othersLamports += out.claim.others || 0; totals.claims++; totals.lastClaim = { ...out.claim, t: Date.now() }; }
    writeState({ t: Date.now(), ...out, ...totals });
    if (out.state !== last) { log({ event: "state", state: out.state, error: out.error, split: out.split, due: out.due }); last = out.state; }
    if (process.env.KEEPER_ONCE) { console.log(JSON.stringify({ ...out, ...totals }, null, 1)); return; }
    await sleep((out.live ? cfg.everySec : cfg.waitSec) * 1000);
  }
}
main().catch((e) => { log({ event: "fatal", error: String(e.message || e) }); process.exit(1); });
