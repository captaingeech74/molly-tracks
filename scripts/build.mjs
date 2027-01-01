// Static site generator: reads data/ and writes dist/. No dependencies.
import { cp, rm, mkdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { DATA, DIST, ROOT, join, loadConfig, readJson, writeText, todayIn, esc, fmtDate, fmtRange, truncate, plural, STATES, safeUrl, addDays } from './lib/util.mjs';
import { buildEmail } from './lib/mail.mjs';
import { loadStore, sectionsOf, countsLine, windowOf } from './lib/store.mjs';
import { layout, eventItem, billRow, hearingRow, newsRow, hearingLine, topicFilter, watchRows, timeSelect, timeExtras, countTopics, topicTags, stepper, billLinks, stateName, link, tileMap, dayStrip } from './lib/html.mjs';

const config = await loadConfig();
const today = todayIn(config.site.timezone);
const store = await loadStore(config, today);
// Stylesheet and script links carry a hash of their contents, so a browser never pairs a new page with old styles.
store.assetVersion = createHash('sha1').update(await readFile(join(ROOT, 'site', 'styles.css'))).update(await readFile(join(ROOT, 'site', 'app.js'))).digest('hex').slice(0, 10);
// Each build gets an id. A page compares its own with /build.json when it is shown again, and reloads
// if the site has moved on, so a tab the phone restored from memory never stays on an old build.
store.build = `${store.assetVersion}-${Date.now().toString(36)}`;
const { days, confirmed, visible, upcoming } = store;

await rm(DIST, { recursive: true, force: true });
await mkdir(DIST, { recursive: true });
await cp(join(ROOT, 'site'), join(DIST, 'assets'), { recursive: true });

// The email that would go out today, published as a page so the site can preview it.
const mail = buildEmail(store, { state: await readJson(join(DATA, 'email-state.json')), preview: true });
await writeText(join(DIST, 'email-preview.html'), mail.html);

// Every page carries the email preview popup, opened from the top bar.
const page = (path, opts) => writeText(join(DIST, path === '/' ? 'index.html' : `${path.slice(1)}.html`), layout(store, { path, wide: true, mail, ...opts }));
const empty = (text) => `<p class="empty">${text}</p>`;
const topicVar = (slug) => `var(--t-${slug})`;
const tileBg = (slugs) => {
  const list = [...new Set(slugs)].slice(0, 4);
  if (!list.length) return '';
  if (list.length === 1) return topicVar(list[0]);
  const step = 100 / list.length;
  return `linear-gradient(135deg, ${list.map((s, i) => `${topicVar(s)} ${i * step}% ${(i + 1) * step}%`).join(', ')})`;
};
const hero = ({ kicker, title, lede = '', extra = '', side = '', small = false, head = false }) => `<header class="hero${side ? ' split' : ''}">
    <div class="hero-text">
      <p class="kicker">${kicker}</p>
      <h1${small ? ' class="small"' : head ? ' class="head"' : ''}>${title}</h1>
      ${lede ? `<p class="lede">${lede}</p>` : ''}
      ${extra}
    </div>
    ${side ? `<div class="hero-side">${side}</div>` : ''}
  </header>`;

// Banner on the home page when a watched subject (config.watch) has fresh coverage.
const newsAlert = store.freshNews.length
  ? `<a class="alert" href="/news"><span class="live" aria-hidden="true"></span><b>${esc([...new Set(store.freshNews.map((n) => store.watchMap.get(n.watch).name))].join(', '))} in the news</b><span class="alert-t">${esc(truncate(store.freshNews[0].title, 110))}</span><em>${plural(store.freshNews.length, 'new article')} <span aria-hidden="true">→</span></em></a>`
  : '';

// ---------- digest pages ----------

function digestBody(day, i, { home = false } = {}) {
  const prev = days[i - 1];
  const next = days[i + 1];
  const sections = sectionsOf(day.main);
  const stateCount = new Set(day.main.map((e) => e.state)).size;
  // The TL;DR is the page's heading. It comes from the summaries task when it has run; otherwise from the counts.
  const lede = day.lede
    || (day.baseline ? `Tracking began today with ${plural(confirmed.length, 'bill')} on file.${day.main.length ? ' Below is everything that moved in the two weeks before, as a starting point.' : ' Changes will appear here from tomorrow.'}` : '')
    || (day.main.length ? `${countsLine(day.main).join(', ')} across ${plural(stateCount, 'state')}.` : 'No tracked bills changed. Every source was checked.');
  const win = windowOf(day.main, day.date);
  // Articles belong to a digest when they were published in the period its bills cover, up to the day itself.
  const newsWin = { from: win?.from || addDays(day.date, -7), to: day.date };
  const newsCount = store.news.filter((n) => n.published >= newsWin.from && n.published <= newsWin.to).length;
  const stamp = (opts) => new Intl.DateTimeFormat('en-US', { timeZone: config.site.timezone, ...opts }).format(new Date(day.generatedAt));
  const kicker = home
    ? `${day.generatedAt ? `Updated ${esc(stamp({ weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}` : esc(fmtDate(day.date, 'weekday'))}`
    : `Digest<span class="sep">·</span>${esc(fmtDate(day.date, 'long'))}${day.generatedAt ? `<span class="sep">·</span>Updated ${esc(stamp({ hour: 'numeric', minute: '2-digit' }))}` : ''}`;

  const byState = new Map();
  for (const e of day.main) byState.set(e.state, [...(byState.get(e.state) || []), e]);
  const map = tileMap((code) => {
    const list = byState.get(code);
    if (list) return { cls: 'on', filter: true, bg: tileBg(list.flatMap((e) => e.topics)), label: `${STATES[code]}: ${plural(list.length, 'change')} today. Click to filter.` };
    const tracked = confirmed.some((b) => b.state === code);
    return { cls: tracked ? 'has' : '', label: `${STATES[code]}${tracked ? '' : ': nothing tracked yet'}` };
  }, { label: 'States with activity in this digest' });

  let n = 0;
  return `<article class="digest" data-digest="${day.date}">
  ${home ? newsAlert : ''}
  ${hero({
    kicker: `<b class="pill">TL;DR</b>${kicker}`,
    title: `<span class="vt-day">${esc(lede)}</span>`,
    head: true,
    extra: `${win ? `<p class="range" title="Dates of the activity below">${esc(fmtRange(win.from, win.to, { year: false }))}</p>` : ''}${sections.length ? `<div class="stats">${sections.map((s) => `<a class="stat k-${s.key}" href="#s-${s.key}"><b>${s.items.length}</b><span>${esc(s.short)}</span></a>`).join('')}<span class="stat"><b>${stateCount}</b><span>${stateCount === 1 ? 'State' : 'States'}</span></span></div>` : ''}`,
    side: `${map}<p class="map-note">${byState.size ? 'Coloured states had activity. Select one to filter.' : 'No activity on the map for this day.'}</p>`,
  })}
  <div class="scrub">
    ${prev ? `<a class="nudge" rel="prev" href="/d/${prev.date}" title="Previous day (←)" aria-label="Previous day, ${esc(fmtDate(prev.date, 'short'))}"><span aria-hidden="true">←</span></a>` : '<span class="nudge off" aria-hidden="true">←</span>'}
    ${dayStrip(store, day.date)}
    ${next ? `<a class="nudge" rel="next" href="/d/${next.date}" title="Next day (→)" aria-label="Next day, ${esc(fmtDate(next.date, 'short'))}"><span aria-hidden="true">→</span></a>` : '<span class="nudge off" aria-hidden="true">→</span>'}
  </div>
  <div class="cols">
    <aside class="rail">
      ${sections.length ? `<nav class="toc" aria-label="Sections">${config.watch?.length ? `<a href="#s-news" data-spy="s-news"${newsCount ? '' : ' class="filtered"'}><span>In the news</span><b data-watch-count>${newsCount}</b></a>` : ''}${sections.map((s) => `<a href="#s-${s.key}" data-spy="s-${s.key}"><span>${esc(s.label)}</span><b>${s.items.length}</b></a>`).join('')}${day.related.length ? `<a href="#s-related" data-spy="s-related"><span>Possibly related</span><b>${day.related.length}</b></a>` : ''}</nav>` : ''}
      ${day.main.length || store.news.length ? `<div class="times">${timeSelect({ all: win ? fmtRange(win.from, win.to, { year: false }) : fmtRange(newsWin.from, newsWin.to, { year: false }) })}${timeExtras({ link: true })}</div>` : ''}
      ${topicFilter(store, countTopics(day.main), { total: day.main.length, watch: true })}
      <p class="state-filter" data-state-pill hidden><span></span><button type="button" data-clear-state aria-label="Clear state filter">Clear</button></p>
    </aside>
    <div class="feed">
      ${watchRows(store, newsWin)}
      ${sections.length
        ? sections.map((s) => `<section class="sec" id="s-${s.key}"><h2>${esc(s.label)}<span>${s.items.length}</span></h2>${s.items.map((e, j) => eventItem(store, e, n++, { rep: j > 0 && s.items[j - 1].actionDate === e.actionDate })).join('\n')}</section>`).join('\n')
        : `<div class="quiet" data-quiet><p>${day.baseline ? 'The tracker is set up and watching.' : 'A quiet day.'}</p><span>Nothing changed among ${plural(confirmed.length, 'tracked bill')}.</span></div>`}
      ${day.related.length ? `<details class="related sec" id="s-related"><summary><h2>Possibly related<span>${day.related.length}</span></h2></summary><p class="note">These bills mention a tracked topic somewhere in their text but not in their title or summary, so they may be only loosely connected.</p>${day.related.map((e, j) => eventItem(store, e, 0, { rep: j > 0 && day.related[j - 1].actionDate === e.actionDate })).join('\n')}</details>` : ''}
      <p class="empty" data-none hidden>Nothing matches that filter. <button type="button" class="linkish" data-clear-all>Clear filters</button></p>
    </div>
    <aside class="aside">
      ${upcoming.length ? `<section class="card"><h3>Coming up</h3>${upcoming.slice(0, 5).map((h) => `<a class="mini-row" href="${esc(h.bill.path)}"><time datetime="${esc(h.date)}">${esc(fmtDate(h.date, 'short'))}</time><span><b>${esc(h.bill.state)} ${esc(h.bill.number)}</b>${esc(truncate(h.description || h.bill.title, 60))}</span></a>`).join('')}${upcoming.length > 5 ? `<a class="more" href="/upcoming">All ${upcoming.length} hearings →</a>` : ''}</section>` : ''}
      ${home ? '' : `<section class="card"><h3>Jump</h3><a class="more" href="/">Latest digest →</a></section>`}
      <section class="card keys"><h3>Keyboard</h3>
        <p><kbd>j</kbd><kbd>k</kbd><span>Move between items</span></p>
        <p><kbd>o</kbd><span>Open or close</span></p>
        <p><kbd>e</kbd><span>Expand everything</span></p>
        <p><kbd>←</kbd><kbd>→</kbd><span>Change day</span></p>
        <p><kbd>/</kbd><span>Search</span></p>
      </section>
    </aside>
  </div>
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
    : `<article class="digest">${hero({ kicker: esc(config.site.name), title: 'Warming up', lede: `${esc(config.site.tagline)}. The first digest appears after the first data run.`, side: tileMap(() => ({}), { label: 'United States' }) })}</article>`,
});

// ---------- archive: a calendar per month ----------

const byMonth = new Map();
for (const day of days) {
  const key = day.date.slice(0, 7);
  byMonth.set(key, [...(byMonth.get(key) || []), day]);
}
const peak = Math.max(1, ...days.map((d) => d.main.length));
function monthGrid(key, list) {
  const map = new Map(list.map((d) => [d.date, d]));
  const first = `${key}-01`;
  const lead = (new Date(`${first}T12:00:00Z`).getUTCDay() + 6) % 7; // Monday-first
  const cells = Array.from({ length: lead }, () => '<span class="cal-pad"></span>');
  for (let d = first; d.slice(0, 7) === key; d = addDays(d, 1)) {
    const day = map.get(d);
    const num = Number(d.slice(8));
    if (!day) { cells.push(`<span class="cal-day">${num}</span>`); continue; }
    const level = day.main.length ? Math.min(4, 1 + Math.floor((day.main.length / peak) * 3.999)) : 0;
    cells.push(`<a class="cal-day l${level}" href="/d/${d}" title="${esc(`${fmtDate(d, 'weekday')}: ${countsLine(day.main).join(', ') || 'no changes'}`)}">${num}</a>`);
  }
  return `<div class="cal"><div class="cal-head">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x) => `<span>${x}</span>`).join('')}</div><div class="cal-grid">${cells.join('')}</div></div>`;
}
const monthName = (key) => new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${key}-15T12:00:00Z`));

