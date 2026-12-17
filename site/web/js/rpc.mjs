/* A plain JSON RPC client: fetch, a rate limit, retries. No dependencies.
   Every call is an ordinary Solana RPC call, so any RPC provider can stand in. */

const sleep = ms => new Promise(r => setTimeout(r, ms));

export function makeRpc(url, { rps = 20, retries = 6, timeout = 30000, name = '', slowMax = 8 } = {}) {
  let next = 0, id = 0, slow = 1;          // slow grows when the provider says "too many requests", up to slowMax times slower
  const stats = { calls: 0, limited: 0, errors: 0 };
  const gate = async () => { const now = Date.now(), gap = (1000 / rps) * slow; const at = Math.max(now, next); next = at + gap; if (at > now) await sleep(at - now); };
  async function post(body) {
    for (let attempt = 0; ; attempt++) {
      await gate(); stats.calls++;
      try {
        const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(timeout) });
        if (res.status === 429 || res.status >= 500) {
          if (res.status === 429) { stats.limited++; slow = Math.min(slow * 1.5, slowMax); }
          if (attempt >= retries) { const e = new Error(`rpc ${name} http ${res.status}`); e.status = res.status; e.last = true; throw e; }
          await sleep(Math.min(250 * 2 ** attempt, 8000)); continue;
        }
        slow = Math.max(1, slow * 0.95);
        return await res.json();
      } catch (e) {
        stats.errors++;
        if (e.last || attempt >= retries) throw e;
        await sleep(Math.min(250 * 2 ** attempt, 8000));
      }
    }
  }
  async function call(method, params = []) {
    const j = await post(JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }));
    if (j.error) { const e = new Error(`${method}: ${j.error.message}`); e.code = j.error.code; e.data = j.error.data; throw e; }
    return j.result;
  }
  /** several calls in one request; falls back to one by one if the provider refuses batches */
  let batchOk = true;
  async function batch(calls) {
    if (batchOk && calls.length > 1) {
      const body = calls.map(([method, params], k) => ({ jsonrpc: '2.0', id: k, method, params }));
      const j = await post(JSON.stringify(body));
      if (Array.isArray(j)) { const out = new Array(calls.length); for (const r of j) out[r.id] = r.error ? { error: r.error } : { result: r.result }; return out; }
      batchOk = false;
    }
    return Promise.all(calls.map(([m, p]) => call(m, p).then(result => ({ result }), error => ({ error }))));
  }
  return { call, batch, stats, url, get slow() { return slow; } };
}
