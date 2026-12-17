/* Reads a model back from the chain with ordinary RPC calls only. No dependencies, runs in Node and in a browser.
   1. getSignaturesForAddress(model address): every transaction that names the model
   2. getTransaction for each one (base64, version 1 allowed)
   3. keep the records paid by the uploader wallet, put the pieces in order
   4. the SHA 256 of the result has to equal the model's address
   With bulk, steps 1 and 2 are one call per 1,000 transactions instead (getTransactionsForAddress, oldest first, full
   transactions). Only some RPC providers offer it (Helius does); a 12 GB model reads back in minutes instead of a day. */
import { KIND, PIECE, b58decode, recordOf } from './format.mjs';

/** every signature that names an address and did not fail, newest first */
export async function listSignatures(rpc, addr, { commitment = 'finalized', onPage } = {}) {
  const out = []; let before;
  for (;;) {
    const page = await rpc.call('getSignaturesForAddress', [addr, { limit: 1000, commitment, ...(before ? { before } : {}) }]);
    for (const s of page) if (!s.err) out.push(s.signature);
    if (onPage) onPage(out.length);
    if (page.length < 1000) return out;
    before = page[page.length - 1].signature;
  }
}

/** the records of some signatures. onRecord(record, signature) for each one that counts. */
export async function readRecords(rpc, sigs, { program, uploader, model, commitment = 'finalized', concurrency = 16, batch = 1, onRecord, onProgress }) {
  const want = { program: b58decode(program), uploader: uploader ? b58decode(uploader) : null, model: b58decode(model) };
  const opts = { encoding: 'base64', maxSupportedTransactionVersion: 1, commitment };
  let next = 0, done = 0; const missing = [];
  async function worker() {
    for (;;) {
      const at = next; next += batch; if (at >= sigs.length) return;
      const part = sigs.slice(at, at + batch);
      const res = part.length === 1 ? [await rpc.call('getTransaction', [part[0], opts]).then(result => ({ result }), error => ({ error }))]
        : await rpc.batch(part.map(s => ['getTransaction', [s, opts]]));
      res.forEach((r, k) => {
        if (!r || r.error || !r.result) { missing.push(part[k]); return; }
        const rec = recordOf(r.result, want); if (rec) onRecord(rec, part[k]);
      });
      done += part.length; if (onProgress) onProgress(done, sigs.length);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, Math.ceil(sigs.length / batch))) }, worker));
  return { missing };
}

/** Every successful transaction that names an address, read in pages of 1,000 full transactions, oldest first.
    onRecord(record) for each one that counts. Returns how many successful transactions there were. */
export async function readAllBulk(rpc, { program, uploader, model, commitment = 'finalized', onRecord, onProgress }) {
  const want = { program: b58decode(program), uploader: uploader ? b58decode(uploader) : null, model: b58decode(model) };
  let token = null, n = 0;
  for (;;) {
    const opts = { transactionDetails: 'full', sortOrder: 'asc', limit: 1000, encoding: 'base64', maxSupportedTransactionVersion: 1, commitment, ...(token ? { paginationToken: token } : {}) };
    let res;
    for (let a = 0; ; a++) {
      try { res = await rpc.call('getTransactionsForAddress', [model, opts]); break; }
      catch (e) { if (a >= 8) throw e; await new Promise(r => setTimeout(r, 1000 * (a + 1))); }
    }
    const items = (res && res.data) || [];
    for (const tx of items) { if (tx.meta && tx.meta.err) continue; n++; const rec = recordOf(tx, want); if (rec) onRecord(rec); }
    if (onProgress) onProgress(n);
    token = res && res.paginationToken; if (!token || !items.length) return { signatures: n };
  }
}

/** Rebuild a whole model. write(offset, bytes) receives each piece; returns what was found.
    The caller hashes the result and compares it with the address. */
export async function readModel(rpc, { program, uploader, model, write, commitment = 'finalized', concurrency = 16, batch = 1, onProgress, bulk = false, expect = null }) {
  let open = null, seal = null, pieces = 0, top = -1, lastLen = PIECE, firstSlot = null, lastSlot = null; const seen = new Set();
  const onRecord = rec => {
    if (rec.kind === KIND.OPEN) { try { open = JSON.parse(new TextDecoder().decode(rec.bytes)); } catch {} return; }
    if (rec.kind === KIND.SEAL) { try { seal = JSON.parse(new TextDecoder().decode(rec.bytes)); } catch {} return; }
    if (seen.has(rec.index) || rec.bytes.length > PIECE) return;
    seen.add(rec.index); pieces++; write(rec.index * PIECE, rec.bytes);
    if (rec.slot) { if (firstSlot === null || rec.slot < firstSlot) firstSlot = rec.slot; if (lastSlot === null || rec.slot > lastSlot) lastSlot = rec.slot; }   // the blocks it lives in
    if (rec.index > top) { top = rec.index; lastLen = rec.bytes.length; }
  };
  let sigs, retry = [];
  if (bulk) {
    const r = await readAllBulk(rpc, { program, uploader, model, commitment, onRecord, onProgress: n => onProgress && onProgress({ stage: 'reading', done: n, of: expect || n, pieces }) });
    sigs = { length: r.signatures };
  } else {
    sigs = await listSignatures(rpc, model, { commitment, onPage: n => onProgress && onProgress({ stage: 'listing', signatures: n }) });
    retry = sigs; let rounds = 0;
    while (retry.length && rounds++ < 4) {
      const r = await readRecords(rpc, retry, { program, uploader, model, commitment, concurrency, batch, onRecord,
        onProgress: (d, t) => onProgress && onProgress({ stage: 'reading', done: d, of: t, pieces }) });
      retry = r.missing;
    }
  }
  const expected = open && Number.isInteger(open.pieces) ? open.pieces : top + 1;
  const absent = []; for (let i = 0; i < expected; i++) if (!seen.has(i)) absent.push(i);
  return { signatures: sigs.length, open, seal, pieces, expected, absent, unread: retry.length, bytes: top < 0 ? 0 : top * PIECE + lastLen, firstSlot, lastSlot };
}