await page('/archive', {
  title: 'Archive',
  active: 'archive',
  body: `<article class="list">${hero({ kicker: 'Archive', title: 'Every digest', lede: days.length ? `${plural(days.length, 'day')} on record. Darker days were busier.` : '' })}
  ${days.length ? [...byMonth].reverse().map(([key, list]) => `<section class="month"><div class="month-cal"><h2>${esc(monthName(key))}</h2>${monthGrid(key, list)}</div>
    <div class="month-list">${[...list].reverse().map((d) => `<a class="drow" href="/d/${d.date}"><span class="when">${esc(fmtDate(d.date, 'weekday'))}</span><span class="what">${esc(countsLine(d.main).join(' · ') || 'No changes')}</span><span class="n">${d.main.length || ''}</span></a>`).join('\n')}</div></section>`).join('\n') : empty('No digests yet.')}
  </article>`,
});

// ---------- bills ----------

// The time window a list of bills covers: its first recorded action to its latest, plus the session(s) they sit in.
function spanOf(list) {
  const firsts = list.map((b) => b.history[0]?.date).filter(Boolean).sort();
  // Prefiled bills can carry a future date (the day their session opens); the window ends at the latest date so far.
  const all = list.map((b) => b.lastAction?.date).filter(Boolean).sort();
  const lasts = all.some((d) => d <= today) ? all.filter((d) => d <= today) : all;
  if (!firsts.length) return { range: '', sessions: '' };
  const names = [...new Set(list.map((b) => b.session?.name).filter(Boolean))];
  return {
    range: `${fmtDate(firsts[0], 'medium')} to ${fmtDate(lasts.at(-1), 'medium')}`,
    sessions: names.length === 1 ? `Session: ${names[0]}.` : names.length === 2 ? `Sessions: ${names.join(' and ')}.` : '',
  };
}

