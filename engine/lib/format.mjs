/* numen: the format. No dependencies, runs in Node and in a browser tab.

   A model is one file. Its address is the SHA 256 of the file, written the way Solana writes addresses.
   The file is cut into pieces of PIECE bytes. Every piece is the instruction data of one call to the carrier
   program, in one version 1 transaction, and that call names the model's address as its only account, so
   every piece of a model can be listed with one ordinary RPC call (getSignaturesForAddress).

   instruction data = "mn", version (1), kind, index (u32, little endian), then the bytes
     kind 0  PIECE  index = which piece, bytes = that piece of the file
     kind 1  OPEN   index = 0, bytes = JSON about the file (name, size, piece count, license, source)
     kind 2  SEAL   index = 0, bytes = JSON written after every piece was read back from the chain and the hash matched

   OPEN and SEAL also name the shelf address, so the list of all models is one RPC call too.
   A reader trusts nothing here: it keeps only pieces signed by the uploader wallet, puts them in order, and the
   SHA 256 of the result has to equal the model's address. */

export const PIECE = 3840;
export const KIND = { PIECE: 0, OPEN: 1, SEAL: 2 };
export const HEADER = 8;
const MAGIC0 = 0x6d, MAGIC1 = 0x6e, VERSION = 1; // "mn": numen's records

export function encodeData(kind, index, bytes) {
  const out = new Uint8Array(HEADER + bytes.length);
  out[0] = MAGIC0; out[1] = MAGIC1; out[2] = VERSION; out[3] = kind;
  out[4] = index & 255; out[5] = (index >>> 8) & 255; out[6] = (index >>> 16) & 255; out[7] = (index >>> 24) & 255;
  out.set(bytes, HEADER);
  return out;
}

export function decodeData(data) {
  if (!data || data.length < HEADER || data[0] !== MAGIC0 || data[1] !== MAGIC1 || data[2] !== VERSION) return null;
  const kind = data[3];
  if (kind !== KIND.PIECE && kind !== KIND.OPEN && kind !== KIND.SEAL) return null;
  const index = (data[4] | (data[5] << 8) | (data[6] << 16) | (data[7] << 24)) >>> 0;
  return { kind, index, bytes: data.subarray(HEADER) };
}

/* ---------- base58, as Solana writes addresses and signatures ---------- */
const ALPHA = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const AMAP = new Int8Array(128).fill(-1); for (let i = 0; i < 58; i++) AMAP[ALPHA.charCodeAt(i)] = i;

export function b58encode(bytes) {
  let zeros = 0; while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  const digits = [];
  for (let i = zeros; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) { carry += digits[j] << 8; digits[j] = carry % 58; carry = (carry / 58) | 0; }
    while (carry) { digits.push(carry % 58); carry = (carry / 58) | 0; }
  }
  let s = '1'.repeat(zeros);
  for (let i = digits.length - 1; i >= 0; i--) s += ALPHA[digits[i]];
  return s;
}

export function b58decode(str) {
  let zeros = 0; while (zeros < str.length && str[zeros] === '1') zeros++;
  const bytes = [];
  for (let i = zeros; i < str.length; i++) {
    const c = str.charCodeAt(i), v = c < 128 ? AMAP[c] : -1;
    if (v < 0) throw new Error('not base58');
    let carry = v;
    for (let j = 0; j < bytes.length; j++) { carry += bytes[j] * 58; bytes[j] = carry & 255; carry >>= 8; }
    while (carry) { bytes.push(carry & 255); carry >>= 8; }
  }
  const out = new Uint8Array(zeros + bytes.length);
  for (let i = 0; i < bytes.length; i++) out[zeros + i] = bytes[bytes.length - 1 - i];
  return out;
}

export function b64decode(s) {
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(s, 'base64'));
  const bin = atob(s), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function sha256(bytes) { return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)); }
export const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
export const unhex = s => Uint8Array.from(s.match(/../g).map(h => parseInt(h, 16)));
const utf8 = new TextEncoder();

/** the address of a model: the SHA 256 of its file, as a Solana address */
export const modelAddress = sha256hex => b58encode(unhex(sha256hex));
/** the SHA 256 a model address stands for */
export const addressHash = addr => hex(b58decode(addr));
/** the one address every OPEN and SEAL record names */
export async function shelfAddress() { return b58encode(await sha256(utf8.encode('numen shelf'))); }

/* ---------- a version 1 transaction, read from its raw bytes ----------
   0x81 | signers, readonly signers, readonly others | config mask u32 | lifetime 32 | instruction count | address count
   | addresses 32 each | config values | per instruction: program index, account count, data length u16
   | per instruction: account indexes, data | signatures 64 each */
export function parseV1(raw) {
  if (raw[0] !== 0x81) throw new Error('not a version 1 transaction');
  const signers = raw[1]; let o = 4;
  const mask = (raw[o] | (raw[o + 1] << 8) | (raw[o + 2] << 16) | (raw[o + 3] << 24)) >>> 0; o += 4;
  o += 32;
  const nIx = raw[o++], nAddr = raw[o++];
  const addresses = []; for (let i = 0; i < nAddr; i++) { addresses.push(raw.subarray(o, o + 32)); o += 32; }
  if (mask & 3) o += 8;          // priority fee, lamports
  if (mask & 4) o += 4;          // compute unit limit
  if (mask & 8) o += 4;          // loaded accounts data size limit
  if (mask & 16) o += 4;         // heap size
  if (mask >>> 5) throw new Error('unknown config field');
  const heads = []; for (let i = 0; i < nIx; i++) { heads.push({ program: raw[o], nAcc: raw[o + 1], len: raw[o + 2] | (raw[o + 3] << 8) }); o += 4; }
  const instructions = heads.map(h => { const accounts = Array.from(raw.subarray(o, o + h.nAcc)); o += h.nAcc; const data = raw.subarray(o, o + h.len); o += h.len; return { program: addresses[h.program], accounts: accounts.map(a => addresses[a]), data }; });
  if (o + 64 * signers !== raw.length) throw new Error('length does not add up');
  return { payer: addresses[0], addresses, instructions, signature: raw.subarray(o, o + 64) };
}

const same = (a, b) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };

/** One transaction as getTransaction (encoding base64) returns it. Gives the record it carries for this model,
    or null. Kept only if it succeeded, was paid by the uploader, calls the carrier, and names the model. */
export function recordOf(tx, { program, uploader, model }) {
  if (!tx || !tx.transaction || (tx.meta && tx.meta.err)) return null;
  let p; try { p = parseV1(b64decode(tx.transaction[0])); } catch { return null; }
  if (uploader && !same(p.payer, uploader)) return null;
  for (const ix of p.instructions) {
    if (!same(ix.program, program) || ix.accounts.length < 1 || !same(ix.accounts[0], model)) continue;
    const d = decodeData(ix.data); if (d) return { ...d, slot: tx.slot, blockTime: tx.blockTime ?? null };
  }
  return null;
}
