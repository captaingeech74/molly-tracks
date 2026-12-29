// Daily pipeline: search LegiScan for the tracked topics, fetch bills that are new
// or changed, diff them against the stored snapshot, and write the day's events.
//
//   node scripts/fetch.mjs            normal run
//   MAX_FETCH=50 node scripts/fetch.mjs   cap bill fetches for a test run
import { LegiScan } from './lib/legiscan.mjs';
import { normalizeBill, compileTopics, classifyTopics, diffBill, mergeEvents } from './lib/classify.mjs';
import { DATA, join, loadConfig, readJson, writeJson, todayIn, SECTION_RANK } from './lib/util.mjs';

const config = await loadConfig();
const tz = config.site.timezone;
const today = todayIn(tz);
const month = today.slice(0, 7);
const limits = config.limits;

const indexPath = join(DATA, 'index.json');
const statusPath = join(DATA, 'status.json');
const eventsPath = join(DATA, 'events', `${today}.json`);

const index = (await readJson(indexPath)) || { baselineDone: false, baselineStarted: today, bills: {} };
const prevStatus = (await readJson(statusPath)) || {};
const usage = prevStatus.usage?.month === month ? prevStatus.usage : { month, queries: 0 };

const status = {
  ok: false,
  date: today,
  startedAt: new Date().toISOString(),
  usage,
  queriesRun: 0,
  searchHits: 0,
  fetched: 0,
  pending: 0,
  events: 0,
  errors: [],
};

async function finish(code) {
  status.finishedAt = new Date().toISOString();
  status.billsTracked = Object.keys(index.bills).length;
  status.statesCovered = new Set(Object.values(index.bills).map((b) => b.state)).size;
  status.baselineDone = index.baselineDone;
  if (status.ok) status.lastSuccess = status.finishedAt;
  else status.lastSuccess = prevStatus.lastSuccess || null;
  await writeJson(statusPath, status);
  console.log(JSON.stringify({ ...status, errors: status.errors.slice(0, 10) }, null, 2));
  process.exit(code);
}

const key = process.env.LEGISCAN_API_KEY;
if (!key) {
  console.error('LEGISCAN_API_KEY is not set. Add it as a GitHub Actions secret.');
  process.exit(1); // leave status.json untouched: nothing was checked
}

const budgetLeft = () => limits.monthlyQueryBudget - usage.queries;
if (budgetLeft() < 100) {
  status.errors.push(`Monthly LegiScan query budget nearly used (${usage.queries}/${limits.monthlyQueryBudget}); skipped.`);
  await finish(1);
}

const api = new LegiScan(key);
const spend = () => { usage.queries += api.count - status.queriesRun; status.queriesRun = api.count; };

// ---------- 1. search ----------
// year=2 is LegiScan's "current sessions". Late in the year we also search next
// year explicitly so prefiled bills for the coming session are picked up.
const y = Number(today.slice(0, 4));
const m = Number(today.slice(5, 7));
const years = m >= 10 ? [2, y + 1] : [2];

const found = new Map(); // bill_id -> { hash, relevance, topics:Set }
for (const topic of config.topics) {
  for (const query of topic.queries) {
    for (const year of years) {
      try {
        const rows = (await api.searchRaw({ query, year }))
          .filter((r) => r.relevance >= limits.minRelevance)
          .sort((a, b) => b.relevance - a.relevance)
          .slice(0, limits.maxResultsPerQuery);
        for (const r of rows) {
          const hit = found.get(r.bill_id) || { hash: r.change_hash, relevance: 0, topics: new Set() };
          hit.hash = r.change_hash || hit.hash;
          hit.relevance = Math.max(hit.relevance, r.relevance);
          hit.topics.add(topic.slug);
          found.set(r.bill_id, hit);
        }
        console.log(`search [${topic.slug}] year=${year} ${query} -> ${rows.length}`);
      } catch (err) {
        status.errors.push(`search "${query}" (${year}): ${err.message}`);
        console.error(`search failed: ${query} (${year}): ${err.message}`);
      }
      spend();
    }
  }
}
status.searchHits = found.size;

// A run where every search failed tells us nothing; fail loudly rather than
// publishing an empty "no changes" day.
const totalSearches = config.topics.reduce((n, t) => n + t.queries.length, 0) * years.length;
if (status.errors.length >= totalSearches) await finish(1);

// ---------- 2. decide what to fetch ----------
const changed = [];
const fresh = [];
for (const [id, hit] of found) {
  const known = index.bills[id];
  if (!known) fresh.push({ id, ...hit });
  else if (known.hash !== hit.hash) changed.push({ id, ...hit });
  else known.lastSeen = today;
}
fresh.sort((a, b) => b.relevance - a.relevance);

const cap = Math.max(0, Math.min(Number(process.env.MAX_FETCH) || limits.maxBillFetchesPerRun, budgetLeft() - 50));
const queue = [...changed, ...fresh].slice(0, cap);
status.pending = changed.length + fresh.length - queue.length;
console.log(`found ${found.size} bills: ${changed.length} changed, ${fresh.length} new, fetching ${queue.length}, deferring ${status.pending}`);

// ---------- 3. fetch, classify, diff ----------
const compiled = compileTopics(config);
const baseline = !index.baselineDone;
const events = new Map(((await readJson(eventsPath))?.events || []).map((e) => [e.billId, e]));

for (const item of queue) {
  try {
    const bill = normalizeBill(await api.getBill(item.id));
    const prev = await readJson(join(DATA, 'bills', `${bill.id}.json`));
    const { topics, match } = classifyTopics(bill, [...item.topics], compiled);
    bill.searchTopics = [...item.topics];
    bill.topics = topics;
    bill.match = match;
    bill.relevance = item.relevance;
    bill.firstSeen = prev?.firstSeen || today;
    bill.updated = today;
    // The search hash is what we compare against next time.
    bill.hash = item.hash || bill.hash;

    // During the first backfill, bills new to the tracker are baseline, not news.
    if (prev || !baseline) {
      const event = diffBill(prev, bill, { today, introducedWindowDays: limits.introducedWindowDays });
      if (event) events.set(bill.id, events.has(bill.id) ? mergeEvents(events.get(bill.id), event) : event);
    }

    await writeJson(join(DATA, 'bills', `${bill.id}.json`), bill);
    index.bills[bill.id] = {
      hash: bill.hash, state: bill.state, number: bill.number, status: bill.status,
      topics, match, firstSeen: bill.firstSeen, lastSeen: today,
    };
    status.fetched++;
  } catch (err) {
    status.errors.push(`bill ${item.id}: ${err.message}`);
    console.error(`bill ${item.id} failed: ${err.message}`);
  }
  spend();
}

// The backfill is complete once a run leaves nothing new waiting.
if (baseline && status.pending === 0 && status.fetched > 0 || (baseline && fresh.length === 0 && found.size > 0)) {
  index.baselineDone = true;
  index.baselineFinished = today;
}

// ---------- 4. write ----------
const list = [...events.values()].sort(
  (a, b) => SECTION_RANK[a.kind] - SECTION_RANK[b.kind] || a.state.localeCompare(b.state) || a.number.localeCompare(b.number, 'en', { numeric: true }),
);
status.events = list.length;
// Always write the day's file once the baseline exists, so a quiet day shows as
// "checked, nothing changed" rather than as a missing day.
if (index.baselineDone || list.length) await writeJson(eventsPath, { date: today, generatedAt: new Date().toISOString(), events: list });
await writeJson(indexPath, index);

status.ok = status.errors.length <= Math.max(3, queue.length * 0.1);
await finish(status.ok ? 0 : 1);
