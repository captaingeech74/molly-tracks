// Turns raw LegiScan bills into normalized snapshots, assigns topics, and diffs
// two snapshots of the same bill into a single ranked digest event.
import { SECTION_RANK, daysBetween, isYmd, truncate } from './util.mjs';

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const ymd = (s) => (isYmd(s) && s !== '0000-00-00' ? s : '');

// ---------- normalize ----------

export function normalizeBill(raw) {
  const history = (raw.history || [])
    .map((h) => ({ date: ymd(h.date), action: clean(h.action), chamber: clean(h.chamber), major: Number(h.importance) === 1 }))
    .filter((h) => h.action);
  const texts = (raw.texts || []).map((t) => ({
    docId: Number(t.doc_id), date: ymd(t.date), type: clean(t.type), url: t.url || '', stateUrl: t.state_link || '',
  }));
  const calendar = (raw.calendar || [])
    .map((c) => ({ date: ymd(c.date), time: clean(c.time), type: clean(c.type), location: clean(c.location), description: clean(c.description) }))
    .filter((c) => c.date);
  const sponsors = (raw.sponsors || []).map((s) => ({
    name: clean(s.name), party: clean(s.party), role: clean(s.role), primary: Number(s.sponsor_type_id) === 1,
  }));
  const votes = (raw.votes || []).map((v) => ({
    date: ymd(v.date), desc: clean(v.desc), yea: Number(v.yea) || 0, nay: Number(v.nay) || 0,
    passed: Number(v.passed) === 1, chamber: clean(v.chamber), url: v.url || '',
  }));
  const session = raw.session || {};
  return {
    id: Number(raw.bill_id),
    hash: raw.change_hash || '',
    state: clean(raw.state).toUpperCase(),
    number: clean(raw.bill_number),
    title: clean(raw.title),
    description: clean(raw.description),
    url: raw.url || '',
    stateUrl: raw.state_link || '',
    session: {
      id: Number(session.session_id) || 0,
      name: clean(session.session_name || session.session_title),
      yearStart: Number(session.year_start) || 0,
      yearEnd: Number(session.year_end) || 0,
      sineDie: Number(session.sine_die) === 1,
    },
    status: Number(raw.status) || 0,
    statusDate: ymd(raw.status_date),
    body: clean(raw.body),
    currentBody: clean(raw.current_body),
    committee: clean(raw.committee?.name),
    history,
    texts,
    calendar,
    sponsors: sponsors.slice(0, 12),
    sponsorCount: sponsors.length,
    votes,
  };
}

// ---------- topics ----------

export function compileTopics(config) {
  return config.topics.map((t) => ({ slug: t.slug, strong: t.strong.map((r) => new RegExp(r, 'i')) }));
}

// Topics come from two signals: which searches returned the bill (full-text hit)
// and whether the title/description itself names the topic ("strong").
export function classifyTopics(bill, searchTopics, compiled) {
  const text = `${bill.title}. ${bill.description}`;
  const strong = compiled.filter((t) => t.strong.some((re) => re.test(text))).map((t) => t.slug);
  if (strong.length) return { topics: strong, match: 'strong' };
  return { topics: [...new Set(searchTopics)], match: 'weak' };
}

// ---------- action language ----------

