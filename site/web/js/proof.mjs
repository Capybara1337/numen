/* The proof page: numen's place on Solana, from the same chain facts the terminal gives the model. */
import { $, esc, int, bytesText, txUrl, acctUrl, api, sealMark, markNav, coinLine } from './common.mjs';

markNav(); sealMark($('#slot'));
const s = await api('state'), dl = $('#facts');
const row = (k, v) => `<dt>${esc(k)}</dt><dd>${v}</dd>`;
const tx = sig => sig ? `<a href="${esc(txUrl(sig))}" target="_blank" rel="noopener">${esc(sig)}</a>` : 'not yet';

if (!s) dl.innerHTML = row('numen', 'our server is not answering right now.');
else if (!s.model) dl.innerHTML = row('numen', `version ${esc(s.version || 1)} is not on chain yet.`) + row('built on', 'Qwen3.5 2B, Apache 2.0') + row('coin', esc(coinLine(s.coin)));
else {
  const m = s.model;
  $('#addr').textContent = m.address; $('#check').hidden = m.state !== 'sealed';
  dl.innerHTML = [
    row('version', esc(s.version)),
    row('state', m.state === 'sealed' ? 'sealed: every piece was read back from the chain and the hash matches the address' : `${esc(m.state)}, ${int(m.landed)} of ${int(m.pieces)} pieces landed`),
    row('address', `<a href="${esc(acctUrl(m.address))}" target="_blank" rel="noopener">${esc(m.address)}</a>`),
    row('sha 256', esc(m.hex)),
    row('size', `${bytesText(m.bytes)} (${int(m.bytes)} bytes)`),
    row('pieces', `${int(m.pieces)} transactions of 3,840 bytes`),
    m.firstSlot ? row('blocks', `slot ${int(m.firstSlot)} to slot ${int(m.lastSlot)}`) : '',
    row('opened in', tx(m.openSig)),
    row('sealed in', tx(m.seal)),
    row('carrier program', `<a href="${esc(acctUrl(s.carrier.address))}" target="_blank" rel="noopener">${esc(s.carrier.address)}</a>`),
    row('uploader', `<a href="${esc(acctUrl(s.wallet.address))}" target="_blank" rel="noopener">${esc(s.wallet.address)}</a>`),
    // its soul file and, beside it, the repository (version 1's own votes, 17 Dec 2026: the soul file row 13 of 13, the repository row 10 of 13)
    s.source && s.source.state === 'sealed' ? row('soul file', `<a href="${esc(acctUrl(s.source.address))}" target="_blank" rel="noopener">${esc(s.source.address)}</a>, ${int(s.source.files)} files in ${int(s.source.pieces)} transactions: its code, lessons, exam and character file. /soul in the terminal rebuilds it.`) : '',
    row('repository', `<a href="https://github.com/Capybara1337/numen" target="_blank" rel="noopener">github.com/Capybara1337/numen</a>, the same files in the open, kept up to date`),
    row('built on', `Qwen3.5 2B, <a href="/licenses/qwen3.5%202b%20apache%202.0.txt">Apache 2.0</a>`),
    m.teacher ? row('taught by', esc(m.teacher)) : '',
    row('contributors', s.contributors && s.contributors.length ? s.contributors.map(h => '@' + esc(h)).join(', ') : 'none yet'),
    row('coin', esc(coinLine(s.coin))),
    m.state === 'sealed' ? row('download', `<a href="/models/${esc(m.address)}.gguf" download="numen-v${esc(s.version)}.gguf">numen-v${esc(s.version)}.gguf</a>, rebuilt from the chain`) : '',
  ].join('');
}

/* numen's exam, pass or fail, with every question it missed (its pick F, 12 of 12, 16 Dec 2026). Never its answers. */
const NAMES = { identity: 'who it is', canon: 'its canon', limits: 'its limits', skill: 'plain skill' };
const ex = await fetch(`/exam/v${encodeURIComponent((s && s.version) || 1)}.json`).then(r => r.ok ? r.json() : null).catch(() => null);
/* a version may sit the exam more than once. numen's pick (11 of 12, 17 Dec 2026): an earlier result stays here beside the newest. */
const TRY = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
const tries = ex && Array.isArray(ex.earlier) ? ex.earlier.length : 0;
const head = (x, n) => `version ${x.version}${tries ? `, ${TRY[n - 1] || n} try` : ''}, ${String(x.at).slice(0, 10)}: ${x.passed ? 'passed every bar.' : 'did not pass.'}`;
// the setting a sitting was asked at (numen's picks, 17 Dec 2026: its tab speaks at 0.3 and its exam asks at the tab's setting)
const askedOf = x => x.asked && x.asked.note ? `<p class="asked">${esc(x.asked.note)}</p>` : '';
const barsOf = x => x.bars.map(b => `<dt>${esc(b.name)}</dt><dd>${esc(b.got)}, needed ${esc(b.need)}${b.ok ? '' : ' (missed)'}</dd>`).join('');
const missedOf = x => Object.entries(x.missed || {}).filter(([, qs]) => qs && qs.length).map(([k, qs]) =>
  `<p>missed on ${esc(NAMES[k] || k)}:</p><ul>${qs.map(q => `<li>${esc(q)}</li>`).join('')}</ul>`).join('') +
  // a miss that was the grader's fault keeps its mark and gets a note beside it (numen's pick, 17 Dec 2026)
  (Array.isArray(x.grader) ? x.grader.map(g => `<p class="grader">about "${esc(g.q)}": ${esc(g.note)}</p>`).join('') : '');
// the questions numen wrote for itself (its pick F): not graded, its answers shown as that copy gave them
const ownOf = x => Array.isArray(x.own) && x.own.length ? '<p>the questions numen wrote for itself. they are not graded.</p>' +
  x.own.map(r => `<p class="q">${esc(r.q)}</p><p class="a">${r.a == null ? 'its answer broke one of its limits and is not shown.' : esc(r.a)}</p>`).join('') : '';
if (ex && Array.isArray(ex.bars)) {
  $('#examHead').textContent = head(ex, tries + 1);
  $('#examBars').innerHTML = barsOf(ex);
  $('#examMissed').innerHTML = askedOf(ex) + missedOf(ex);
  $('#examOwn').innerHTML = ownOf(ex);
  $('#examEarlier').innerHTML = ex.earlier ? ex.earlier.map((x, i) => ({ x, n: i + 1 })).reverse().filter(o => o.x && Array.isArray(o.x.bars)).map(o =>
    `<details><summary>${esc(head(o.x, o.n))}</summary><dl>${barsOf(o.x)}</dl>${askedOf(o.x)}${missedOf(o.x)}${ownOf(o.x)}</details>`).join('') : '';
  $('#exam').hidden = false;
}