const sortBills = (list) => [...list].sort((a, b) => (b.lastAction?.date || '').localeCompare(a.lastAction?.date || '') || a.state.localeCompare(b.state));
const stateOptions = [...new Set(confirmed.map((b) => b.state))].sort();

function billList(list, { states = true, watch = false } = {}) {
  if (!list.length) return empty('No bills here yet.');
  return `<div class="controls">
    <div class="selects">
      ${timeSelect()}
      ${states ? `<label>State<select data-select="state"><option value="">All</option>${stateOptions.filter((s) => list.some((b) => b.state === s)).map((s) => `<option value="${s}">${esc(stateName(s))}</option>`).join('')}</select></label>` : ''}
      <label>Status<select data-select="status"><option value="">All</option><option value="open">Still moving</option><option value="4">Enacted</option><option value="5">Vetoed</option><option value="6">Failed</option></select></label>
    </div>
    ${topicFilter(store, countTopics(list), { total: list.length, watch })}
  </div>
  <div class="times">${timeExtras()}</div>
  ${watch ? watchRows(store) : ''}
  <div class="rows" data-rows>${sortBills(list).map((b, j, all) => billRow(store, b, { rep: j > 0 && all[j - 1].lastAction?.date === b.lastAction?.date })).join('\n')}</div>
  <p class="empty" data-none hidden>Nothing matches those filters. <button type="button" class="linkish" data-clear-all>Clear filters</button></p>`;
}

