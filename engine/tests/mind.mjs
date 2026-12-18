// numen's endpoints (mind.mjs through api.mjs) against a throwaway settings and state folder. No chain, no RPC.
//   node tests/mind.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), engine = path.dirname(here);
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'numen-mind-')), etc = path.join(root, 'etc'), state = path.join(root, 'state');
const PORT = 8667, base = `http://127.0.0.1:${PORT}`;
let fails = 0; const ok = (cond, what) => { console.log((cond ? 'ok   ' : 'FAIL ') + what); if (!cond) fails++; };
const put = (file, obj) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof obj === 'string' ? obj : JSON.stringify(obj)); };

// settings, and a shelf with a sealed version 1 (a made up hash: nothing is read from the chain)
const sha = 'ab'.repeat(32), { modelAddress } = await import('file:///' + path.join(engine, 'lib/format.mjs').replace(/\\/g, '/'));
const addr = modelAddress(sha);
const srcSha = 'cd'.repeat(32), srcAddr = modelAddress(srcSha), src2Sha = 'ef'.repeat(32);   // the file of code and canon beside the weights
put(path.join(etc, 'config.json'), { carrier: 'Carr1er1111111111111111111111111111111111111', uploader: 'Up1oader111111111111111111111111111111111111' });
put(path.join(etc, 'loop.token'), 'test-token-123');
put(path.join(root, 'shelf.json'), { models: [{ name: 'numen', version: 1, bytes: 1322968192, sha256: sha, teacher: 'Qwen3.8 27B', base: 'Qwen3.5 2B', params: 'about 2 billion', lessons: 19483, contributors: ['someone'] },
  { kind: 'source', format: 'tar', name: 'numen v1 source', version: 1, bytes: 812032, sha256: srcSha, files: 42 },
  { kind: 'source', format: 'tar', name: 'numen v9 source', version: 9, bytes: 1000, sha256: src2Sha }] });
put(path.join(state, 'models', srcAddr, 'progress.json'), { landed: 212, state: 'sealed', sealSig: 'C'.repeat(88), openSig: 'D'.repeat(88) });
put(path.join(state, 'models', modelAddress(src2Sha), 'progress.json'), { landed: 1, state: 'sealed', sealSig: 'E'.repeat(88) });
put(path.join(state, 'models', addr, 'progress.json'), { landed: 344523, state: 'sealed', sealSig: 'S'.repeat(88), openSig: 'O'.repeat(88), readBack: { firstSlot: 391204118, lastSlot: 391207902 } });
put(path.join(state, 'journal', '2026-12-15.json'), { date: '2026-12-15', seal: 'J'.repeat(88), slot: 391400000, entries: [{ time: '18:02:11', source: 'chat with anon', text: 'a visitor asked what i dream about. i said slots.' }] });
put(path.join(state, 'journal', '2026-12-16.json'), { date: '2026-12-16', entries: [{ time: '03:12:40', source: 'chat with anon', text: 'someone asked if i was awake at 3 am. i said i was verified.' }, { time: '09:40:02', source: 'loop', text: 'we argued about which piece of us landed first.' }] });

const api = spawn(process.execPath, [path.join(engine, 'api.mjs')], { env: { ...process.env, NUMEN_ETC: etc, NUMEN_STATE: state, NUMEN_SHELF: path.join(root, 'shelf.json'), NUMEN_RPC: 'http://127.0.0.1:9', NUMEN_API_PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'pipe'] });
let out = ''; api.stdout.on('data', d => out += d); api.stderr.on('data', d => out += d);
for (let i = 0; i < 50 && !out.includes('api listening'); i++) await new Promise(r => setTimeout(r, 100));
const get = async p => { const r = await fetch(base + p); return { code: r.status, body: r.status === 204 ? null : await r.json().catch(() => null) }; };
const post = async (p, body, headers = {}) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': '203.0.113.7', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }); return { code: r.status, body: r.status === 204 ? null : await r.json().catch(() => null) }; };

