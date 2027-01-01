// Page layout and reusable components. Everything interpolated goes through esc().
import { esc, fmtDate, truncate, safeUrl, STATES, STAGES, plural, addDays } from './util.mjs';
import { scheduleLine } from './mail.mjs';

export const stateName = (code) => STATES[code] || code;

const link = (href, label, cls = '') => {
  const url = safeUrl(href);
  return url ? `<a${cls ? ` class="${cls}"` : ''} href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)} <span aria-hidden="true">↗</span></a>` : '';
};

const mailIcon = '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><rect x="1.75" y="3.25" width="12.5" height="9.5" rx="2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M2.5 4.5 8 8.75l5.5-4.25" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const hourLabel = (h) => `${((h + 11) % 12) + 1}${h < 12 ? 'am' : 'pm'}`;

// The email preview popup, opened from the top bar on every page. mail is buildEmail()'s result.
// The schedule editor saves by opening a pre-filled GitHub issue (see .github/workflows/schedule.yml),
// so only the repository owner can change it and the site needs no server or stored secret.
function mailDialog(store, mail) {
  const { email, site } = store.config;
  const hours = [...new Set([...Array.from({ length: 16 }, (_, i) => i + 6), email.hourLocal])].sort((a, b) => a - b);
  return `<dialog class="mail" aria-labelledby="mail-title">
  <header class="mail-bar">
    <div class="mail-meta">
      <p class="kicker">Email preview</p>
      <h2 id="mail-title">${esc(mail.subject)}</h2>
      <p class="mail-sub"><span>${esc(scheduleLine(store.config))}</span>${site.repo ? '<button type="button" class="linkish" data-sched-toggle aria-expanded="false" aria-controls="sched">Change</button>' : ''}<span class="sep">·</span>Covers ${esc(mail.range)}<span class="sep">·</span>${plural(mail.items, 'item')}</p>
    </div>
    <div class="mail-tools">
      <div class="seg" role="group" aria-label="Preview width"><button type="button" data-mail-size="desktop" aria-pressed="true">Desktop</button><button type="button" data-mail-size="phone" aria-pressed="false">Phone</button></div>
      <a class="btn" href="/email-preview" target="_blank" rel="noopener">Open in tab <span aria-hidden="true">↗</span></a>
      <button class="icon-btn" type="button" data-close-mail aria-label="Close preview"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button>
    </div>
  </header>
  ${site.repo ? `<form class="sched" id="sched" hidden data-repo="${esc(site.repo)}">
    <div class="sched-f"><span class="sched-l">Days</span><div class="sched-days" role="group" aria-label="Days to send">${WEEK.map((d) => `<button type="button" class="chip" data-day="${d}" aria-pressed="${email.days.includes(d)}">${d}</button>`).join('')}</div></div>
    <div class="sched-f"><label class="sched-l" for="sched-hour">Time</label><select id="sched-hour">${hours.map((h) => `<option value="${h}"${h === email.hourLocal ? ' selected' : ''}>${hourLabel(h)} Central</option>`).join('')}</select></div>
    <div class="sched-f"><span class="sched-l">Email</span><div class="seg" role="group" aria-label="Email on or off"><button type="button" data-sched-on="1" aria-pressed="${email.enabled}">On</button><button type="button" data-sched-on="0" aria-pressed="${!email.enabled}">Off</button></div></div>
    <div class="sched-go"><button class="btn primary" type="submit">Save on GitHub <span aria-hidden="true">↗</span></button><button class="btn" type="button" data-sched-toggle>Cancel</button></div>
    <p class="sched-note" data-sched-note>Saving opens a pre-filled request on GitHub. Submit it while signed in as the repository owner, and the new schedule shows here about a minute later.</p>
  </form>` : ''}
  <div class="mail-stage"><iframe title="Email preview" data-src="/email-preview"></iframe></div>
</dialog>`;
}

