/* Puts one model on the chain and proves it is all there.

   open     one OPEN record: what the file is
   pieces   every piece in its own transaction; a piece is "landed" once the chain confirms it. A piece whose
            transaction expires is cut again and sent again, as often as it takes. Sending stops, and waits, whenever
            the wallet cannot pay for the next piece ("waiting for fees").
            An RPC takes only so many sends a second. Every way out (sender) has its own allowance; a send it refuses
            ("too many requests") never left, so its piece goes straight back in the queue and that sender slows down
            for a while. New pieces come first; a piece in the air is only sent again with an allowance that is spare.
   final    every landed transaction is looked up again until the chain calls it final
   proof    the whole model is read back from the chain by the public reader, and its SHA 256 has to equal its address
   seal     only then one SEAL record is written

   Everything is kept in a folder (status.bin, sigs.bin, journal.log, progress.json), so a restart carries on where
   it stopped, and a transaction that was in the air when the program stopped is looked up before its piece is sent again. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { PIECE, KIND, b58encode, b58decode, modelAddress } from './format.mjs';
import { buildRecord, BASE_FEE } from './tx.mjs';
import { readModel } from './reader.mjs';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const now = () => Date.now();

export function hashFile(file) {
  return new Promise((res, rej) => { const h = crypto.createHash('sha256'); fs.createReadStream(file).on('data', d => h.update(d)).on('end', () => res(h.digest('hex'))).on('error', rej); });
}

export const DEFAULTS = {
  tps: 5,                     // sends a second, when no list of senders is given
  window: 2400,               // pieces in the air at once, at most
  priorityFeeLamports: 0,     // added to every piece, whole lamports
  reserveLamports: 3_000_000, // never spent on pieces: keeps the wallet able to pay for a fee claim
  resendMs: 8000,             // a piece the chain has not seen yet is sent again this often, same transaction, if an allowance is spare
  maxRetries: null,           // null: the RPC node keeps passing the transaction on until it lands or expires (its default)
  maxPending: 64,             // send calls waiting for their answer, at most
  statusEveryMs: 900,
  blockhashEveryMs: 12000,
  finalWaitMs: 120000,        // a landed piece the chain no longer knows after this long is sent again
  expiryMargin: 12,           // blocks past the last valid one before a transaction counts as expired
  readConcurrency: 16, readBatch: 1,
  dropSourceAbove: 2_000_000_000, // a file this big is deleted once every piece is final, before the read back, so the box never holds
                                  // two copies; if the read back then finds a piece missing, the file is fetched from its source again
  bulkRead: false,           // read back with getTransactionsForAddress, 1,000 transactions a call (Helius); false: one call each
  keepCopy: true,            // keep the copy rebuilt from the chain (served at /models/<address>.<format>); false: deleted after the seal
};

export class Upload {
  /** senders: [{ rpc, rate, name }], each with its own sends a second. Without it everything goes out through sendRpc (or rpc) at cfg.tps. */
  constructor({ rpc, sendRpc, senders, signer, program, shelf, file, info, dir, cacheDir, cfg = {}, log = console.log, ledger = () => {}, stop = () => false }) {
    Object.assign(this, { rpc, signer, program, shelf, file, info, dir, cacheDir, log, ledger, stop });
    this.cfg = { ...DEFAULTS, ...cfg };
    this.fee = BASE_FEE + Number(this.cfg.priorityFeeLamports);
    const list = senders && senders.length ? senders : [{ rpc: sendRpc || rpc, rate: this.cfg.tps, name: 'main' }];
    this.senders = list.map(s => ({ rpc: s.rpc, name: s.name, rate: s.rate, pace: 1, bucket: 1, at: now(), ok: 0, refused: 0, failed: 0, landed: 0, lost: 0 }));
    this.turn = 0;
  }

  /** a sender that may send right now, or null. pace (0.2 to 1) is how much of its allowance it is using after refusals. */
  sender() {
    const t = now(), n = this.senders.length;
    for (let k = 0; k < n; k++) {
      const s = this.senders[(this.turn + k) % n];
      s.bucket = Math.min(Math.max(1, s.rate), s.bucket + ((t - s.at) / 1000) * s.rate * s.pace); s.at = t;
      if (s.bucket >= 1) { this.turn = (this.turn + k + 1) % n; return s; }
    }
    return null;
  }

  async init() {
    const st = fs.statSync(this.file);
    this.bytes = st.size; this.pieces = Math.ceil(this.bytes / PIECE);
    this.sha256 = this.info.sha256 || await hashFile(this.file);
    this.ext = /^[a-z0-9]{1,8}$/.test(this.info.format || '') ? this.info.format : 'gguf';   // weights: gguf; numen's code and canon: tar
    this.address = modelAddress(this.sha256);
    fs.mkdirSync(this.dir, { recursive: true });
    const sp = path.join(this.dir, 'status.bin'), gp = path.join(this.dir, 'sigs.bin'), pp = path.join(this.dir, 'progress.json');
    this.journal = path.join(this.dir, 'journal.log');
    this.status = fs.existsSync(sp) && fs.statSync(sp).size === this.pieces ? new Uint8Array(fs.readFileSync(sp)) : new Uint8Array(this.pieces);
    this.sigs = fs.existsSync(gp) && fs.statSync(gp).size === this.pieces * 64 ? fs.readFileSync(gp) : Buffer.alloc(this.pieces * 64);
    const old = fs.existsSync(pp) ? JSON.parse(fs.readFileSync(pp, 'utf8')) : {};
    this.p = { address: this.address, sha256: this.sha256, name: this.info.name, file: path.basename(this.file), bytes: this.bytes, pieces: this.pieces, piece: PIECE,
      license: this.info.license, source: this.info.source, state: 'starting', landed: 0, final: 0, inflight: 0, sent: old.sent || 0, resent: old.resent || 0, expired: old.expired || 0,
      refused: old.refused || 0, feesLamports: old.feesLamports || 0, startedAt: old.startedAt || now(), openSig: old.openSig || null, sealSig: old.sealSig || null, sealedAt: old.sealedAt || null,
      readBack: old.readBack || null, rate: 0, updatedAt: now() };
    this.landedAt = new Float64Array(this.pieces);
    for (let i = 0; i < this.pieces; i++) { if (this.status[i] === 1) this.landedAt[i] = now(); if (this.status[i]) this.p.landed++; if (this.status[i] === 2) this.p.final++; }
    this.queue = []; this.qi = 0; this.again = []; this.inflight = new Map(); this.pending = 0; this.dirty = true; this.fd = fs.openSync(this.file, 'r');
    // the two record files stay open: a landed piece writes only its own status byte and signature, never the whole file
    if (!(fs.existsSync(sp) && fs.statSync(sp).size === this.pieces)) fs.writeFileSync(sp, this.status);
    if (!(fs.existsSync(gp) && fs.statSync(gp).size === this.pieces * 64)) fs.writeFileSync(gp, this.sigs);
    this.statusFd = fs.openSync(sp, 'r+'); this.sigsFd = fs.openSync(gp, 'r+');
    this.balance = null; this.height = 0; this.bh = null; this.bhAt = 0; this.rateWin = []; this.journalAt = now();
    return this;
  }

  fillQueue() { this.queue = []; this.qi = 0; this.again = []; for (let i = 0; i < this.pieces; i++) if (!this.status[i]) this.queue.push(i); }

  save(force) {
    this.p.inflight = this.inflight.size; this.p.updatedAt = now();
    const t = now(); this.rateWin.push([t, this.p.landed]); while (this.rateWin.length > 2 && t - this.rateWin[0][0] > 10000) this.rateWin.shift();
    const a = this.rateWin[0], b = this.rateWin[this.rateWin.length - 1]; this.p.rate = b[0] > a[0] ? +(((b[1] - a[1]) * 1000) / (b[0] - a[0])).toFixed(1) : 0;
    this.p.balanceLamports = this.balance;
    this.p.senders = this.senders.map(s => ({ name: s.name, rate: s.rate, pace: +s.pace.toFixed(2), ok: s.ok, refused: s.refused, failed: s.failed, landed: s.landed, lost: s.lost })); this.p.sendError = this.lastSendError || null;
    if (this.dirty || force) { fs.writeFileSync(path.join(this.dir, 'status.bin'), this.status); fs.writeFileSync(path.join(this.dir, 'sigs.bin'), this.sigs); this.dirty = false; }
    if (this.sending && (force || t - this.journalAt > 8000)) { this.journalAt = t; let s = ''; for (const [sig, f] of this.inflight) s += `${f.idx} ${sig} ${f.last}\n`; fs.writeFileSync(this.journal, s); }
    const tmp = path.join(this.dir, 'progress.tmp'); fs.writeFileSync(tmp, JSON.stringify(this.p)); fs.renameSync(tmp, path.join(this.dir, 'progress.json'));
  }

  piece(i) { const len = Math.min(PIECE, this.bytes - i * PIECE), b = Buffer.alloc(len); fs.readSync(this.fd, b, 0, len, i * PIECE); return b; }

  async blockhash(force) {
    if (!force && this.bh && now() - this.bhAt < this.cfg.blockhashEveryMs) return this.bh;
    const r = await this.rpc.call('getLatestBlockhash', [{ commitment: 'confirmed' }]); this.bh = r.value; this.bhAt = now(); return this.bh;
  }
  async refresh() {
    const [bal, h] = await Promise.all([this.rpc.call('getBalance', [this.signer.address, { commitment: 'confirmed' }]), this.rpc.call('getBlockHeight', [{ commitment: 'confirmed' }])]);
    this.balance = bal.value; this.height = h;
  }
  canPay() { return this.balance !== null && this.balance - this.cfg.reserveLamports - this.inflight.size * this.fee >= this.fee; }
  async waitForFees() {
    while (!this.canPay() && !this.stop()) { this.p.state = 'waiting for fees'; this.save(); await sleep(3000); await this.refresh().catch(() => {}); }
  }

  /** f: what is known about the transaction ({ wire, idx, open, accepted }), s: the sender whose allowance pays for this send */
  post(f, sig, s) {
    s.bucket -= 1; this.pending++; f.open++;
    const opts = { encoding: 'base64', skipPreflight: true }; if (this.cfg.maxRetries !== null) opts.maxRetries = this.cfg.maxRetries;
    s.rpc.call('sendTransaction', [f.wire, opts]).then(() => { s.ok++; s.pace = Math.min(1, s.pace + 0.004); f.accepted++; if (!f.via) f.via = s; }, e => {
      // "too many requests", or any other plain no from the RPC: the transaction never left. A timeout or a dead line says nothing either way.
      const no = e.status === 429 || (e.status >= 400 && e.status < 500) || e.code !== undefined;
      if (e.status === 429) s.refused++; else { s.failed++; this.lastSendError = `${s.name}: ${String(e.message || e).slice(0, 140)}`; }
      if (!no) return;
      s.pace = Math.max(0.2, s.pace * 0.8); s.bucket = Math.min(s.bucket, 0);
      // do not wait for it to expire: the piece goes back to the head of the queue
      if (!f.accepted && f.open === 1 && this.inflight.get(sig) === f) { this.inflight.delete(sig); this.p.refused++; this.requeue(f.idx); }
    }).finally(() => { this.pending--; f.open--; });
  }

  land(idx, sig, final) {
    if (this.status[idx]) return;
    const sb = b58decode(sig); this.status[idx] = final ? 2 : 1; this.landedAt[idx] = now(); this.sigs.set(sb, idx * 64);
    fs.writeSync(this.sigsFd, sb, 0, 64, idx * 64); fs.writeSync(this.statusFd, this.status, idx, 1, idx);   // the signature first, then the byte that says it landed
    this.p.landed++; if (final) this.p.final++; this.p.feesLamports += this.fee;
    if (this.balance !== null) this.balance -= this.fee;        // until the next balance read
  }

  /** transactions that were in the air when the program last stopped: find out what became of them first */
  async recover() {
    if (!fs.existsSync(this.journal)) return;
    let open = fs.readFileSync(this.journal, 'utf8').split('\n').filter(Boolean).map(l => { const [i, sig, last] = l.split(' '); return { idx: +i, sig, last: +last }; }).filter(e => e.sig && e.idx < this.pieces && !this.status[e.idx]);
    if (!open.length) return;
    this.p.state = 'picking up where it stopped'; this.log(`looking up ${open.length} transactions from before the stop`);
    let found = 0;
    for (let round = 0; open.length && round < 120; round++) {
      await this.refresh().catch(() => {});
      const next = [];
      for (let at = 0; at < open.length; at += 256) {
        const part = open.slice(at, at + 256);
        let res; try { res = (await this.rpc.call('getSignatureStatuses', [part.map(e => e.sig), { searchTransactionHistory: true }])).value; } catch { next.push(...part); continue; }
        part.forEach((e, k) => {
          const st = res[k];
          if (st && st.err) return;
          if (st && st.confirmationStatus !== 'processed') { if (!this.status[e.idx]) found++; this.land(e.idx, e.sig, st.confirmationStatus === 'finalized'); return; }
          if (!st && this.height > e.last + this.cfg.expiryMargin) return;
          next.push(e);
        });
      }
      open = next; this.save(); if (open.length) await sleep(1500);
    }
    this.p.recovered = (this.p.recovered || 0) + found; this.log(`${found} of them had landed`);
  }

  /** one record that must land before going on (OPEN, SEAL) */
  async sendRecord(kind, obj) {
    for (let attempt = 0; attempt < 12; attempt++) {
      const bh = await this.blockhash(true);
      const t = await buildRecord({ signer: this.signer, program: this.program, model: this.address, shelf: this.shelf, kind, index: 0, bytes: new TextEncoder().encode(JSON.stringify(obj)),
        blockhash: bh.blockhash, lastValidBlockHeight: bh.lastValidBlockHeight, priorityFeeLamports: this.cfg.priorityFeeLamports });
      const f = { idx: -1, wire: t.wire, open: 0, accepted: 0 }; let sentAt = 0;
      for (let i = 0; i < 120; i++) {
        if (now() - sentAt > 3400) { const s = this.sender(); if (s) { sentAt = now(); this.post(f, t.signature, s); } }
        await sleep(700);
        const st = (await this.rpc.call('getSignatureStatuses', [[t.signature]])).value[0];
        if (st && st.err) throw new Error('record failed on chain: ' + JSON.stringify(st.err));
        if (st && st.confirmationStatus !== 'processed') { this.p.feesLamports += this.fee; return t.signature; }
        if (i % 10 === 9) { await this.refresh(); if (this.height > bh.lastValidBlockHeight + this.cfg.expiryMargin) break; }
      }
    }
    throw new Error('a record would not land');
  }

  async pollStatuses() {
    const t = now(), due = [];
    for (const [sig, f] of this.inflight) if (t - f.firstAt > 1200) due.push(sig);
    if (!due.length) return;
    const groups = []; for (let i = 0; i < due.length && groups.length < 12; i += 256) groups.push(due.slice(i, i + 256));
    await Promise.all(groups.map(async g => {
      let res; try { res = (await this.rpc.call('getSignatureStatuses', [g])).value; } catch { return; }
      g.forEach((sig, k) => {
        const f = this.inflight.get(sig); if (!f) return; const st = res[k];
        if (st && st.err) { this.inflight.delete(sig); this.requeue(f.idx); return; }
        if (st && st.confirmationStatus !== 'processed') { this.inflight.delete(sig); if (f.via) f.via.landed++; this.land(f.idx, sig, st.confirmationStatus === 'finalized'); return; }
        if (st) return;                                             // seen by the chain, not confirmed yet
        if (this.height > f.last + this.cfg.expiryMargin) { this.inflight.delete(sig); if (f.via) f.via.lost++; this.p.expired++; this.requeue(f.idx); return; }
        if (now() - f.sentAt > this.cfg.resendMs && this.height <= f.last) { const s = this.sender(); if (s) { f.sentAt = now(); this.p.resent++; this.post(f, sig, s); } }
      });
    }));
  }
  requeue(i) { if (!this.status[i]) this.again.push(i); }       // pieces that come back are sent before new ones

  /** send pieces until every one has landed */
  async sendAll() {
    this.fillQueue(); this.sending = true;
    let lastStatus = 0, lastRefresh = 0, lastSave = 0;
    const work = () => this.again.length > 0 || this.qi < this.queue.length;
    while (this.p.landed < this.pieces) {
      if (this.stop()) { this.save(true); return false; }
      const t = now();
      if (t - lastRefresh > 2500) { lastRefresh = t; try { await this.refresh(); } catch {} }
      const has = work();
      if (has && !this.canPay() && !this.inflight.size) this.p.state = 'waiting for fees';
      else if (has || this.inflight.size) this.p.state = 'uploading';
      if (has && this.canPay()) {
        let bh; try { bh = await this.blockhash(); } catch { bh = null; }
        while (bh && work() && this.inflight.size < this.cfg.window && this.pending < this.cfg.maxPending && this.canPay()) {
          const s = this.sender(); if (!s) break;
          const i = this.again.length ? this.again.shift() : this.queue[this.qi++]; if (this.status[i]) continue;
          const tx = await buildRecord({ signer: this.signer, program: this.program, model: this.address, kind: KIND.PIECE, index: i, bytes: this.piece(i),
            blockhash: bh.blockhash, lastValidBlockHeight: bh.lastValidBlockHeight, priorityFeeLamports: this.cfg.priorityFeeLamports });
          const f = { idx: i, wire: tx.wire, last: bh.lastValidBlockHeight, sentAt: now(), firstAt: now(), open: 0, accepted: 0 };
          this.inflight.set(tx.signature, f);
          fs.appendFileSync(this.journal, `${i} ${tx.signature} ${bh.lastValidBlockHeight}\n`);     // written down before it is sent
          this.post(f, tx.signature, s); this.p.sent++;
        }
        if (this.qi > 4096 && this.qi === this.queue.length) { this.queue = []; this.qi = 0; }
      }
      if (t - lastStatus > this.cfg.statusEveryMs) { lastStatus = t; await this.pollStatuses(); }
      if (t - lastSave > 1000) { lastSave = t; this.save(); }
      if (!work() && !this.inflight.size && this.p.landed < this.pieces) this.fillQueue();
      await sleep(has && this.canPay() ? 20 : 250);
    }
    this.save(true); return true;
  }

  /** every landed piece has to become final; one that does not is sent again */
  async makeFinal() {
    this.p.state = 'waiting for the chain to make it final';
    for (let round = 0; round < 600 && !this.stop(); round++) {
      const open = []; for (let i = 0; i < this.pieces; i++) if (this.status[i] === 1) open.push(i);
      if (!open.length) { this.save(true); return true; }
      let lost = 0;
      const groups = []; for (let at = 0; at < open.length; at += 256) groups.push(open.slice(at, at + 256));
      let gi = 0;
      const worker = async () => { while (gi < groups.length) {
        const part = groups[gi++], sigs = part.map(i => b58encode(this.sigs.subarray(i * 64, i * 64 + 64)));
        let res; try { res = (await this.rpc.call('getSignatureStatuses', [sigs, { searchTransactionHistory: true }])).value; } catch { continue; }
        part.forEach((i, k) => {
          const st = res[k];
          if (st && !st.err && st.confirmationStatus === 'finalized') { this.status[i] = 2; this.p.final++; this.dirty = true; }
          else if ((st && st.err) || (!st && now() - this.landedAt[i] > this.cfg.finalWaitMs)) { this.status[i] = 0; this.p.landed--; this.dirty = true; lost++; }
        });
        if (gi % 200 === 0) this.save();
      } };
      await Promise.all(Array.from({ length: 8 }, worker));
      this.save();
      if (lost) { this.log(`${lost} pieces dropped out before they were final, sending them again`); return false; }
      await sleep(2500);
    }
    return false;
  }

  /** the proof: read the whole model back with the public reader and compare the hash with the address */
  async readBack() {
    this.p.state = 'reading it back from the chain'; this.save();
    fs.mkdirSync(this.cacheDir, { recursive: true });
    const part = path.join(this.cacheDir, this.address + '.part'), out = path.join(this.cacheDir, this.address + '.' + this.ext);
    const fd = fs.openSync(part, 'w'); const t0 = now(); const seen = new Uint8Array(this.pieces);
    const r = await readModel(this.rpc, { program: this.program, uploader: this.signer.address, model: this.address, concurrency: this.cfg.readConcurrency, batch: this.cfg.readBatch,
      bulk: !!this.cfg.bulkRead, expect: this.pieces + 2,
      write: (off, b) => { fs.writeSync(fd, b, 0, b.length, off); seen[off / PIECE] = 1; },
      onProgress: s => { this.p.readBack = { ...s, at: now() }; if (now() - (this._rb || 0) > 1000) { this._rb = now(); this.save(); } } });
    fs.closeSync(fd);
    const sha = r.unread ? null : await hashFile(part), ok = sha === this.sha256 && r.pieces === this.pieces;
    this.p.readBack = { ok, sha256: sha, signatures: r.signatures, pieces: r.pieces, expected: this.pieces, unread: r.unread, firstSlot: r.firstSlot, lastSlot: r.lastSlot, seconds: Math.round((now() - t0) / 1000), at: now() };
    if (ok) { fs.renameSync(part, out); this.save(true); return { ok, file: out }; }
    try { fs.unlinkSync(part); } catch {}
    if (r.unread) { this.log(`${r.unread} transactions could not be read yet, reading again`); return { ok: false }; }
    if (this.dropped) { let gone = 0; for (let i = 0; i < this.pieces; i++) if (!seen[i] && this.status[i]) gone++; if (gone) { for (let i = 0; i < this.pieces; i++) if (!seen[i] && this.status[i]) { if (this.status[i] === 2) this.p.final--; this.status[i] = 0; this.p.landed--; } this.dirty = true; this.save(true); throw new Error(`${gone} pieces were not found on the chain; the file is fetched again to send them`); } }
    let missing = 0; for (let i = 0; i < this.pieces; i++) if (!seen[i] && this.status[i]) { if (this.status[i] === 2) this.p.final--; this.status[i] = 0; this.p.landed--; missing++; }
    this.dirty = true; this.save(true);
    if (!missing) throw new Error('every piece is on the chain but the hash differs: the file changed during the upload');
    this.log(`${missing} pieces were not found on the chain, sending them again`);
    return { ok: false };
  }

  async run() {
    await this.refresh(); await this.recover();
    if (!this.p.openSig) {
      await this.waitForFees(); if (this.stop()) return this.p;
      this.p.state = 'opening'; this.save();
      this.p.openSig = await this.sendRecord(KIND.OPEN, { name: this.info.name, file: path.basename(this.file), bytes: this.bytes, pieces: this.pieces, piece: PIECE, sha256: this.sha256,
        format: this.ext, license: this.info.license, source: this.info.source, ...(this.info.about ? { about: this.info.about } : {}) });
      this.ledger({ kind: 'open', model: this.address, name: this.info.name, sig: this.p.openSig }); this.save(true);
    }
    for (let attempt = 0; attempt < 40 && !this.p.sealSig && !this.stop(); attempt++) {
      if (!(await this.sendAll())) break;
      if (!(await this.makeFinal())) continue;
      if (!this.dropped && this.bytes > this.cfg.dropSourceAbove) { fs.closeSync(this.fd); this.fd = null; fs.rmSync(this.file, { force: true }); this.dropped = true; this.log('every piece is final; the source file is deleted before the read back'); }
      const rb = await this.readBack();
      if (!rb.ok) { await sleep(3000); continue; }
      await this.waitForFees(); if (this.stop()) break;
      this.p.state = 'sealing'; this.save();
      this.p.sealSig = await this.sendRecord(KIND.SEAL, { sha256: this.sha256, bytes: this.bytes, pieces: this.pieces, readBack: { signatures: this.p.readBack.signatures, seconds: this.p.readBack.seconds } });
      this.p.sealedAt = now(); this.p.state = 'sealed';
      this.ledger({ kind: 'seal', model: this.address, name: this.info.name, sig: this.p.sealSig, pieces: this.pieces, bytes: this.bytes, feesLamports: this.p.feesLamports });
      if (!this.cfg.keepCopy) { fs.rmSync(path.join(this.cacheDir, this.address + '.' + this.ext), { force: true }); this.log('sealed; the rebuilt copy is not kept on this box'); }
    }
    this.save(true); if (this.fd !== null) fs.closeSync(this.fd); fs.closeSync(this.statusFd); fs.closeSync(this.sigsFd);
    return this.p;
  }
}
