// Page layout and reusable components. Everything interpolated goes through esc().
import { esc, fmtDate, truncate, safeUrl, STATES, STAGES, plural } from './util.mjs';

export const stateName = (code) => STATES[code] || code;

const link = (href, label, cls = '') => {
  const url = safeUrl(href);
  return url ? `<a${cls ? ` class="${cls}"` : ''} href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)} <span aria-hidden="true">↗</span></a>` : '';
};

export function layout(store, { title, description, path, active = '', body, head = '' }) {
  const { site } = store.config;
  const full = title ? `${title} · ${site.name}` : `${site.name}: ${site.tagline}`;
  const nav = [
    ['/', 'Today', 'today'],
    ['/bills', 'Bills', 'bills'],
    ['/states', 'States', 'states'],
    ['/upcoming', 'Upcoming', 'upcoming'],
    ['/archive', 'Archive', 'archive'],
  ];
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(full)}</title>
<meta name="description" content="${esc(description || site.tagline)}">
<meta property="og:title" content="${esc(full)}">
<meta property="og:description" content="${esc(description || site.tagline)}">
<meta property="og:type" content="website">
<link rel="canonical" href="${esc(site.url + (path === '/' ? '' : path))}">
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&family=Geist+Mono:wght@400;500&family=Instrument+Serif:ital@0;1&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/styles.css">
<script>try{var t=localStorage.getItem('theme');if(t)document.documentElement.dataset.theme=t}catch(e){}</script>
<script type="speculationrules">{"prerender":[{"where":{"href_matches":"/*"},"eagerness":"moderate"}]}</script>
${head}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top">
  <div class="top-in">
    <a class="brand" href="/" aria-label="${esc(site.name)} home"><span class="mark" aria-hidden="true"></span>${esc(site.name)}</a>
    <nav aria-label="Main">
      ${nav.map(([href, label, key]) => `<a href="${href}"${key === active ? ' aria-current="page"' : ''}>${label}</a>`).join('\n      ')}
    </nav>
    <div class="tools">
      <button class="search-btn" type="button" data-open-search aria-label="Search bills"><span>Search</span><kbd>⌘K</kbd></button>
      <button class="icon-btn" type="button" data-theme-toggle aria-label="Switch between light and dark"><span class="theme-ico" aria-hidden="true"></span></button>
    </div>
  </div>
</header>
<main id="main">
${body}
</main>
<footer class="foot">
  <p>${footStatus(store)}</p>
  <p>Legislative data from <a href="https://legiscan.com" target="_blank" rel="noopener noreferrer">LegiScan</a>, licensed CC BY 4.0. Summaries are automated and may contain errors: follow the source link before relying on anything here. Not legal advice. <a href="/about">How this works</a></p>
</footer>
<dialog class="palette" aria-label="Search">
  <input type="search" placeholder="Search bills, states, topics…" autocomplete="off" spellcheck="false" aria-label="Search">
  <ul role="listbox"></ul>
  <p class="palette-hint"><kbd>↑</kbd><kbd>↓</kbd> move <kbd>↵</kbd> open <kbd>esc</kbd> close</p>
</dialog>
<script src="/assets/app.js" defer></script>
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
  const health = s.ok ? '' : ' <strong class="warn">The most recent run had errors, so today may be incomplete.</strong>';
  return `Last checked ${esc(stamp)} · ${plural(store.confirmed.length, 'bill')} tracked across ${plural(new Set(store.confirmed.map((b) => b.state)).size, 'state')}.${health}`;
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

export function progress(bill) {
  const { stage, label } = bill.info;
  const dead = bill.status === 5 || bill.status === 6;
  return `<div class="progress${dead ? ' dead' : ''}" role="img" aria-label="Status: ${esc(label)}">
    ${STAGES.map((name, i) => `<span class="${i <= stage ? 'on' : ''}" title="${esc(name)}"></span>`).join('')}
    <em>${esc(label)}</em>
  </div>`;
}

export function billLinks(bill, { history = true } = {}) {
  const text = [...bill.texts].reverse().find((t) => safeUrl(t.stateUrl) || safeUrl(t.url));
  return [
    link(bill.stateUrl, 'Official bill page'),
    text ? link(text.stateUrl || text.url, 'Bill text') : '',
    link(bill.url, 'LegiScan'),
    history ? `<a href="${esc(bill.path)}">Full history <span aria-hidden="true">→</span></a>` : '',
  ].filter(Boolean).join('');
}