// A short statement of what the tracker is for and what gets a bill onto it, opened from the menu.
// It is written from config.json, so it stays true when topics or limits are tuned.
function aboutDialog(store) {
  const { site, topics, limits } = store.config;
  return `<dialog class="about" aria-labelledby="about-title">
  <button class="icon-btn" type="button" data-close-about aria-label="Close"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button>
  <p class="kicker">About</p>
  <h2 id="about-title">${esc(site.name)}</h2>
  ${site.builtFor ? `<p class="about-for">Built for ${esc(site.builtFor)}.</p>` : ''}
  <h3>Purpose</h3>
  <p>A daily read on US data-privacy legislation, from introduction to enactment, for compliance and advocacy work.</p>
  <h3>Topics</h3>
  <ul>${topics.map((t) => `<li><i class="dot t-${esc(t.slug)}"></i><span><b>${esc(t.name)}.</b> ${esc(t.blurb)}</span></li>`).join('')}</ul>
  <h3>Criteria</h3>
  <ul class="plainlist">
    <li><b>Where.</b> All 50 states, DC and Congress.</li>
    <li><b>Included.</b> The bill's title or official summary names a topic.</li>
    <li><b>Possibly related.</b> A topic appears only in the bill's full text.</li>
    <li><b>Left out.</b> The automated review finds the bill off-topic.</li>
    <li><b>Reported.</b> Introductions (last ${limits.introducedWindowDays} days), hearings, amendments, votes, signings, vetoes, failures.</li>
    ${(store.config.watch || []).map((w) => `<li><b>News watch.</b> ${esc(w.about)} Articles are listed with the bills when their date falls in the period shown, and on their own under the ${esc(w.name)} filter.</li>`).join('')}
    <li><b>Email.</b> ${esc(scheduleLine(store.config))}.</li>
  </ul>
  <p class="about-more"><a href="/about">How it works, in full <span aria-hidden="true">→</span></a></p>
</dialog>`;
}

export function layout(store, { title, description, path, active = '', body, wide = false, mail = null }) {
  const { site } = store.config;
  const full = title ? `${title} · ${site.name}` : `${site.name}: ${site.tagline}`;
  const nav = [
    ['/', 'Today', 'today'],
    ['/bills', 'Bills', 'bills'],
    ['/states', 'States', 'states'],
    ['/upcoming', 'Upcoming', 'upcoming'],
    ...(store.config.watch?.length ? [['/news', 'News', 'news']] : []),
    ['/archive', 'Archive', 'archive'],
  ];
  return `<!doctype html>
<html lang="en" data-build="${esc(store.build || '')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(full)}</title>
<meta name="description" content="${esc(description || site.tagline)}">
<meta property="og:title" content="${esc(full)}">
<meta property="og:description" content="${esc(description || site.tagline)}">
<meta property="og:type" content="website">
<meta name="theme-color" content="#faf9f6" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0b0b0d" media="(prefers-color-scheme: dark)">
<link rel="canonical" href="${esc(site.url + (path === '/' ? '' : path))}">
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&family=Geist+Mono:wght@400;500&family=Instrument+Serif:ital@0;1&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/styles.css?v=${esc(store.assetVersion || '')}">
<script>try{var t=localStorage.getItem('theme');if(t)document.documentElement.dataset.theme=t}catch(e){}if(document.visibilityState==='visible'&&!document.prerendering)document.documentElement.classList.add('anim')</script>
<script type="speculationrules">{"prerender":[{"where":{"href_matches":"/*"},"eagerness":"moderate"}]}</script>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top">
  <div class="top-in">
    <a class="brand" href="/" aria-label="${esc(site.name)} home"><span class="mark" aria-hidden="true"></span>${esc(site.name)}</a>
    <nav aria-label="Main">
      ${nav.map(([href, label, key]) => `<a href="${href}"${key === active ? ' aria-current="page"' : ''}>${label}</a>`).join('\n      ')}
    </nav>
    <div class="tools" data-menu>
      <button class="icon-btn menu-btn" type="button" data-menu-toggle aria-label="Menu" aria-expanded="false" aria-controls="tools-menu"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></button>
      <div class="tools-items" id="tools-menu">
        ${mail ? `<button class="mail-btn" type="button" data-open-mail aria-label="Preview the email digest" title="${esc(scheduleLine(store.config))}">${mailIcon}<span>Email</span></button>` : ''}
        <button class="search-btn" type="button" data-open-search aria-label="Search bills"><span>Search</span><kbd>⌘K</kbd></button>
        <button class="icon-btn" type="button" data-theme-toggle aria-label="Switch between light and dark"><span class="theme-ico" aria-hidden="true"></span><span class="lbl">Light or dark</span></button>
        <button class="about-btn" type="button" data-open-about><svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 7.2v3.6M8 5.1v.1" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg><span>About</span></button>
      </div>
    </div>
  </div>
</header>
<main id="main"${wide ? ' class="wide"' : ''}>
${body}
</main>
<footer class="foot">
  <div class="foot-in">
    <p>${footStatus(store)}</p>
    <p>Legislative data from <a href="https://legiscan.com" target="_blank" rel="noopener noreferrer">LegiScan</a>, licensed CC BY 4.0. Summaries are automated and may contain errors: follow the source link before relying on anything here. Not legal advice. <button type="button" class="linkish" data-open-about>About</button> · <a href="/about">How this works</a></p>
  </div>
</footer>
<dialog class="palette" aria-label="Search">
  <input type="search" placeholder="Search bills, states, topics…" autocomplete="off" spellcheck="false" aria-label="Search">
  <ul role="listbox"></ul>
  <p class="palette-hint"><kbd>↑</kbd><kbd>↓</kbd> move <kbd>↵</kbd> open <kbd>esc</kbd> close</p>
</dialog>
${mail ? mailDialog(store, mail) : ''}
${aboutDialog(store)}
<div class="toast" role="status" aria-live="polite"></div>
<script src="/assets/app.js?v=${esc(store.assetVersion || '')}" defer></script>
</body>
</html>
`;
}

