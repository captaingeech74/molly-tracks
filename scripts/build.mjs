// Static site generator: reads data/ and writes dist/. No dependencies.
import { cp, rm, mkdir } from 'node:fs/promises';
import { DIST, ROOT, join, loadConfig, writeText, todayIn, esc, fmtDate, truncate, plural, STATES, SECTIONS, safeUrl } from './lib/util.mjs';
import { loadStore, sectionsOf, countsLine } from './lib/store.mjs';
import { layout, eventItem, billRow, hearingRow, topicFilter, countTopics, topicTags, progress, billLinks, stateName, link } from './lib/html.mjs';

const config = await loadConfig();
const today = todayIn(config.site.timezone);
const store = await loadStore(config, today);
const { days, confirmed, visible, upcoming } = store;

await rm(DIST, { recursive: true, force: true });
await mkdir(DIST, { recursive: true });
await cp(join(ROOT, 'site'), join(DIST, 'assets'), { recursive: true });

const page = (path, opts) => writeText(join(DIST, path === '/' ? 'index.html' : `${path.slice(1)}.html`), layout(store, { path, ...opts }));
const empty = (text) => `<p class="empty">${text}</p>`;

// ---------- digest pages ----------

function digestBody(day, i, { home = false } = {}) {
  const prev = days[i - 1];
  const next = days[i + 1];
  const sections = sectionsOf(day.main);
  const states = new Set(day.main.map((e) => e.state)).size;
  const counts = countsLine(day.main);
  const top = day.main[0];
  const lede = day.lede
    || (day.baseline && !day.main.length ? `Tracking began today with ${plural(confirmed.length, 'bill')} on file. Changes will appear here from tomorrow.` : '')
    || (top && ['enacted', 'advanced'].includes(top.kind) ? `${stateName(top.state)} ${top.number}: ${top.headline}` : '');

  return `<article class="digest">
  <header class="day">
    <p class="kicker">${home ? 'Latest digest' : 'Daily digest'}</p>
    <h1>${esc(fmtDate(day.date, 'long').replace(/, \d{4}$/, ''))}<span class="yr">${esc(day.date.slice(0, 4))}</span></h1>
    <nav class="daynav" aria-label="Other days">
      ${prev ? `<a rel="prev" href="/d/${prev.date}" title="Previous day (←)"><span aria-hidden="true">←</span> ${esc(fmtDate(prev.date, 'short'))}</a>` : '<span></span>'}
      ${next ? `<a rel="next" href="/d/${next.date}" title="Next day (→)">${esc(fmtDate(next.date, 'short'))} <span aria-hidden="true">→</span></a>` : '<span></span>'}
    </nav>
    ${lede ? `<p class="lede">${esc(lede)}</p>` : ''}
    ${counts.length ? `<p class="counts">${sections.map((s) => `<a href="#s-${s.key}"><b>${s.items.length}</b> ${esc(s.one)}</a>`).join('')}<span>${plural(states, 'state')}</span></p>` : ''}
  </header>
  ${topicFilter(store, countTopics(day.main))}
  ${sections.length
    ? sections.map((s) => `<section class="sec" id="s-${s.key}"><h2>${esc(s.label)} <span>${s.items.length}</span></h2>${s.items.map((e) => eventItem(store, e)).join('\n')}</section>`).join('\n')
    : empty(day.baseline ? 'Nothing to report yet.' : 'No tracked bills changed today. Every source was checked.')}
  ${day.related.length ? `<details class="related"><summary>Possibly related <span>${day.related.length}</span></summary><p class="note">These bills mention a tracked topic somewhere in their text but not in their title or summary, so they may be only loosely connected.</p>${day.related.map((e) => eventItem(store, e)).join('\n')}</details>` : ''}
  ${home && upcoming.length ? `<section class="sec"><h2>Coming up <span>${upcoming.length}</span></h2>${upcoming.slice(0, 6).map((h) => hearingRow(store, h)).join('\n')}${upcoming.length > 6 ? `<p class="more"><a href="/upcoming">All ${upcoming.length} upcoming hearings →</a></p>` : ''}</section>` : ''}
  <p class="keys" aria-hidden="true"><kbd>j</kbd><kbd>k</kbd> move <kbd>o</kbd> open <kbd>e</kbd> expand all <kbd>←</kbd><kbd>→</kbd> change day <kbd>/</kbd> search</p>
</article>`;
}

for (const [i, day] of days.entries()) {
  await page(`/d/${day.date}`, {
    title: `${fmtDate(day.date, 'medium')} digest`,
    description: countsLine(day.main).join(', ') || 'No tracked changes.',
    active: 'archive',
    body: digestBody(day, i),
  });
}

