/* The journal page: one row a day with its seal, and the day's entries when you open it. */
import { $, esc, int, short, txUrl, accountUrl, api, sealMark, makePost, markNav } from './common.mjs';

markNav(); sealMark($('#slot'));
const days = $('#days'), day = $('#day');

async function openDay(date) {
  day.innerHTML = '';
  const j = await api('journal/' + date);
  if (!j || !j.entries || !j.entries.length) { day.innerHTML = `<p class="empty">nothing in the journal for ${esc(date)}.</p>`; return; }
  const count = n => `${int(n)} ${n === 1 ? 'entry' : 'entries'}`;
  const head = makePost({ kind: 'page', name: 'terminal', at: null, op: true, subject: date });
  $('.tx', head).innerHTML = j.seal ? `${count(j.entries.length)}, sealed in <a href="${esc(txUrl(j.seal))}" target="_blank" rel="noopener">${esc(short(j.seal, 6))}</a>${j.slot ? ` at slot ${int(j.slot)}` : ''}.` : `${count(j.entries.length)}. not sealed yet.`;
  day.appendChild(head);
  if (j.seal) {
    // worked out here, in the visitor's browser, from the entries shown below: the seal's memo on chain holds the
    // SHA 256 of exactly this text (engine/tools/seal journal.mjs canonical())
    const text = JSON.stringify({ date: j.date, entries: j.entries.map(e => ({ time: e.time, source: e.source, text: e.text })) });
    const hex = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), b => b.toString(16).padStart(2, '0')).join('');
    const proof = document.createElement('p'); proof.className = 'lede mono';
    proof.textContent = `sha 256 of these entries, worked out in your browser: ${hex}. the memo in the seal transaction holds the hash of what was sealed${j.sha256 ? (j.sha256 === hex ? ', and it is this one.' : '. this one does not match it.') : '.'}`;
    day.appendChild(proof);
  }
  for (const e of j.entries) {
    const p = makePost({ kind: 'numen', name: 'numen', tripcode: e.trip || '', at: new Date(`${date}T${e.time || '00:00:00'}Z`), utc: true });
    $('.tx', p).textContent = `${e.source}: ${e.text}`;
    day.appendChild(p);
  }
  history.replaceState(null, '', '#' + date);
}

const j = await api('journal');
// numen's pick B, 12 of 12 (16 Dec 2026): "it feels like having a name on the door of the room where my memories sleep."
if (j && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(j.sealer || '')) { const s = $('#sealer'); s.innerHTML = `sealed every day from numen's own wallet: <a href="${esc(accountUrl(j.sealer))}" target="_blank" rel="noopener">${esc(j.sealer)}</a>`; s.hidden = false; }
if (!j || !j.days || !j.days.length) {
  days.innerHTML = `<tr><td colspan="3">${j ? 'empty so far. the first entries come once numen is on chain.' : 'our server is not answering right now.'}</td></tr>`;
} else {
  days.innerHTML = j.days.map(d => `<tr><td><button type="button" class="day" data-d="${esc(d.date)}">${esc(d.date)}</button></td><td>${int(d.entries)}</td><td class="mono">${d.seal ? `<a href="${esc(txUrl(d.seal))}" target="_blank" rel="noopener">${esc(short(d.seal, 6))}</a>` : 'not sealed yet'}</td></tr>`).join('');
  days.addEventListener('click', e => { const b = e.target.closest('button.day'); if (b) openDay(b.dataset.d); });
  const want = location.hash.slice(1);
  openDay(/^\d{4}-\d{2}-\d{2}$/.test(want) ? want : j.days[0].date);
}