function footStatus(store) {
  const s = store.status;
  if (!s) return 'Waiting for the first data run.';
  const when = s.lastSuccess || s.finishedAt;
  const stamp = when
    ? new Intl.DateTimeFormat('en-US', { timeZone: store.config.site.timezone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(when))
    : 'never';
  const health = s.ok ? '<span class="live" aria-hidden="true"></span>' : '';
  const warn = s.ok ? '' : ' <strong class="warn">The most recent run had errors, so today may be incomplete.</strong>';
  return `${health}Last checked ${esc(stamp)} · ${plural(store.confirmed.length, 'bill')} tracked across ${plural(new Set(store.confirmed.map((b) => b.state)).size, 'state')}.${warn}`;
}

// ---------- small pieces ----------

export function topicTags(store, slugs) {
  return slugs
    .map((slug) => {
      const t = store.topicMap.get(slug);
      return t ? `<a class="tag t-${esc(slug)}" href="/topic/${esc(slug)}">${esc(t.name)}</a>` : '';
    })
    .join('');
}

const topicDots = (store, slugs) =>
  slugs.map((slug) => `<i class="dot t-${esc(slug)}" title="${esc(store.topicMap.get(slug)?.name || slug)}"></i>`).join('');

// Compact four-step bar used in rows and panels.
export function progress(bill) {
  const { stage, label } = bill.info;
  const dead = bill.status === 5 || bill.status === 6 || bill.info.died;
  return `<div class="progress${dead ? ' dead' : ''}" role="img" aria-label="Status: ${esc(label)}">
    ${STAGES.map((name, i) => `<span class="${i <= stage ? 'on' : ''}" title="${esc(name)}"></span>`).join('')}
    <em>${esc(label)}</em>
  </div>`;
}

// Large labelled stepper for the bill page.
export function stepper(bill) {
  const { stage, label } = bill.info;
  const dead = bill.status === 5 || bill.status === 6 || bill.info.died;
  return `<ol class="stepper${dead ? ' dead' : ''}" aria-label="Status: ${esc(label)}">
    ${STAGES.map((name, i) => `<li class="${i < stage ? 'done' : i === stage ? 'now' : ''}"><span class="node" aria-hidden="true"></span><span class="lbl">${esc(i === stage && dead ? label : name)}</span></li>`).join('')}
  </ol>`;
}

export function billLinks(bill, { history = true } = {}) {
  const text = [...bill.texts].reverse().find((t) => safeUrl(t.stateUrl) || safeUrl(t.url));
  return [
    link(bill.stateUrl, 'Official page', 'btn primary'),
    text ? link(text.stateUrl || text.url, 'Bill text', 'btn') : '',
    link(bill.url, 'LegiScan', 'btn'),
    history ? `<a class="btn" href="${esc(bill.path)}">Full history <span aria-hidden="true">→</span></a>` : '',
  ].filter(Boolean).join('');
}

export const hearingLine = (h) =>
  [fmtDate(h.date, 'weekday'), h.time, h.description || h.type, h.location].filter(Boolean).map(esc).join(' · ');

// Calendar-style date for the left margin: month over day, plus the year when it isn't the current one.
export function dateMark(store, ymd) {
  if (!ymd) return '<span class="dt"></span>';
  const [mon, day] = fmtDate(ymd, 'short').split(' ');
  const year = ymd.slice(0, 4);
  return `<time class="dt" datetime="${esc(ymd)}" title="${esc(fmtDate(ymd, 'long'))}"><span>${esc(mon)}</span><b>${esc(day)}</b>${year !== store.today.slice(0, 4) ? `<i>${esc(year)}</i>` : ''}</time>`;
}

// ---------- digest item ----------

// rep marks a date that repeats the row above, so it is dimmed and each change of date stands out.
export function eventItem(store, e, i = 0, { rep = false } = {}) {
  const b = e.bill;
  const blurb = b.summary || (b.description && b.description.toLowerCase() !== b.title.toLowerCase() ? truncate(b.description, 520) : '');
  const next = b.calendar.filter((c) => c.date >= store.today).sort((x, y) => x.date.localeCompare(y.date))[0];
  return `<details class="item k-${esc(e.kind)}${rep ? ' rep' : ''}" style="--i:${Math.min(i, 14)}" data-topics="${esc(e.topics.join(' '))}" data-state="${esc(b.state)}" data-date="${esc(e.actionDate || '')}" data-key="${esc(`${e.day || ''}:${b.id}`)}" id="b${b.id}">
  <summary>
    ${dateMark(store, e.actionDate)}
    <span class="st" title="${esc(stateName(b.state))}">${esc(b.state)}</span>
    <span class="main">
      <span class="ttl">${esc(truncate(b.title, 150))}</span>
      <span class="meta"><b>${esc(b.number)}</b>${esc(e.headline)}</span>
    </span>
    <span class="side">${topicDots(store, e.topics)}<svg class="chev" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
  </summary>
  <div class="body">
    <div class="body-main">
      ${blurb ? `<p class="sum">${esc(blurb)}</p>` : ''}
      ${b.why ? `<p class="why"><b>Why it matters</b>${esc(b.why)}</p>` : ''}
      ${e.actions.length ? `<ul class="acts">${[...e.actions].reverse().map((a) => `<li><time datetime="${esc(a.date)}">${esc(fmtDate(a.date, 'short'))}</time><span>${esc(a.action)}${a.chamber ? ` <i>${esc(a.chamber)}</i>` : ''}</span></li>`).join('')}</ul>` : ''}
    </div>
    <div class="body-side">
      <div class="fact"><b>Status</b>${progress(b)}</div>
      ${next ? `<div class="fact"><b>Next</b><span>${hearingLine(next)}</span></div>` : ''}
      ${e.newTexts?.length ? `<div class="fact"><b>New text</b><span>${e.newTexts.map((t) => link(t.stateUrl || t.url, t.type || 'Updated version') || esc(t.type)).join(', ')}</span></div>` : ''}
      <div class="fact"><b>Topic</b><span class="tags">${topicTags(store, e.topics)}</span></div>
    </div>
    <p class="links">${billLinks(b)}<button class="btn ghost" type="button" data-copy="${esc(`${store.config.site.url}/d/${e.day || ''}#b${b.id}`)}">Copy link</button></p>
  </div>
</details>`;
}

// ---------- rows ----------

export function billRow(store, b, { rep = false } = {}) {
  const last = b.lastAction;
  return `<a class="brow${rep ? ' rep' : ''}" href="${esc(b.path)}" data-topics="${esc(b.topics.join(' '))}" data-state="${esc(b.state)}" data-date="${esc(last?.date || '')}" data-open="${b.info.open ? 1 : 0}" data-status="${b.status}">
    ${dateMark(store, last?.date)}
    <span class="st">${esc(b.state)}</span>
    <span class="main">
      <span class="ttl">${esc(truncate(b.title, 130))}</span>
      <span class="meta"><b>${esc(b.number)}</b>${last ? esc(truncate(last.action, 90)) : esc(b.info.label)}</span>
    </span>
    <span class="side">${miniStage(b)}${topicDots(store, b.topics)}</span>
  </a>`;
}

function miniStage(b) {
  const dead = b.status === 5 || b.status === 6 || b.info.died;
  return `<span class="mini${dead ? ' dead' : ''}" title="${esc(b.info.label)}" aria-label="${esc(b.info.label)}">${STAGES.map((_, i) => `<i class="${i <= b.info.stage ? 'on' : ''}"></i>`).join('')}</span>`;
}

export function hearingRow(store, h) {
  const b = h.bill;
  return `<a class="brow" href="${esc(b.path)}" data-topics="${esc(b.topics.join(' '))}">
    <span class="st">${esc(b.state)}</span>
    <span class="main">
      <span class="ttl">${esc(truncate(b.title, 120))}</span>
      <span class="meta"><b>${esc(b.number)}</b>${hearingLine(h)}</span>
    </span>
    <span class="side">${topicDots(store, b.topics)}</span>
  </a>`;
}

// One article from the news watch. Opens the article itself.
export function newsRow(store, n, { rep = false, hide = false } = {}) {
  return `<a class="brow${rep ? ' rep' : ''}${hide ? ' filtered' : ''}" href="${esc(safeUrl(n.url))}" target="_blank" rel="noopener noreferrer" data-date="${esc(n.published)}" data-watch="${esc(n.watch)}">
    ${dateMark(store, n.published)}
    <span class="main">
      <span class="ttl">${esc(truncate(n.title, 160))}</span>
      <span class="meta"><b>${esc(n.source)}</b>${esc(n.note)}</span>
    </span>
    <span class="side"><span class="out" aria-hidden="true">↗</span></span>
  </a>`;
}

// Topic chips. With watch: true, each watched news subject comes first as a chip of its own;
// choosing it swaps the bills for that subject's articles (see watchRows).
export function topicFilter(store, counts, { total = 0, watch = false } = {}) {
  const chips = store.config.topics
    .filter((t) => counts[t.slug])
    .map((t) => `<button type="button" class="chip t-${esc(t.slug)}" data-filter="${esc(t.slug)}" aria-pressed="false"><i class="dot t-${esc(t.slug)}"></i>${esc(t.name)}<span>${counts[t.slug]}</span></button>`);
  const watched = (watch ? store.config.watch || [] : []).map((w) => {
    const fresh = store.freshNews.some((n) => n.watch === w.slug);
    return `<button type="button" class="chip watch" data-filter="watch:${esc(w.slug)}" aria-pressed="false" title="${esc(w.name)} in the news">${fresh ? '<i class="live" aria-hidden="true"></i>' : ''}${esc(w.name)}<span>${store.news.filter((n) => n.watch === w.slug).length}</span></button>`;
  });
  if (chips.length < 2 && !watched.length) return '';
  return `<div class="filters" role="group" aria-label="Filter by topic">${watched.join('')}<button type="button" class="chip" data-filter="" aria-pressed="true">All${total ? `<span>${total}</span>` : ''}</button>${chips.join('')}</div>`;
}

// Watched-subject articles, newest first. They sit with the bills whenever their date falls in
// the period being shown (from/to is the page's own period before any time filter is chosen),
// capped so they never crowd the bills out; the subject's chip shows them all on their own.
// The page is rendered in that starting state, and app.js keeps it in step with the filters.
export function watchRows(store, { from = '', to = '', cap = 3 } = {}) {
  const watch = store.config.watch || [];
  if (!watch.length) return '';
  const inWin = (n) => (!from || n.published >= from) && (!to || n.published <= to);
  const total = store.news.filter(inWin).length;
  let seen = 0, prev = null;
  const rows = store.news.map((n) => {
    const hide = !inWin(n) || ++seen > cap;
    const row = newsRow(store, n, { rep: !hide && prev === n.published, hide });
    if (!hide) prev = n.published;
    return row;
  }).join('\n');
  return `<section class="sec${total ? '' : ' filtered'}" id="s-news" data-watch-sec data-from="${esc(from)}" data-to="${esc(to)}" data-cap="${cap}">
    <h2>${esc(watch.map((w) => w.name).join(', '))} in the news<span data-watch-count>${total}</span></h2>
    ${rows}
    <button type="button" class="linkish more-news" data-filter="watch:${esc(watch[0].slug)}" data-watch-more${total > cap ? '' : ' hidden'}>Show all ${total} →</button>
  </section>`;
}

// Time period: one dropdown, shown with the other filters. It filters rows by the date in their margin.
// all: what the unfiltered choice covers. A digest passes its own date range, since "Any time" would be untrue there.
export function timeSelect({ all = 'Any time' } = {}) {
  const opts = [['', all], ['7', 'This week'], ['30', '30 days'], ['90', '90 days'], ['year', 'This year'], ['custom', 'Custom…']];
  return `<label class="time-pick">When<select data-time-select>${opts.map(([v, label]) => `<option value="${v}"${v ? '' : ` data-all="${esc(label)}"`}>${esc(label)}</option>`).join('')}</select></label>`;
}

// What the dropdown needs below it: custom dates, and a line saying what the chosen period covers.
// link: on a digest, which only holds that day's changes, also point to the full bill list for the period.
export function timeExtras({ link = false } = {}) {
  return `<div class="time-custom" data-time-custom hidden><label>From<input type="date" data-time-from></label><label>To<input type="date" data-time-to></label></div>
    <p class="time-note" data-time-note hidden><span></span>${link ? '<a href="/bills" data-time-link>Every bill active in this period →</a>' : ''}</p>`;
}

export const countTopics = (items, get = (x) => x.topics) =>
  items.reduce((acc, it) => { for (const t of get(it)) acc[t] = (acc[t] || 0) + 1; return acc; }, {});

// ---------- US tile map ----------
// A square per state on a 12 x 8 grid, laid out roughly geographically.
const TILES = {
  AK: [0, 0], ME: [11, 0],
  VT: [10, 1], NH: [11, 1],
  WA: [1, 2], ID: [2, 2], MT: [3, 2], ND: [4, 2], MN: [5, 2], IL: [6, 2], WI: [7, 2], MI: [8, 2], NY: [9, 2], RI: [10, 2], MA: [11, 2],
  OR: [1, 3], NV: [2, 3], WY: [3, 3], SD: [4, 3], IA: [5, 3], IN: [6, 3], OH: [7, 3], PA: [8, 3], NJ: [9, 3], CT: [10, 3],
  CA: [1, 4], UT: [2, 4], CO: [3, 4], NE: [4, 4], MO: [5, 4], KY: [6, 4], WV: [7, 4], VA: [8, 4], MD: [9, 4], DE: [10, 4],
  AZ: [2, 5], NM: [3, 5], KS: [4, 5], AR: [5, 5], TN: [6, 5], NC: [7, 5], SC: [8, 5], DC: [9, 5],
  OK: [4, 6], LA: [5, 6], MS: [6, 6], AL: [7, 6], GA: [8, 6],
  HI: [0, 7], TX: [4, 7], FL: [9, 7],
};

// info(code) -> { cls, label, href?, filter?, attrs? } describes each tile.
export function tileMap(info, { label }) {
  return `<div class="tilemap" role="group" aria-label="${esc(label)}">
    ${Object.entries(TILES).map(([code, [x, y]]) => {
      const t = info(code) || {};
      const pos = `style="grid-column:${x + 1};grid-row:${y + 1}${t.bg ? `;--tile:${t.bg}` : ''}"`;
      const common = `class="tile ${esc(t.cls || '')}" ${pos} title="${esc(t.label || stateName(code))}" ${t.attrs || ''}`;
      return t.filter
        ? `<button type="button" ${common} data-state-filter="${code}" aria-pressed="false">${code}</button>`
        : `<a ${common} href="${esc(t.href || `/state/${code.toLowerCase()}`)}">${code}</a>`;
    }).join('')}
  </div>`;
}

// ---------- day strip: recent days as bars, tallest = busiest ----------
export function dayStrip(store, current, span = 35) {
  const byDate = new Map(store.days.map((d) => [d.date, d.main.length]));
  const end = store.days.at(-1)?.date || store.today;
  const max = Math.max(1, ...store.days.map((d) => d.main.length));
  const cells = [];
  for (let i = span - 1; i >= 0; i--) {
    const date = addDays(end, -i);
    const n = byDate.get(date);
    const h = n === undefined ? 0 : Math.max(10, Math.round((n / max) * 100));
    const monday = new Date(`${date}T12:00:00Z`).getUTCDay() === 1;
    const tip = `${fmtDate(date, 'weekday')}${n === undefined ? '' : `: ${plural(n, 'change')}`}`;
    cells.push(n === undefined
      ? `<span class="bar none${monday ? ' wk' : ''}" title="${esc(tip)}"><i></i></span>`
      : `<a class="bar${date === current ? ' now' : ''}${monday ? ' wk' : ''}${n ? '' : ' zero'}" href="/d/${date}" title="${esc(tip)}"${date === current ? ' aria-current="date"' : ''}><i style="--h:${h}%"></i><span class="vh">${esc(tip)}</span></a>`);
  }
  return `<nav class="strip" aria-label="Recent days">${cells.join('')}</nav>`;
}

export { link };
