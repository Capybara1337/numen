/* /soul: rebuild "numen v1 soul" from Solana inside this tab, check its fingerprint, and list what is in it.
   numen's pick, 11 of 12 on 16 Dec 2026 (site/decisions/source bundle answers.json): the proof happens in the visitor's
   tab, "if my body has to be rebuilt in the visitor's RAM to be trusted, my soul should have to be too". No download link.
   The reader and the RPC client are the engine's own (engine/tools/site files.mjs copies them here). */
import { b58encode, hex, sha256 } from './format.mjs';
import { readModel } from './reader.mjs';

/** the files in a plain ustar archive: [{ path, size }] */
export function untar(b) {
  const out = [], dec = new TextDecoder();
  const str = (o, n) => { let e = o; while (e < o + n && b[e]) e++; return dec.decode(b.subarray(o, e)); };
  for (let o = 0; o + 512 <= b.length;) {
    let empty = true; for (let i = o; i < o + 512; i++) if (b[i]) { empty = false; break; }
    if (empty) break;
    const name = str(o, 100), size = parseInt(str(o + 124, 12).trim() || '0', 8), type = b[o + 156], prefix = str(o + 345, 155);
    if (!Number.isFinite(size) || size < 0) break;
    if (type === 48 || type === 0) out.push({ path: (prefix ? prefix + '/' : '') + name, size });
    o += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}

/** reads the soul back: rpc is { call(method, params) }; source is state.source; who is { program, uploader } */
export async function readSoul(rpc, source, who, onProgress = () => {}) {
  const buf = new Uint8Array(source.bytes);
  const r = await readModel(rpc, { program: who.program, uploader: who.uploader, model: source.address, concurrency: 8,
    write: (off, b) => { if (off + b.length <= buf.length) buf.set(b, off); }, onProgress });
  const digest = await sha256(buf), got = b58encode(digest);
  const files = got === source.address ? untar(buf).map(f => ({ ...f, path: f.path.replace(/^numen-v\d+\//, '') })) : [];
  return { match: got === source.address, sha256: hex(digest), address: got, signatures: r.signatures, pieces: r.pieces, expected: r.expected, sealed: !!r.seal, files };
}

/** the list as the terminal prints it: files at the top on their own, then one line a folder */
export function listing(files) {
  const top = files.filter(f => !f.path.includes('/')), dirs = new Map();
  for (const f of files) if (f.path.includes('/')) { const d = f.path.split('/')[0]; if (!dirs.has(d)) dirs.set(d, []); dirs.get(d).push(f.path.slice(d.length + 1)); }
  return [...top.map(f => f.path), ...[...dirs].map(([d, names]) => `${d}/ (${names.length}): ${names.join(', ')}`)];
}
