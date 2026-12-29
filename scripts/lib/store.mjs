// Loads everything under data/ into one in-memory model for the site and email builders.
import { DATA, join, listJson, readJson, statusInfo, addDays, truncate, SECTIONS, SECTION_RANK } from './util.mjs';
import { compileTopics, classifyTopics } from './classify.mjs';

// "HB0450" -> "HB 450", "H0211" -> "H 211"
const prettyNumber = (n) => String(n || '').replace(/^([A-Za-z]+)[\s.-]*0*(\d)/, '$1 $2');
const CHAMBERS = { H: 'House', S: 'Senate', A: 'Assembly', J: 'Joint', C: 'Council' };
const chamberName = (c) => CHAMBERS[c] || c || '';

export async function loadStore(config, today) {
  const topicMap = new Map(config.topics.map((t) => [t.slug, t]));
  const compiled = compileTopics(config);
  const status = await readJson(join(DATA, 'status.json'));
  const index = (await readJson(join(DATA, 'index.json'))) || { baselineDone: false, bills: {} };

  // Optional AI-written layer: data/summaries/<billId>.json
  //   { summary, why, relevant (true|false|null), topics? }
  const summaries = new Map();
  for (const f of await listJson(join(DATA, 'summaries'))) {
    const s = await readJson(join(DATA, 'summaries', f));
    if (s) summaries.set(Number(f.replace('.json', '')), s);
  }

  const bills = new Map();
  for (const f of await listJson(join(DATA, 'bills'))) {
    const b = await readJson(join(DATA, 'bills', f));
    if (!b?.id) continue;
    const s = summaries.get(b.id) || {};
    // Topic rules are applied here, not frozen at fetch time, so a rule change covers every bill.
    Object.assign(b, classifyTopics(b, b.searchTopics || b.topics || [], compiled));
    b.number = prettyNumber(b.number);
    // Some states title every bill "AN ACT to amend ..."; their description is the readable caption.
    if (/^an act to amend\b/i.test(b.title) && b.description && b.description.length > 20) b.title = truncate(b.description, 200);
    for (const h of b.history) h.chamber = chamberName(h.chamber);
    for (const v of b.votes) v.chamber = chamberName(v.chamber);
    b.summary = s.summary || '';
    b.why = s.why || '';
    if (Array.isArray(s.topics) && s.topics.length) b.topics = s.topics.filter((t) => topicMap.has(t));
    b.topics = (b.topics || []).filter((t) => topicMap.has(t));
    // hidden: reviewed and judged off-topic. confirmed: title match, or reviewed and judged on-topic.
    b.hidden = s.relevant === false;
    b.confirmed = !b.hidden && (b.match === 'strong' || s.relevant === true);
    b.info = statusInfo(b.status);
    // A bill that had not passed when its session adjourned for good is dead, whatever its last status.
    if (b.session.sineDie && b.status <= 2) b.info = { ...b.info, label: 'Died when session ended', open: false, died: true };
    b.lastAction = b.history.at(-1) || null;
    bills.set(b.id, b);
  }

  // Stable, readable URLs: ca-sb362-2025 (bill number + session start year).
  const taken = new Set();
  for (const b of [...bills.values()].sort((a, c) => a.id - c.id)) {
    let slug = `${b.state}-${b.number}`.toLowerCase().replace(/[^a-z0-9-]+/g, '') + `-${b.session.yearStart || b.id}`;
    if (taken.has(slug)) slug += `-${b.id}`;
    taken.add(slug);
    b.slug = slug;
    b.path = `/bill/${slug}`;
  }

  // Days: one file per run day.
  const days = [];
  for (const f of await listJson(join(DATA, 'events'))) {
    const day = await readJson(join(DATA, 'events', f));
    if (!day?.date) continue;
    const digest = (await readJson(join(DATA, 'digests', f))) || {};
    const events = (day.events || [])
      .map((e) => ({ ...e, bill: bills.get(e.billId) }))
      .filter((e) => e.bill && !e.bill.hidden)
      .map((e) => ({ ...e, day: day.date, number: e.bill.number, title: e.bill.title, topics: e.bill.topics, confirmed: e.bill.confirmed }))
      .sort((a, b) => SECTION_RANK[a.kind] - SECTION_RANK[b.kind] || (b.actionDate || '').localeCompare(a.actionDate || '') || a.state.localeCompare(b.state) || a.number.localeCompare(b.number, 'en', { numeric: true }));
    days.push({
      date: day.date,
      generatedAt: day.generatedAt,
      lede: digest.lede || '',
      events,
      main: events.filter((e) => e.confirmed),
      related: events.filter((e) => !e.confirmed),
      baseline: index.baselineFinished === day.date,
    });
  }
  days.sort((a, b) => a.date.localeCompare(b.date));

  const visible = [...bills.values()].filter((b) => !b.hidden);
  const confirmed = visible.filter((b) => b.confirmed);

  // Hearings in the coming weeks, across every confirmed bill.
  const until = addDays(today, config.limits.upcomingWindowDays);
  const upcoming = confirmed
    .flatMap((b) => b.calendar.filter((c) => c.date >= today && c.date <= until).map((c) => ({ ...c, bill: b })))
    .sort((a, b) => a.date.localeCompare(b.date) || a.bill.state.localeCompare(b.bill.state));

  // News watch: articles the daily task found about a watched subject (config.watch), newest first.
  // "Fresh" ones were found in the last week and published in the last month; they raise the alert.
  const watchMap = new Map((config.watch || []).map((w) => [w.slug, w]));
  const news = ((await readJson(join(DATA, 'news.json')))?.items || [])
    .filter((n) => watchMap.has(n.watch))
    .sort((a, b) => b.published.localeCompare(a.published) || a.title.localeCompare(b.title));
  const freshNews = news.filter((n) => n.found >= addDays(today, -7) && n.published >= addDays(today, -30));

  return { config, topicMap, status, index, bills, visible, confirmed, days, upcoming, today, news, freshNews, watchMap };
}

// The dates a set of events actually happened on: { from, to }, or null when there are none.
// Prefiled bills can carry a future date (the day their session opens), so the window stops at cap when it can.
export function windowOf(events, cap) {
  const dates = events.map((e) => e.actionDate).filter(Boolean).sort();
  const past = dates.filter((d) => d <= cap);
  const use = past.length ? past : dates;
  return use.length ? { from: use[0], to: use.at(-1) } : null;
}

export function sectionsOf(events) {
  return SECTIONS.map((s) => ({ ...s, items: events.filter((e) => e.kind === s.key) })).filter((s) => s.items.length);
}

export function countsLine(events) {
  return sectionsOf(events).map((s) => `${s.items.length} ${s.one}`);
}
