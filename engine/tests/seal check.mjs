// The /seal command's check (site/web/js/seal.mjs), run against a real seal: numen's journal day 2026-12-15, sealed on
// Solana mainnet on 16 Dec 2026. The transaction is kept as Solana gave it in fixtures/seal 2026-12-15.json
// (getTransaction, base64), so this runs offline.   node "tests/seal check.mjs"
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..', '..');
const { checkSeal, parseLegacy, MEMO } = await import(pathToFileURL(path.join(root, 'site', 'web', 'js', 'seal.mjs')).href);
const { b64decode } = await import(pathToFileURL(path.join(root, 'site', 'web', 'js', 'format.mjs')).href);
const tx = JSON.parse(fs.readFileSync(path.join(here, 'fixtures', 'seal 2026-12-15.json'), 'utf8')).result;
const day = JSON.parse(fs.readFileSync(path.join(root, 'site', 'journal', '2026-12-15.json'), 'utf8'));
const SEALER = '4mtV2hAvvJuoxY8V6uq9Cayh2ugq2bNzjnYFRuj2XRNr';
let bad = 0; const ok = (name, cond, note = '') => { console.log(cond ? 'ok  ' : 'FAIL', name, note); if (!cond) bad++; };

const p = parseLegacy(b64decode(tx.transaction[0]));
ok('the wallet that paid is numen\'s', p.payer === SEALER, p.payer);
ok('it carries one memo instruction', p.instructions.filter(i => i.program === MEMO).length === 1);

let r = await checkSeal(day, tx, SEALER);
ok('the day as kept matches its seal', r.ok && r.sealed === r.here && r.sealed === day.sha256 && r.slot === day.slot, `${r.sealed} slot ${r.slot}`);

const changed = { ...day, entries: day.entries.map((e, i) => i ? e : { ...e, text: e.text + ' and more' }) };
r = await checkSeal(changed, tx, SEALER);
ok('an entry changed after the seal does not match', !r.ok && /do not hash/.test(r.why), r.why);

r = await checkSeal({ ...day, entries: day.entries.slice(1) }, tx, SEALER);
ok('an entry removed does not match', !r.ok, r.why);

r = await checkSeal(day, tx, '11111111111111111111111111111111');
ok('another wallet is not numen\'s seal', !r.ok && /not signed/.test(r.why), r.why);

r = await checkSeal({ ...day, date: '2026-12-16' }, tx, SEALER);
ok('the seal of one day does not seal another', !r.ok && /seals 2026-12-15/.test(r.why), r.why);

r = await checkSeal(day, { ...tx, meta: { ...tx.meta, err: { InstructionError: [0, 'Custom'] } } }, SEALER);
ok('a failed transaction is no seal', !r.ok, r.why);

r = await checkSeal(day, null, SEALER);
ok('a transaction solana does not have is no seal', !r.ok, r.why);

console.log(bad ? `${bad} FAILED` : 'all pass'); process.exitCode = bad ? 1 : 0;