await page('/bills', {
  title: 'All bills',
  active: 'bills',
  body: `<article class="list">${hero({ kicker: 'Bills', title: 'Everything tracked', lede: `${plural(confirmed.length, 'bill')} across ${plural(stateOptions.length, 'state')}, with activity from <b class="span">${esc(spanOf(confirmed).range)}</b>. Most recently active first.` })}${billList(confirmed, { watch: true })}</article>`,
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
  ${hero({
    kicker: `<a href="/state/${b.state.toLowerCase()}">${esc(stateName(b.state))}</a><span class="sep">·</span>${esc(b.number)}${b.session.name ? `<span class="sep">·</span>${esc(b.session.name)}` : ''}`,
    title: esc(b.title),
    small: true,
    extra: `${stepper(b)}${b.confirmed ? '' : '<p class="note">Possibly related: this bill mentions a tracked topic in its text but not in its title or summary.</p>'}`,
  })}
  <div class="cols two">
    <div class="feed">
      ${blurb ? `<p class="sum big">${esc(blurb)}</p>` : ''}
      ${b.why ? `<p class="why"><b>Why it matters</b>${esc(b.why)}</p>` : ''}
      <section class="sec"><h2>Timeline<span>${b.history.length}</span></h2>
        <ol class="timeline">${[...b.history].reverse().map((h) => `<li class="${h.major ? 'major' : ''}"><time datetime="${esc(h.date)}">${esc(fmtDate(h.date, 'medium'))}</time><span>${esc(h.action)}${h.chamber ? ` <i>${esc(h.chamber)}</i>` : ''}</span></li>`).join('')}</ol>
      </section>
      ${b.texts.length ? `<section class="sec"><h2>Text versions<span>${b.texts.length}</span></h2><ul class="plain">${[...b.texts].reverse().map((t) => `<li>${link(t.stateUrl || t.url, t.type || 'Version') || esc(t.type)} <time>${esc(fmtDate(t.date, 'medium'))}</time></li>`).join('')}</ul></section>` : ''}
      ${b.votes.length ? `<section class="sec"><h2>Votes<span>${b.votes.length}</span></h2><ul class="plain">${[...b.votes].reverse().map((v) => `<li>${safeUrl(v.url) ? link(v.url, v.desc || 'Roll call') : esc(v.desc)} <b class="${v.passed ? 'yes' : 'no'}">${v.yea}–${v.nay}</b> <time>${esc(fmtDate(v.date, 'medium'))}</time></li>`).join('')}</ul></section>` : ''}
    </div>
    <aside class="aside">
      <section class="card facts">
        <div class="fact"><b>Status</b><span>${esc(b.info.label)}${b.statusDate ? ` <time>${esc(fmtDate(b.statusDate, 'medium'))}</time>` : ''}</span></div>
        ${b.lastAction ? `<div class="fact"><b>Last action</b><span>${esc(b.lastAction.action)} <time>${esc(fmtDate(b.lastAction.date, 'medium'))}</time></span></div>` : ''}
        ${hearings.length ? `<div class="fact"><b>Next hearing</b><span>${hearings.map(hearingLine).join('<br>')}</span></div>` : ''}
        ${b.committee ? `<div class="fact"><b>Committee</b><span>${esc(b.committee)}</span></div>` : ''}
        ${sponsors ? `<div class="fact"><b>Sponsors</b><span>${esc(sponsors)}</span></div>` : ''}
        <div class="fact"><b>Topic</b><span class="tags">${topicTags(store, b.topics)}</span></div>
      </section>
      <p class="links stack">${billLinks(b, { history: false })}</p>
    </aside>
  </div>
</article>`,
  });
}

// ---------- states ----------

const enactedIn = (list) => list.filter((b) => b.status === 4);
const movingIn = (list) => list.filter((b) => b.info.open);
const cell = (list) => {
  const e = enactedIn(list).length;
  const m = movingIn(list).length;
  if (!e && !m) return '<td></td>';
  return `<td>${e ? `<span class="pip on" title="${plural(e, 'enacted bill')}">${e}</span>` : ''}${m ? `<span class="pip" title="${plural(m, 'bill')} still moving">${m}</span>` : ''}</td>`;
};
const topicsOf = (list) => [...new Set(list.flatMap((b) => b.topics))];

const stateMap = tileMap((code) => {
  const list = confirmed.filter((b) => b.state === code);
  const e = enactedIn(list);
  const m = movingIn(list);
  return {
    cls: e.length ? 'e' : m.length ? 'm' : '',
    label: `${STATES[code]}: ${e.length} enacted, ${m.length} still moving`,
    attrs: `data-enacted="${topicsOf(e).join(' ')}" data-moving="${topicsOf(m).join(' ')}"`,
  };
}, { label: 'Tracked bills by state' });

await page('/states', {
  title: 'States',
  active: 'states',
  body: `<article class="list">${hero({
    kicker: 'States',
    title: 'Where things stand',
    lede: 'Bills in the tracker by state. This counts only bills picked up since tracking began, so laws passed in earlier years are not shown.',
    extra: `<div class="filters" role="group" aria-label="Show topic on map"><button type="button" class="chip" data-map-topic="" aria-pressed="true">All topics</button>${config.topics.map((t) => `<button type="button" class="chip" data-map-topic="${t.slug}" aria-pressed="false"><i class="dot t-${t.slug}"></i>${esc(t.name)}</button>`).join('')}</div>
    <p class="legend"><span class="tile e" aria-hidden="true"></span>Enacted <span class="tile m" aria-hidden="true"></span>Still moving <span class="tile" aria-hidden="true"></span>Nothing tracked</p>`,
    side: `<div data-state-map>${stateMap}</div>`,
  })}
  <section class="sec"><h2>By topic</h2>
  <div class="scroll"><table class="matrix"><thead><tr><th>State</th>${config.topics.map((t) => `<th><a href="/topic/${t.slug}"><i class="dot t-${t.slug}"></i>${esc(t.name)}</a></th>`).join('')}</tr></thead><tbody>
  ${Object.keys(STATES).map((code) => {
    const list = confirmed.filter((b) => b.state === code);
    return `<tr class="${list.length ? '' : 'none'}"><th><a href="/state/${code.toLowerCase()}">${esc(STATES[code])}</a></th>${config.topics.map((t) => cell(list.filter((b) => b.topics.includes(t.slug)))).join('')}</tr>`;
  }).join('\n')}
  </tbody></table></div>
  <p class="legend"><span class="pip on">2</span>enacted <span class="pip">5</span>still moving</p></section></article>`,
});

for (const code of Object.keys(STATES)) {
  const list = confirmed.filter((b) => b.state === code);
  const recent = days.flatMap((d) => d.main.filter((e) => e.state === code)).reverse().slice(0, 12);
  const span = spanOf(list);
  await page(`/state/${code.toLowerCase()}`, {
    title: STATES[code],
    active: 'states',
    body: `<article class="list">${hero({
      kicker: '<a href="/states">States</a>',
      title: esc(STATES[code]),
      lede: list.length ? `${plural(list.length, 'bill')} tracked${span.range ? `, with activity from <b class="span">${esc(span.range)}</b>` : ''}.${span.sessions ? ` ${esc(span.sessions)}` : ''}` : 'No tracked bills yet.',
      extra: list.length ? `<div class="stats"><span class="stat k-enacted"><b>${enactedIn(list).length}</b><span>Enacted</span></span><span class="stat"><b>${movingIn(list).length}</b><span>Still moving</span></span><span class="stat"><b>${list.length - enactedIn(list).length - movingIn(list).length}</b><span>Failed or vetoed</span></span></div>` : '',
    })}
    ${recent.length ? `<section class="sec"><h2>Recent activity</h2>${recent.map((e) => `<a class="drow" href="/d/${e.day}#b${e.billId}"><span class="when">${esc(fmtDate(e.day, 'short'))}</span><span class="what"><b>${esc(e.number)}</b>${esc(e.headline)}</span></a>`).join('\n')}</section>` : ''}
    ${list.length ? `<section class="sec"><h2>Bills<span>${list.length}</span></h2>${billList(list, { states: false })}</section>` : ''}
    </article>`,
  });
}

// ---------- topics ----------

for (const t of config.topics) {
  const list = confirmed.filter((b) => b.topics.includes(t.slug));
  const topicStateMap = tileMap((code) => {
    const mine = list.filter((b) => b.state === code);
    const e = enactedIn(mine).length;
    const m = movingIn(mine).length;
    return { cls: e ? 'e' : m ? 'm' : '', label: `${STATES[code]}: ${e} enacted, ${m} still moving` };
  }, { label: `${t.name} bills by state` });
  await page(`/topic/${t.slug}`, {
    title: t.name,
    active: 'bills',
    body: `<article class="list">${hero({
      kicker: `<i class="dot t-${t.slug}"></i>Topic`,
      title: esc(t.long),
      lede: `${esc(t.blurb)}${list.length ? ` Activity runs from <b class="span">${esc(spanOf(list).range)}</b>.` : ''}`,
      extra: `<div class="stats"><span class="stat"><b>${list.length}</b><span>Bills</span></span><span class="stat"><b>${new Set(list.map((b) => b.state)).size}</b><span>States</span></span><span class="stat k-enacted"><b>${enactedIn(list).length}</b><span>Enacted</span></span><span class="stat"><b>${movingIn(list).length}</b><span>Still moving</span></span></div>`,
      side: topicStateMap,
    })}
    ${billList(list)}</article>`,
  });
}

// ---------- upcoming ----------

const byDate = new Map();
for (const h of upcoming) byDate.set(h.date, [...(byDate.get(h.date) || []), h]);
await page('/upcoming', {
  title: 'Upcoming hearings',
  active: 'upcoming',
  body: `<article class="list">${hero({ kicker: 'Upcoming', title: 'On the calendar', lede: `Hearings scheduled in the next ${config.limits.upcomingWindowDays} days for tracked bills.` })}
  ${upcoming.length ? [...byDate].map(([date, list]) => `<section class="sec"><h2>${esc(fmtDate(date, 'long').replace(/, \d{4}$/, ''))}<span>${list.length}</span></h2>${list.map((h) => hearingRow(store, h)).join('\n')}</section>`).join('\n') : `<div class="quiet"><p>Nothing scheduled.</p><span>Hearings appear here as legislatures post them.</span></div>`}
  </article>`,
});

// ---------- news watch ----------

if (config.watch?.length) {
  const rows = (list) => list.map((n, j) => newsRow(store, n, { rep: j > 0 && list[j - 1].published === n.published })).join('\n');
  const earlier = store.news.filter((n) => !store.freshNews.includes(n));
  await page('/news', {
    title: 'In the news',
    active: 'news',
    body: `<article class="list">${hero({ kicker: 'News watch', title: 'In the news', lede: `${config.watch.map((w) => esc(w.about)).join(' ')} Checked every morning; anything new is flagged on the home page and in the email.` })}
    <section class="sec"><h2>New this week<span>${store.freshNews.length}</span></h2>${store.freshNews.length ? rows(store.freshNews) : `<div class="quiet"><p>Nothing new this week.</p><span>New coverage appears here the morning after it is published.</span></div>`}</section>
    ${earlier.length ? `<section class="sec"><h2>Earlier<span>${earlier.length}</span></h2>${rows(earlier)}</section>` : ''}
    </article>`,
  });
}

// ---------- about ----------

await page('/about', {
  title: 'How this works',
  body: `<article class="prose">${hero({ kicker: 'About', title: 'How this works' })}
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
  ...[['Today', '/'], ['All bills', '/bills'], ['States', '/states'], ['Upcoming hearings', '/upcoming'], ...(config.watch?.length ? [['In the news', '/news']] : []), ['Archive', '/archive'], ['How this works', '/about']].map(([t, u]) => ({ k: 'page', t, d: 'Page', u, x: '' })),
];
await writeText(join(DIST, 'search.json'), JSON.stringify(searchIndex));
await writeText(join(DIST, 'build.json'), JSON.stringify({ build: store.build }));

await writeText(join(DIST, '404.html'), layout(store, {
  title: 'Not found', path: '/404', wide: true, mail,
  body: `<article class="digest">${hero({ kicker: '404', title: 'Nothing here', lede: `That page does not exist. <a href="/">Go to today's digest</a>.` })}</article>`,
}));

console.log(`Built ${days.length} digests, ${visible.length} bill pages (${confirmed.length} confirmed), ${upcoming.length} upcoming hearings -> ${DIST}`);