const ACTION_RULES = [
  ['enacted', /veto (was )?overridd?en|overr(ide|ode)[^.]*veto/],
  ['enacted', /\bveto/],
  ['enacted', /signed by (the )?gov|approved by (the )?gov|governor (signed|approved)|signed into law|became law|becomes law|chaptered|chapter (no\.? ?)?\d|public act|act no\.? ?\d|assigned (act|chapter|public)|enacted into law|law without (the )?(governor'?s? )?signature/],
  ['failed', /fail|died|dead\b|indefinitely postponed|postponed indefinitely|withdrawn|defeated|stricken|laid on (the )?table|tabled|inexpedient to legislate|lost\b|rejected|do not pass|unfavorable/],
  ['advanced', /sent to (the )?gov|transmitted to (the )?gov|presented to (the )?gov|delivered to (the )?gov|to (the )?governor|enrolled|passed|final (reading|passage)|third reading[^.]*(adopt|approv)|adopted|concurr/],
  ['advanced', /do pass|reported (favorabl|out|with|as|do pass|from)|favorable|recommend[^.]*pass|ought to pass|report[^.]*adopt|committee report|voted out/],
  ['hearings', /hearing|scheduled|set for|placed on[^.]*(calendar|agenda)|work session|on agenda|calendar/],
  ['hearings', /amend|substitute/],
  ['introduced', /introduc|pre-?filed|filed\b|first reading|read (the )?first|read first time|numbered|read and referred/],
  ['other', /referred|assigned to|re-?referred/],
];

export function classifyAction(action) {
  const text = clean(action).toLowerCase();
  for (const [kind, re] of ACTION_RULES) if (re.test(text)) return kind;
  return 'other';
}

const better = (a, b) => (SECTION_RANK[a] <= SECTION_RANK[b] ? a : b);

// ---------- diff ----------

const actionKey = (h) => `${h.date}|${h.action.toLowerCase()}`;

// Returns one event for the bill, or null when nothing reportable changed.
// prev === null means the bill is new to the tracker.
export function diffBill(prev, next, { today, introducedWindowDays = 30 }) {
  let actions = [];
  let kind = 'other';
  let isNew = false;

  if (!prev) {
    isNew = true;
    const first = next.history.find((h) => h.date)?.date || next.statusDate;
    const recent = first && daysBetween(first, today) <= introducedWindowDays;
    actions = next.history.slice(-3);
    kind = recent ? 'introduced' : 'other';
  } else {
    const seen = new Set(prev.history.map(actionKey));
    actions = next.history.filter((h) => !seen.has(actionKey(h)));
    for (const a of actions) kind = better(kind, a.major && classifyAction(a.action) === 'other' ? 'hearings' : classifyAction(a.action));
  }

  // Status transitions are authoritative and override language guesses.
  const statusFrom = prev ? prev.status : null;
  const statusChanged = prev && prev.status !== next.status;
  if (statusChanged || isNew) {
    if (next.status === 4 || next.status === 5) kind = better(kind, 'enacted');
    else if (statusChanged && (next.status === 2 || next.status === 3)) kind = better(kind, 'advanced');
    else if (statusChanged && next.status === 6) kind = better(kind, 'failed');
  }

  const prevDocs = new Set((prev?.texts || []).map((t) => t.docId));
  const newTexts = prev ? next.texts.filter((t) => !prevDocs.has(t.docId)) : [];
  if (newTexts.length) kind = better(kind, 'hearings');

  const calKey = (c) => `${c.date}|${c.time}|${c.description.toLowerCase()}`;
  const prevCal = new Set((prev?.calendar || []).map(calKey));
  const hearings = next.calendar.filter((c) => c.date >= today && (!prev || !prevCal.has(calKey(c))));
  if (hearings.length) kind = better(kind, 'hearings');

  if (prev && !actions.length && !statusChanged && !newTexts.length && !hearings.length) return null;

  // Headline: the most significant new action, most recent first.
  const ranked = [...actions].reverse().sort((a, b) => SECTION_RANK[classifyAction(a.action)] - SECTION_RANK[classifyAction(b.action)]);
  let headline = ranked[0]?.action || '';
  if (!headline && hearings.length) headline = `Hearing scheduled${hearings[0].description ? `: ${hearings[0].description}` : ''}`;
  if (!headline && newTexts.length) headline = `New text version: ${newTexts[newTexts.length - 1].type || 'updated'}`;
  if (!headline && statusChanged) headline = 'Status changed';
  if (isNew && kind === 'other') headline = `Now tracked. Last action: ${headline || 'none recorded'}`;

  return {
    billId: next.id,
    state: next.state,
    number: next.number,
    title: next.title,
    topics: next.topics,
    match: next.match,
    kind,
    isNew,
    headline: truncate(headline, 180),
    actionDate: ranked[0]?.date || actions.at(-1)?.date || next.statusDate || '',
    actions: actions.slice(-8),
    statusFrom,
    statusTo: next.status,
    newTexts,
    hearings,
  };
}

// Merge a second event for the same bill on the same digest day into the first.
export function mergeEvents(a, b) {
  const seen = new Set(a.actions.map(actionKey));
  const actions = [...a.actions, ...b.actions.filter((h) => !seen.has(actionKey(h)))];
  const kind = better(a.kind, b.kind);
  const lead = SECTION_RANK[b.kind] <= SECTION_RANK[a.kind] ? b : a;
  const docs = new Set(a.newTexts.map((t) => t.docId));
  return {
    ...a,
    ...{ title: b.title, topics: b.topics, match: b.match },
    kind,
    isNew: a.isNew || b.isNew,
    headline: lead.headline,
    actionDate: lead.actionDate,
    actions: actions.slice(-8),
    statusTo: b.statusTo,
    newTexts: [...a.newTexts, ...b.newTexts.filter((t) => !docs.has(t.docId))],
    hearings: [...a.hearings, ...b.hearings.filter((h) => !a.hearings.some((x) => x.date === h.date && x.description === h.description))],
  };
}
