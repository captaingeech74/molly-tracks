// Lists bills that need an AI summary written or refreshed, as compact JSON on stdout.
// Used by the daily summaries task (see SUMMARIES.md).
//   node scripts/pending-summaries.mjs [limit=40]
import { DATA, join, loadConfig, readJson, listJson, todayIn, addDays, statusInfo, truncate } from './lib/util.mjs';

const limit = Number(process.argv[2]) || 40;
const config = await loadConfig();
const today = todayIn(config.site.timezone);

// Bills that appeared in a digest in the last three days come first.
const recent = new Map();
for (const f of (await listJson(join(DATA, 'events'))).filter((f) => f.slice(0, 10) >= addDays(today, -3))) {
  for (const e of (await readJson(join(DATA, 'events', f)))?.events || []) recent.set(e.billId, f.slice(0, 10));
}

const pending = [];
for (const f of await listJson(join(DATA, 'bills'))) {
  const b = await readJson(join(DATA, 'bills', f));
  const s = await readJson(join(DATA, 'summaries', f));
  if (s && s.hash === b.hash) continue; // already summarised at this version
  if (s && s.relevant === false && !recent.has(b.id)) continue; // judged off-topic; only revisit if it moves
  const text = [...b.texts].reverse().find((t) => t.stateUrl || t.url);
  pending.push({
    id: b.id,
    file: `data/summaries/${b.id}.json`,
    hash: b.hash,
    inDigest: recent.get(b.id) || null,
    state: b.state,
    number: b.number,
    title: b.title,
    description: truncate(b.description, 1500),
    status: statusInfo(b.status).label,
    topics: b.topics,
    match: b.match,
    committee: b.committee,
    lastActions: b.history.slice(-5),
    officialPage: b.stateUrl,
    textUrl: text ? text.stateUrl || text.url : '',
    previous: s ? { summary: s.summary, why: s.why, relevant: s.relevant } : null,
  });
}

pending.sort((a, b) =>
  (b.inDigest || '').localeCompare(a.inDigest || '')
  || (a.match === 'strong' ? 0 : 1) - (b.match === 'strong' ? 0 : 1)
  || (b.lastActions.at(-1)?.date || '').localeCompare(a.lastActions.at(-1)?.date || ''));

console.log(JSON.stringify({ today, topics: config.topics.map((t) => ({ slug: t.slug, name: t.long, blurb: t.blurb })), total: pending.length, bills: pending.slice(0, limit) }, null, 2));