const hearingLine = (h) =>
  [fmtDate(h.date, 'weekday'), h.time, h.description || h.type, h.location].filter(Boolean).map(esc).join(' · ');

// ---------- digest item ----------

export function eventItem(store, e) {
  const b = e.bill;
  const blurb = b.summary || (b.description && b.description.toLowerCase() !== b.title.toLowerCase() ? truncate(b.description, 520) : '');
  const next = b.calendar.filter((c) => c.date >= store.today).sort((x, y) => x.date.localeCompare(y.date))[0];
  return `<details class="item k-${esc(e.kind)}" data-topics="${esc(e.topics.join(' '))}" id="b${b.id}">
  <summary>
    <span class="st" title="${esc(stateName(b.state))}">${esc(b.state)}</span>
    <span class="main">
      <span class="ttl">${esc(truncate(b.title, 150))}</span>
      <span class="meta"><b>${esc(b.number)}</b> ${esc(e.headline)}${e.actionDate ? ` <time datetime="${esc(e.actionDate)}">${esc(fmtDate(e.actionDate, 'short'))}</time>` : ''}</span>
    </span>
    <span class="dots">${topicDots(store, e.topics)}</span>
  </summary>
  <div class="body">
    ${blurb ? `<p class="sum">${esc(blurb)}</p>` : ''}
    ${b.why ? `<p class="why"><b>Why it matters</b> ${esc(b.why)}</p>` : ''}
    ${e.actions.length ? `<ul class="acts">${[...e.actions].reverse().map((a) => `<li><time datetime="${esc(a.date)}">${esc(fmtDate(a.date, 'short'))}</time><span>${esc(a.action)}${a.chamber ? ` <i>${esc(a.chamber)}</i>` : ''}</span></li>`).join('')}</ul>` : ''}
    ${e.newTexts?.length ? `<p class="fact"><b>New text</b> ${e.newTexts.map((t) => link(t.stateUrl || t.url, t.type || 'Updated version') || esc(t.type)).join(', ')}</p>` : ''}
    ${next ? `<p class="fact"><b>Next</b> ${hearingLine(next)}</p>` : ''}
    <div class="row">${progress(b)}<span class="tags">${topicTags(store, e.topics)}</span></div>
    <p class="links">${billLinks(b)}</p>
  </div>
</details>`;
}

// ---------- bill row (lists) ----------

export function billRow(store, b) {
  const last = b.lastAction;
  return `<a class="brow" href="${esc(b.path)}" data-topics="${esc(b.topics.join(' '))}" data-state="${esc(b.state)}" data-open="${b.info.open ? 1 : 0}" data-status="${b.status}">
    <span class="st">${esc(b.state)}</span>
    <span class="main">
      <span class="ttl">${esc(truncate(b.title, 130))}</span>
      <span class="meta"><b>${esc(b.number)}</b> ${esc(b.info.label)}${last ? ` · ${esc(truncate(last.action, 80))} <time>${esc(fmtDate(last.date, 'short'))}</time>` : ''}</span>
    </span>
    <span class="dots">${topicDots(store, b.topics)}</span>
  </a>`;
}

export function hearingRow(store, h) {
  const b = h.bill;
  return `<a class="brow" href="${esc(b.path)}" data-topics="${esc(b.topics.join(' '))}">
    <span class="st">${esc(b.state)}</span>
    <span class="main">
      <span class="ttl">${esc(truncate(b.title, 120))}</span>
      <span class="meta"><b>${esc(b.number)}</b> ${hearingLine(h)}</span>
    </span>
    <span class="dots">${topicDots(store, b.topics)}</span>
  </a>`;
}

export function topicFilter(store, counts) {
  const chips = store.config.topics
    .filter((t) => counts[t.slug])
    .map((t) => `<button type="button" class="chip t-${esc(t.slug)}" data-filter="${esc(t.slug)}" aria-pressed="false"><i class="dot t-${esc(t.slug)}"></i>${esc(t.name)} <span>${counts[t.slug]}</span></button>`);
  if (chips.length < 2) return '';
  return `<div class="filters" role="group" aria-label="Filter by topic"><button type="button" class="chip" data-filter="" aria-pressed="true">All</button>${chips.join('')}</div>`;
}

export const countTopics = (items, get = (x) => x.topics) =>
  items.reduce((acc, it) => { for (const t of get(it)) acc[t] = (acc[t] || 0) + 1; return acc; }, {});

export { link };