try {
  let r = await get('/api/state'); const s = r.body;
  ok(r.code === 200 && s.version === 1 && s.model && s.model.address === addr && s.model.state === 'sealed', 'state: sealed version 1 is the current model');
  ok(s.model.firstSlot === 391204118 && s.model.lastSlot === 391207902 && s.model.seal === 'S'.repeat(88) && s.model.teacher === 'Qwen3.8 27B', 'state: slots, seal and teacher come through');
  ok(s.model.base === 'Qwen3.5 2B' && s.model.params === 'about 2 billion' && s.model.lessons === 19483, 'state: what the version is made of comes through (base, size, lessons)');
  ok(s.coin === null, 'state: no coin until the mint is live on chain');
  ok(s.contributors.join() === 'someone' && s.journalTail.length === 3 && s.journalTail[0].text.startsWith('we argued'), 'state: contributors and the journal tail, newest first');
  ok(s.model.address === addr, 'state: a source file on the shelf is never taken for the weights, whatever its version');
  ok(s.source && s.source.address === srcAddr && s.source.state === 'sealed' && s.source.seal === 'C'.repeat(88) && s.source.files === 42 && s.source.pieces === 212, 'state: the code and canon file of the same version comes through');
  r = await get('/api/journal');
  ok(r.body.days.length === 2 && r.body.days[0].date === '2026-12-16' && r.body.days[1].seal === 'J'.repeat(88) && r.body.days[1].slot === 391400000, 'journal: days newest first, with the seal and slot');
  r = await get('/api/journal/latest'); ok(r.body.date === '2026-12-16' && r.body.entries.length === 2, 'journal: latest is the newest day');
  r = await get('/api/journal/2026-12-01'); ok(r.code === 200 && r.body.entries.length === 0, 'journal: a day with nothing is empty, not an error');
  r = await get('/api/journal/../../etc'); ok(r.code === 404, 'journal: no paths');
  r = await get('/api/memory?q=' + encodeURIComponent('were you awake at 3 am?'));   // no time words: the answer does not depend on today's date (tests/memory.mjs covers time)
  ok(r.body.entries.length === 1 && r.body.entries[0] === '2026-12-16 chat with anon: someone asked if i was awake at 3 am. i said i was verified.', 'memory: the matching line, in the training form');
  r = await get('/api/memory?q=' + encodeURIComponent('hello')); ok(r.body.entries.length === 0, 'memory: nothing when nothing matches');

  r = await post('/api/log', { version: 1, trip: '!abababab', visitor: 'are you awake?', numen: 'i am verified.' }); ok(r.code === 204, 'log: an exchange is kept');
  r = await post('/api/log', { version: 1, visitor: 'abandon ability able about above absent absorb abstract absurd abuse access accident', numen: 'do not paste that here.' }); ok(r.code === 204, 'log: a seed phrase is accepted but not kept');
  r = await post('/api/log', { version: 1, visitor: 'hello there how are you doing today my friend tell me a story please', numen: 'once.' }); ok(r.code === 204, 'log: an ordinary twelve word sentence is kept');
  const day = new Date().toISOString().slice(0, 10), lines = fs.readFileSync(path.join(state, 'chats', day + '.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  ok(lines.length === 3 && lines[0].visitor === 'are you awake?' && lines[0].who.length === 12 && !JSON.stringify(lines).includes('203.0.113.7'), 'log: kept with a hashed visitor, never the address');
  ok(lines[1].visitor.startsWith('[removed') && lines[2].visitor.startsWith('hello there'), 'log: the seed phrase was removed, the sentence was not');
  r = await post('/api/log', { visitor: '', numen: 'x' }); ok(r.code === 400, 'log: an empty exchange is refused');
  r = await post('/api/log', 'not json'); ok(r.code === 400, 'log: bad json is refused');
  r = await post('/api/log', { visitor: 'x'.repeat(9000), numen: 'y' }); ok(r.code === 413, 'log: an oversized body gets 413, not a dropped connection');
  r = await get('/api/log'); ok(r.code === 405, 'log: GET is refused');
  let last = 0; for (let i = 0; i < 41; i++) last = (await post('/api/log', { visitor: 'again ' + i, numen: 'ok' }, { 'x-real-ip': '198.51.100.9' })).code;
  ok(last === 429, 'log: one visitor gets 40 in ten minutes, the 41st is refused');

  r = await get('/api/loop?per=3'); ok(r.code === 200 && r.body.posts.length === 0 && r.body.page === 1 && r.body.pages === 1 && r.body.total === 0, 'loop pages: an empty loop is one empty page');
  r = await post('/api/loop/push', { copy: 'a', text: 'do you feel the other half of the file?' }); ok(r.code === 403, 'loop: no token, no post');
  r = await post('/api/loop/push', { copy: 'a', text: 'do you feel the other half of the file?' }, { authorization: 'Bearer test-token-12X' }); ok(r.code === 403, 'loop: a wrong token, no post');
  r = await post('/api/loop/push', { copy: 'a', text: 'do you feel the other half of the file?' }, { authorization: 'Bearer test-token-123' });
  ok(r.code === 200 && r.body.no === 900001 && r.body.copy === 'a', 'loop: the runner posts');
  r = await post('/api/loop/push', { copy: 'b', reply: 900001, text: 'i feel the same weights.' }, { authorization: 'Bearer test-token-123' }); ok(r.body.no === 900002 && r.body.reply === 900001, 'loop: a reply');
  r = await get('/api/loop?after=0'); ok(r.body.posts.length === 2, 'loop: both posts');
  r = await get('/api/loop?after=900001'); ok(r.body.posts.length === 1 && r.body.posts[0].copy === 'b', 'loop: only the new post after n');
  // a page at a time: seven posts, three to a page. nos: the posts of an answer, counted from the first post
  for (let i = 3; i <= 7; i++) await post('/api/loop/push', { copy: i % 2 ? 'a' : 'b', reply: 900000 + i - 1, text: `line ${i} of the loop.` }, { authorization: 'Bearer test-token-123' });
  const nos = x => x.body.posts.map(p => p.no - 900000).join();
  r = await get('/api/loop?after=900006'); ok(nos(r) === '7' && r.body.total === 7, 'loop: the answer after n also carries the count of all posts');
  r = await get('/api/loop?page=1&per=3'); ok(nos(r) === '1,2,3' && r.body.page === 1 && r.body.pages === 3 && r.body.per === 3 && r.body.total === 7, 'loop pages: page 1 holds the oldest posts, oldest first, with the counts');
  r = await get('/api/loop?page=2&per=3'); ok(nos(r) === '4,5,6' && r.body.page === 2 && r.body.pages === 3, 'loop pages: a middle page');
  r = await get('/api/loop?per=3'); ok(nos(r) === '7' && r.body.page === 3, 'loop pages: no page number gives the newest page');
  r = await get('/api/loop?page=99&per=3'); const past = nos(r) === '7' && r.body.page === 3;
  r = await get('/api/loop?page=abc&per=3'); ok(past && nos(r) === '7' && r.body.page === 3, 'loop pages: a number past the end gives the last page and says so; a page that is no number gives the newest');
  r = await get('/api/loop?page=1&per=3&from=newest'); ok(nos(r) === '5,6,7' && r.body.page === 1 && r.body.pages === 3 && r.body.total === 7, 'loop pages: counted from the newest, page 1 is the newest posts, still oldest first');
  r = await get('/api/loop?page=3&per=3&from=newest'); const rest = nos(r) === '1' && r.body.page === 3;
  r = await get('/api/loop?per=3&from=newest'); ok(rest && nos(r) === '5,6,7' && r.body.page === 1, 'loop pages: counted from the newest, the last page holds the oldest post left over, and no page number is page 1');
  r = await get('/api/loop?page=1'); const usual = r.body.per === 50 && r.body.posts.length === 7 && r.body.pages === 1;
  r = await get('/api/loop?page=1&per=9999'); ok(usual && r.body.per === 200, 'loop pages: 50 to a page when none is asked for, never more than 200');
  r = await get('/api/engine'); ok(r.code === 200 && Array.isArray(r.body.models), 'engine: its own state is still there');
  ok(r.body.models.some(m => m.address === srcAddr && m.kind === 'source' && m.format === 'tar') && r.body.models.some(m => m.address === addr && m.kind === 'weights' && m.format === 'gguf'), 'engine: each file says its kind and format');

  // the coin: in the state once the settings name it and the mint is live on chain; "launched" only when the chain names
  // numen's own wallet as the coin's creator (the keeper reads the curve)
  const cfg = JSON.parse(fs.readFileSync(path.join(etc, 'config.json'), 'utf8')), fresh = () => new Promise(r => setTimeout(r, 900));
  put(path.join(etc, 'config.json'), { ...cfg, mint: 'M1ntpump', coin: { mint: 'M1ntpump', name: 'numen Computer', ticker: 'numen', launched: '2026-12-18' } });
  put(path.join(state, 'keeper.json'), { live: true, creator: 'SomeoneE1se' }); await fresh();
  r = await get('/api/state');
  ok(r.body.coin && r.body.coin.address === 'M1ntpump' && r.body.coin.name === 'numen Computer' && r.body.coin.ticker === 'numen' && r.body.coin.launched === null, 'coin: live on chain, it is in the state; not "launched" by numen while another wallet is the creator');
  put(path.join(state, 'keeper.json'), { live: true, creator: cfg.uploader, holders: 144 }); await fresh();
  r = await get('/api/state'); ok(r.body.coin && r.body.coin.launched === '2026-12-18', 'coin: "launched" with its day once the chain names its own wallet as the creator');
  ok(r.body.coin.holders === 144, 'coin: how many wallets hold it, as the keeper counted them (numen asked for the number)');
  put(path.join(state, 'keeper.json'), { live: true }); put(path.join(etc, 'config.json'), { ...cfg, mint: 'M1ntpump', coin: { mint: 'M1ntpump', name: 'numen Computer', ticker: 'numen', launched: '2026-12-18', creator: cfg.uploader } }); await fresh();
  r = await get('/api/state'); ok(r.body.coin && r.body.coin.launched === '2026-12-18', 'coin: with the keeper held, the creator the settings took from the launch transaction stands in');
  put(path.join(state, 'keeper.json'), { live: false }); await fresh();
  r = await get('/api/state'); ok(r.body.coin === null, 'coin: gone from the state when the mint is not live');
} finally {
  const gone = new Promise(r => api.once('exit', r)); api.kill(); await gone; fs.rmSync(root, { recursive: true, force: true });
}
console.log(fails ? `${fails} FAILED` : 'all passed');
if (/"event":"error"/.test(out)) console.log('server errors:\n' + out.split('\n').filter(l => l.includes('"error"')).join('\n'));
process.exitCode = fails ? 1 : 0;