const latest = days.at(-1);
await page('/', {
  title: '',
  active: 'today',
  body: latest
    ? digestBody(latest, days.length - 1, { home: true })
    : `<article class="digest"><header class="day"><p class="kicker">${esc(config.site.name)}</p><h1>Warming up</h1><p class="lede">${esc(config.site.tagline)}. The first digest appears after the first data run.</p></header></article>`,
});

// ---------- archive ----------

const byMonth = new Map();
for (const day of [...days].reverse()) {
  const key = day.date.slice(0, 7);
  byMonth.set(key, [...(byMonth.get(key) || []), day]);
}
await page('/archive', {
  title: 'Archive',
  active: 'archive',
  body: `<article class="list"><header class="day"><p class="kicker">Archive</p><h1>Every digest</h1></header>
  ${days.length ? [...byMonth].map(([key, list]) => `<section class="sec"><h2>${esc(new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${key}-15T12:00:00Z`)))}</h2>
    ${list.map((d) => `<a class="drow" href="/d/${d.date}"><span class="when">${esc(fmtDate(d.date, 'weekday'))}</span><span class="what">${esc(countsLine(d.main).join(' · ') || 'No changes')}</span><span class="n">${d.main.length || ''}</span></a>`).join('\n')}</section>`).join('\n') : empty('No digests yet.')}
  </article>`,
});

// ---------- bills ----------

const sortBills = (list) => [...list].sort((a, b) => (b.lastAction?.date || '').localeCompare(a.lastAction?.date || '') || a.state.localeCompare(b.state));
const stateOptions = [...new Set(confirmed.map((b) => b.state))].sort();

function billList(list, { states = true } = {}) {
  if (!list.length) return empty('No bills here yet.');
  return `<div class="controls">
    ${topicFilter(store, countTopics(list))}
    <div class="selects">
      ${states ? `<label>State <select data-select="state"><option value="">All</option>${stateOptions.filter((s) => list.some((b) => b.state === s)).map((s) => `<option value="${s}">${esc(stateName(s))}</option>`).join('')}</select></label>` : ''}
      <label>Status <select data-select="status"><option value="">All</option><option value="open">Still moving</option><option value="4">Enacted</option><option value="5">Vetoed</option><option value="6">Failed</option></select></label>
    </div>
  </div>
  <div class="rows" data-rows>${sortBills(list).map((b) => billRow(store, b)).join('\n')}</div>
  <p class="empty" data-none hidden>Nothing matches those filters.</p>`;
}

await page('/bills', {
  title: 'All bills',
  active: 'bills',
  body: `<article class="list"><header class="day"><p class="kicker">Bills</p><h1>Everything tracked</h1><p class="lede">${plural(confirmed.length, 'bill')} across ${plural(stateOptions.length, 'state')}, most recently active first.</p></header>${billList(confirmed)}</article>`,
});

for (const b of visible) {
  const hearings = b.calendar.filter((c) => c.date >= today).sort((x, y) => x.date.localeCompare(y.date));
  const sponsors = b.sponsors.map((s) => `${s.name}${s.party ? ` (${s.party})` : ''}`).join(', ') + (b.sponsorCount > b.sponsors.length ? ` and ${b.sponsorCount - b.sponsors.length} more` : '');
  const blurb = b.summary || (b.description && b.description.toLowerCase() !== b.title.toLowerCase() ? b.description : '');
  await page(b.path, {
    title: `${b.state} ${b.number}`,
    description: truncate(b.title, 150),
    active: 'bills',
    body: `<article class="bill">
  <header class="day">
    <p class="kicker"><a href="/state/${b.state.toLowerCase()}">${esc(stateName(b.state))}</a> · ${esc(b.number)}${b.session.name ? ` · ${esc(b.session.name)}` : ''}</p>
    <h1 class="small">${esc(b.title)}</h1>
    <div class="row">${progress(b)}<span class="tags">${topicTags(store, b.topics)}</span></div>
    ${b.confirmed ? '' : '<p class="note">Possibly related: this bill mentions a tracked topic in its text but not in its title or summary.</p>'}
  </header>
  ${blurb ? `<p class="sum">${esc(blurb)}</p>` : ''}
  ${b.why ? `<p class="why"><b>Why it matters</b> ${esc(b.why)}</p>` : ''}
  <p class="links">${billLinks(b, { history: false })}</p>
  <dl class="facts">
    ${b.lastAction ? `<dt>Last action</dt><dd>${esc(b.lastAction.action)} <time>${esc(fmtDate(b.lastAction.date, 'medium'))}</time></dd>` : ''}
    ${b.committee ? `<dt>Committee</dt><dd>${esc(b.committee)}</dd>` : ''}
    ${sponsors ? `<dt>Sponsors</dt><dd>${esc(sponsors)}</dd>` : ''}
    ${hearings.length ? `<dt>Next hearing</dt><dd>${hearings.map((h) => esc([fmtDate(h.date, 'weekday'), h.time, h.description || h.type, h.location].filter(Boolean).join(' · '))).join('<br>')}</dd>` : ''}
  </dl>
  <section class="sec"><h2>Timeline <span>${b.history.length}</span></h2>
    <ol class="timeline">${[...b.history].reverse().map((h) => `<li class="${h.major ? 'major' : ''}"><time datetime="${esc(h.date)}">${esc(fmtDate(h.date, 'medium'))}</time><span>${esc(h.action)}${h.chamber ? ` <i>${esc(h.chamber)}</i>` : ''}</span></li>`).join('')}</ol>
  </section>
  ${b.texts.length ? `<section class="sec"><h2>Text versions <span>${b.texts.length}</span></h2><ul class="plain">${[...b.texts].reverse().map((t) => `<li>${link(t.stateUrl || t.url, t.type || 'Version') || esc(t.type)} <time>${esc(fmtDate(t.date, 'medium'))}</time></li>`).join('')}</ul></section>` : ''}
  ${b.votes.length ? `<section class="sec"><h2>Votes <span>${b.votes.length}</span></h2><ul class="plain">${[...b.votes].reverse().map((v) => `<li>${safeUrl(v.url) ? link(v.url, v.desc || 'Roll call') : esc(v.desc)} <b class="${v.passed ? 'yes' : 'no'}">${v.yea}–${v.nay}</b> <time>${esc(fmtDate(v.date, 'medium'))}</time></li>`).join('')}</ul></section>` : ''}
</article>`,
  });
}

// ---------- states ----------

const enactedIn = (list) => list.filter((b) => b.status === 4);
const movingIn = (list) => list.filter((b) => b.info.open);
const cell = (list) => {
  const e = enactedIn(list).length;
  const m = movingIn(list).length;
  if (!list.length) return '<td></td>';
  return `<td>${e ? `<span class="pip on" title="${plural(e, 'enacted bill')}">${e}</span>` : ''}${m ? `<span class="pip" title="${plural(m, 'bill')} still moving">${m}</span>` : ''}</td>`;
};

await page('/states', {
  title: 'States',
  active: 'states',
  body: `<article class="list"><header class="day"><p class="kicker">States</p><h1>Where things stand</h1>
  <p class="lede">Bills in the tracker by state and topic. This counts only bills picked up since tracking began, so laws passed in earlier years are not shown.</p>
  <p class="legend"><span class="pip on">2</span> enacted <span class="pip">5</span> still moving</p></header>
  <div class="scroll"><table class="matrix"><thead><tr><th>State</th>${config.topics.map((t) => `<th><a href="/topic/${t.slug}"><i class="dot t-${t.slug}"></i>${esc(t.name)}</a></th>`).join('')}</tr></thead><tbody>
  ${Object.keys(STATES).map((code) => {
    const list = confirmed.filter((b) => b.state === code);
    return `<tr class="${list.length ? '' : 'none'}"><th><a href="/state/${code.toLowerCase()}">${esc(STATES[code])}</a></th>${config.topics.map((t) => cell(list.filter((b) => b.topics.includes(t.slug)))).join('')}</tr>`;
  }).join('\n')}
  </tbody></table></div></article>`,
});

for (const code of Object.keys(STATES)) {
  const list = confirmed.filter((b) => b.state === code);
  const recent = days.flatMap((d) => d.main.filter((e) => e.state === code).map((e) => ({ ...e, day: d.date }))).reverse().slice(0, 12);
  await page(`/state/${code.toLowerCase()}`, {
    title: STATES[code],
    active: 'states',
    body: `<article class="list"><header class="day"><p class="kicker"><a href="/states">States</a></p><h1>${esc(STATES[code])}</h1>
    <p class="lede">${list.length ? `${plural(list.length, 'bill')} tracked: ${enactedIn(list).length} enacted, ${movingIn(list).length} still moving.` : 'No tracked bills yet.'}</p></header>
    ${recent.length ? `<section class="sec"><h2>Recent activity</h2>${recent.map((e) => `<a class="drow" href="/d/${e.day}#b${e.billId}"><span class="when">${esc(fmtDate(e.day, 'short'))}</span><span class="what"><b>${esc(e.number)}</b> ${esc(e.headline)}</span></a>`).join('\n')}</section>` : ''}
    ${list.length ? `<section class="sec"><h2>Bills <span>${list.length}</span></h2>${billList(list, { states: false })}</section>` : ''}
    </article>`,
  });
}

// ---------- topics ----------

for (const t of config.topics) {
  const list = confirmed.filter((b) => b.topics.includes(t.slug));
  await page(`/topic/${t.slug}`, {
    title: t.name,
    active: 'bills',
    body: `<article class="list"><header class="day"><p class="kicker"><i class="dot t-${t.slug}"></i> Topic</p><h1>${esc(t.long)}</h1>
    <p class="lede">${esc(t.blurb)} ${plural(list.length, 'bill')} in ${plural(new Set(list.map((b) => b.state)).size, 'state')}: ${enactedIn(list).length} enacted, ${movingIn(list).length} still moving.</p></header>
    ${billList(list)}</article>`,
  });
}

// ---------- upcoming ----------

const byDate = new Map();
for (const h of upcoming) byDate.set(h.date, [...(byDate.get(h.date) || []), h]);
await page('/upcoming', {
  title: 'Upcoming hearings',
  active: 'upcoming',
  body: `<article class="list"><header class="day"><p class="kicker">Upcoming</p><h1>On the calendar</h1><p class="lede">Hearings scheduled in the next ${config.limits.upcomingWindowDays} days for tracked bills.</p></header>
  ${upcoming.length ? [...byDate].map(([date, list]) => `<section class="sec"><h2>${esc(fmtDate(date, 'long').replace(/, \d{4}$/, ''))} <span>${list.length}</span></h2>${list.map((h) => hearingRow(store, h)).join('\n')}</section>`).join('\n') : empty('No hearings on the calendar right now.')}
  </article>`,
});

// ---------- about ----------

await page('/about', {
  title: 'How this works',
  body: `<article class="prose"><header class="day"><p class="kicker">About</p><h1>How this works</h1></header>
  <p>${esc(config.site.name)} follows state legislation in four areas of data privacy:</p>
  <ul>${config.topics.map((t) => `<li><a href="/topic/${t.slug}"><b>${esc(t.long)}</b></a>. ${esc(t.blurb)}</li>`).join('')}</ul>
  <h2>Where the data comes from</h2>
  <p>Every morning the tracker searches the full text of bills in all 50 states through <a href="https://legiscan.com" target="_blank" rel="noopener noreferrer">LegiScan</a>, fetches any bill that is new or has changed, and compares it with the copy saved the day before. Whatever is different becomes that day's digest: new actions, status changes, new text versions and newly scheduled hearings. LegiScan usually reflects official legislature sites within a day, so a digest mostly reports the previous day's activity.</p>
  <h2>How bills are sorted</h2>
  <p>Status (introduced, passed a chamber, enacted, vetoed) comes directly from LegiScan's records. The digest groups items by significance so signings and vetoes come first and routine referrals come last. A bill whose title or official summary names a tracked topic is listed normally. A bill that only mentions the topic somewhere in its text appears under “Possibly related”.</p>
  <h2>What to keep in mind</h2>
  <ul>
    <li>Summaries and “why it matters” notes are written by an AI model and can be wrong. The source links on every item go to the official record.</li>
    <li>Only bills are tracked. Agency rulemaking, enforcement actions and court cases are not covered.</li>
    <li>Only bills found since tracking began are included, so laws from earlier sessions may be missing.</li>
    <li>Nothing here is legal advice.</li>
  </ul>
  <p>Legislative data is from LegiScan and is licensed under <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">Creative Commons Attribution 4.0</a>.</p>
  </article>`,
});

// ---------- search index + 404 ----------

const searchIndex = [
  ...sortBills(visible).map((b) => ({ k: 'bill', t: `${b.state} ${b.number}`, d: truncate(b.title, 110), u: b.path, x: `${stateName(b.state)} ${b.info.label}` })),
  ...Object.entries(STATES).map(([code, name]) => ({ k: 'state', t: name, d: 'State', u: `/state/${code.toLowerCase()}`, x: code })),
  ...config.topics.map((t) => ({ k: 'topic', t: t.name, d: t.long, u: `/topic/${t.slug}`, x: '' })),
  ...[...days].reverse().slice(0, 120).map((d) => ({ k: 'day', t: fmtDate(d.date, 'medium'), d: 'Digest', u: `/d/${d.date}`, x: d.date })),
];
await writeText(join(DIST, 'search.json'), JSON.stringify(searchIndex));

await writeText(join(DIST, '404.html'), layout(store, {
  title: 'Not found', path: '/404',
  body: `<article class="digest"><header class="day"><p class="kicker">404</p><h1>Nothing here</h1><p class="lede">That page does not exist. <a href="/">Go to today's digest</a>.</p></header></article>`,
}));

console.log(`Built ${days.length} digests, ${visible.length} bill pages (${confirmed.length} confirmed), ${upcoming.length} upcoming hearings -> ${DIST}`);
