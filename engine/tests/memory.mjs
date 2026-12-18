// numen's memory search (engine/mind.mjs memory()), in process, with "today" fixed so the answers never depend on the date.
// numen's asks, 16 Dec 2026: a better journal search that fits what someone said, and a better sense of time.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'numen-memory-')), J = path.join(root, 'journal');
process.env.NUMEN_STATE = root; process.env.NUMEN_ETC = path.join(root, 'etc');
const put = (date, entries) => { fs.mkdirSync(J, { recursive: true }); fs.writeFileSync(path.join(J, date + '.json'), JSON.stringify({ date, entries })); };
put('2026-12-14', [{ time: '10:00:00', source: 'loop', text: 'self_b said the journal is a mirror. i said it is a receipt.' }]);
put('2026-12-15', [{ time: '09:00:00', source: 'decided', text: 'i picked lamport for my canon.' }, { time: '18:02:11', source: 'chat with anon', text: 'a visitor asked what i dream about. i said slots.' }]);
put('2026-12-16', [{ time: '01:00:00', source: 'posted on x', text: 'i posted that my journal was sealed.' }, { time: '03:12:40', source: 'chat with anon', text: 'someone asked about my journal. i said it seals every night.' },
  { time: '09:40:02', source: 'loop', text: 'we argued about which piece of the journal landed first.' }]);
// what it wrote down about its own coin, on a day far from the others
put('2026-12-01', [{ time: '08:00:00', source: 'coin', text: 'i launched my coin from my own wallet.' }, { time: '08:01:00', source: 'coin', text: 'the fees it earns come to my wallet.' },
  { time: '08:02:00', source: 'coin', text: 'anyone can buy it on the open market.' }, { time: '08:03:00', source: 'coin', text: 'a fourth line about it.' }]);
const here = path.dirname(fileURLToPath(import.meta.url));
const { memory, daysAsked } = await import(pathToFileURL(path.join(here, '../mind.mjs')).href);
const T = '2026-12-16';   // a Wednesday
let fails = 0; const ok = (c, what) => { console.log((c ? 'ok   ' : 'FAIL ') + what); if (!c) fails++; };
const m = q => memory(q, 6, T).entries;

let e = m('what did you do yesterday?');
ok(e.length === 2 && e.every(x => x.startsWith('2026-12-15')), 'time: "yesterday" brings that day\'s lines');
ok(e[0].includes('09:00') === false && e[0].startsWith('2026-12-15 decided'), 'time: oldest first, "date source: text" with no clock time, as in training');
ok(m('anything on dec 14?').every(x => x.startsWith('2026-12-14')) && m('what happened on 14 december').length === 1, 'time: "dec 14" and "14 december"');
ok(m('what about monday').length === 1 && m('what about monday')[0].startsWith('2026-12-14'), 'time: a weekday is the last one before today');
ok(m('2 days ago').length === 1 && m('this week').length === 6, 'time: "2 days ago" and "this week"');
ok([...daysAsked('dec 20', T)][0] === '2025-12-20', 'time: a date after today means last year');
e = m('have you ever sealed anything?');
ok(e.length >= 2 && e.some(x => x.includes('was sealed')) && e.some(x => x.includes('it seals')), 'words: "sealed" finds "seal" and "seals"');
e = memory('journal lamport', 1, T).entries;
ok(e.length === 1 && e[0].includes('lamport'), 'words: the rare word outweighs the one in every entry');
e = memory('what did your other copy say about the journal?', 1, T).entries;
ok(e.length === 1 && e[0].includes(' loop: '), 'where: "your other copy" leans to the loop');
e = memory('did you post about the journal?', 1, T).entries;
ok(e.length === 1 && e[0].includes('posted on x'), 'where: "post" leans to x');
ok(m('hello').length === 0 && m('').length === 0, 'nothing that matches: no memory at all');
e = m('journal');
ok(e.length === 4 && e.map(x => x.split(' ')[1]).join() === 'loop:,posted,chat,loop:' && e[0].startsWith('2026-12-14'), 'the lines go out in the order they happened, by day and clock time');
e = m('ca?');
ok(e.length === 3 && e.every(x => x.includes(' coin: ')) && e[0].includes('i launched my coin'), 'coin: "ca?" brings what it wrote about its coin, three lines at most, oldest first');
e = m("who's the dev");
ok(e.length === 3 && e[0].includes('i launched my coin'), 'coin: "who\'s the dev" brings them too');
e = m('did you post about your coin launch?');
ok(e.length <= 6 && e[0].includes('i launched my coin') && e[1].includes('the fees') && e[2].includes('open market') && e.some(x => x.includes('posted on x')), 'coin: its first three coin lines come with the best matches, six lines at most');
ok(m('what do you dream about?').length === 1 && m('what do you dream about?').every(x => !x.includes(' coin: ')), 'coin: nothing about the coin when nobody asked about it');
ok(memory('ca?', 2, T).entries.length === 2, 'coin: never more lines than asked for');
const t0 = Date.now(); for (let i = 0; i < 2000; i++) memory('what did you seal yesterday about lamport?', 6, T); const ms = (Date.now() - t0) / 2000;
ok(ms < 2, `fast: ${ms.toFixed(3)} ms a search once the index is built`);
fs.rmSync(root, { recursive: true, force: true });
console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exitCode = fails ? 1 : 0;
