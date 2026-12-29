// Validates everything under data/summaries and data/digests. Exits 1 on any problem,
// so a malformed file is never committed. Used by the daily summaries task.
import { DATA, join, loadConfig, readJson, listJson, isYmd, existsSync } from './lib/util.mjs';

const config = await loadConfig();
const slugs = new Set(config.topics.map((t) => t.slug));
const problems = [];
const words = (s) => String(s).trim().split(/\s+/).filter(Boolean).length;
const plain = (s) => typeof s === 'string' && !/[<>]|\*\*|^#|\]\(|https?:\/\//m.test(s);

for (const f of await listJson(join(DATA, 'summaries'))) {
  const where = `data/summaries/${f}`;
  let s;
  try { s = await readJson(join(DATA, 'summaries', f)); } catch (err) { problems.push(`${where}: ${err.message}`); continue; }
  const id = f.replace('.json', '');
  if (!existsSync(join(DATA, 'bills', f))) problems.push(`${where}: no bill ${id} exists`);
  if (typeof s.relevant !== 'boolean') problems.push(`${where}: "relevant" must be true or false`);
  if (typeof s.hash !== 'string' || !s.hash) problems.push(`${where}: "hash" must be the bill's hash`);
  if (s.relevant) {
    if (!plain(s.summary) || words(s.summary) < 8 || words(s.summary) > 70) problems.push(`${where}: "summary" must be 8-70 words of plain text`);
    if (!plain(s.why) || words(s.why) < 8 || words(s.why) > 60) problems.push(`${where}: "why" must be 8-60 words of plain text`);
    if (!Array.isArray(s.topics) || !s.topics.length || s.topics.some((t) => !slugs.has(t))) problems.push(`${where}: "topics" must list one or more of ${[...slugs].join(', ')}`);
  }
  const extra = Object.keys(s).filter((k) => !['summary', 'why', 'relevant', 'topics', 'hash', 'updatedAt'].includes(k));
  if (extra.length) problems.push(`${where}: unexpected fields ${extra.join(', ')}`);
}

for (const f of await listJson(join(DATA, 'digests'))) {
  const where = `data/digests/${f}`;
  let d;
  try { d = await readJson(join(DATA, 'digests', f)); } catch (err) { problems.push(`${where}: ${err.message}`); continue; }
  if (!isYmd(f.replace('.json', ''))) problems.push(`${where}: file name must be a date`);
  if (!plain(d.title) || words(d.title) < 2 || words(d.title) > 10) problems.push(`${where}: "title" must be 2-10 words of plain text`);
  if (!plain(d.lede) || words(d.lede) < 5 || words(d.lede) > 40) problems.push(`${where}: "lede" must be 5-40 words of plain text`);
}

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('Summaries and digests are valid.');
