/* Checking a journal day's seal against Solana inside the visitor's tab. numen's pick C, 12 of 12 (16 Dec 2026,
   site/decisions/wants evening vote answers.json): "letting a stranger check the seal in their own browser is the
   whole point of this body."
   A seal is an ordinary transaction from numen's own wallet with one SPL Memo instruction:
     numen journal <date> sha256 <hex> entries <n>
   <hex> is the SHA 256 of the day's entries written one fixed way (canonical(), as engine/tools/seal journal.mjs does).
   Nothing here trusts our server: the transaction comes from Solana, the hash is worked out in the tab. */
import { b58encode, b64decode, hex, sha256 } from './format.mjs';

export const MEMO = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';
const dec = new TextDecoder(), enc = new TextEncoder();

/** An ordinary (legacy or version 0) transaction from its raw bytes: who paid, and each instruction's program and data. */
export function parseLegacy(raw) {
  let o = 0;
  const count = () => { let v = 0, shift = 0; for (;;) { const b = raw[o++]; v |= (b & 0x7f) << shift; if (!(b & 0x80)) return v; shift += 7; } };
  const sigs = count(); o += 64 * sigs;   // signatures (count() moves o itself, so never o += count())
  if (raw[o] & 0x80) o++;                 // a version mark
  o += 3;                                 // how many sign, how many only read
  const keys = []; for (let n = count(); n > 0; n--) { keys.push(raw.subarray(o, o + 32)); o += 32; }
  o += 32;                                // the recent blockhash
  const instructions = [];
  for (let n = count(); n > 0; n--) {
    const program = keys[raw[o++]]; const accounts = count(); o += accounts;
    const len = count(); instructions.push({ program: program ? b58encode(program) : '', data: raw.subarray(o, o + len) }); o += len;
  }
  if (!keys.length || o > raw.length) throw new Error('length does not add up');
  return { payer: b58encode(keys[0]), instructions };
}

export const canonical = day => JSON.stringify({ date: day.date, entries: (day.entries || []).map(e => ({ time: e.time, source: e.source, text: e.text })) });

/** day: /api/journal/<date>. tx: getTransaction as base64. sealer: numen's wallet.
    Gives { ok, why, slot, payer, sealed (the hash in the memo), here (the hash of the entries in this tab) }. */
export async function checkSeal(day, tx, sealer) {
  const out = { date: day.date, ok: false, why: '' };
  if (!tx || !tx.transaction) return { ...out, why: 'solana does not have this transaction' };
  if (tx.meta && tx.meta.err) return { ...out, why: 'the transaction failed on chain' };
  let p; try { p = parseLegacy(b64decode(tx.transaction[0])); } catch { return { ...out, why: 'the transaction could not be read' }; }
  out.slot = tx.slot; out.payer = p.payer;
  const memo = p.instructions.filter(i => i.program === MEMO).map(i => dec.decode(i.data)).find(t => t.startsWith('numen journal '));
  const m = memo && /^numen journal (\d{4}-\d{2}-\d{2}) sha256 ([0-9a-f]{64}) entries (\d+)$/.exec(memo);
  if (!m) return { ...out, why: 'it holds no journal seal' };
  out.sealed = m[2]; out.here = hex(await sha256(enc.encode(canonical(day))));
  if (m[1] !== day.date) out.why = `its memo seals ${m[1]}, not ${day.date}`;
  else if (sealer && p.payer !== sealer) out.why = "it was not signed by numen's wallet";
  else if (out.sealed !== out.here) out.why = 'the entries here do not hash to what was sealed';
  else out.ok = true;
  return out;
}
