// One-off: after the first backfill, build a starter digest from what each bill did in the
// last two weeks, so day one shows real recent activity instead of an empty page.
// Uses only stored data (no API calls).   node scripts/seed-baseline.mjs [days=14]
import { DATA, join, loadConfig, readJson, writeJson, listJson, todayIn, addDays, SECTION_RANK } from './lib/util.mjs';
import { diffBill } from './lib/classify.mjs';

const days = Number(process.argv[2]) || 14;
const config = await loadConfig();
const today = todayIn(config.site.timezone);
const cutoff = addDays(today, -days);
const index = await readJson(join(DATA, 'index.json'));
if (!index?.baselineDone) { console.error('Backfill is not finished yet.'); process.exit(1); }

const events = [];
for (const f of await listJson(join(DATA, 'bills'))) {
  const bill = await readJson(join(DATA, 'bills', f));
  const older = bill.history.filter((h) => h.date && h.date < cutoff);
  if (older.length === bill.history.length && !bill.calendar.some((c) => c.date >= today)) continue;
  // The bill as it stood before the window; null if its whole history is inside the window.
  const prev = older.length ? { ...bill, history: older, texts: bill.texts.filter((t) => t.date && t.date < cutoff), calendar: [] } : null;
  const event = diffBill(prev, bill, { today, introducedWindowDays: days });
  if (event) events.push(event);
}
events.sort((a, b) => SECTION_RANK[a.kind] - SECTION_RANK[b.kind] || a.state.localeCompare(b.state) || a.number.localeCompare(b.number, 'en', { numeric: true }));
await writeJson(join(DATA, 'events', `${today}.json`), { date: today, generatedAt: new Date().toISOString(), baselineDays: days, events });
console.log(`Starter digest for ${today}: ${events.length} bills with activity since ${cutoff}.`);
