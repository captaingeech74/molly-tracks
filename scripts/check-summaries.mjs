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
  if (!plain(d.lede) || words(d.lede) < 5 || words(d.lede) > 40) problems.push(`${where}: "lede" must be 5-40 words of plain text`);
}

// News watch: every item must be a real article with a link, a date and a short neutral note.
if (existsSync(join(DATA, 'news.json'))) {
  const where = 'data/news.json';
  let news;
  try { news = await readJson(join(DATA, 'news.json')); } catch (err) { problems.push(`${where}: ${err.message}`); }
  if (news && !Array.isArray(news.items)) problems.push(`${where}: must be { "items": [...] }`);
  const watched = new Set((config.watch || []).map((w) => w.slug));
  const urls = new Set();
  for (const [i, n] of (news?.items || []).entries()) {
    const at = `${where} item ${i + 1}`;
    if (!watched.has(n.watch)) problems.push(`${at}: "watch" must be one of ${[...watched].join(', ')}`);
    if (!plain(n.title) || n.title.length < 8 || n.title.length > 220) problems.push(`${at}: "title" must be the article's headline as plain text`);
    if (!plain(n.source) || !n.source.trim() || n.source.length > 80) problems.push(`${at}: "source" must be the publication's name`);
    if (typeof n.url !== 'string' || !/^https:\/\/[^\s"<>]+$/.test(n.url)) problems.push(`${at}: "url" must be an https link`);
    if (urls.has(n.url)) problems.push(`${at}: the same url is listed twice`);
    urls.add(n.url);
    if (!isYmd(n.published)) problems.push(`${at}: "published" must be a date like 2026-12-29`);
    if (!isYmd(n.found)) problems.push(`${at}: "found" must be a date like 2026-12-29`);
    if (isYmd(n.published) && isYmd(n.found) && n.published > n.found) problems.push(`${at}: "published" cannot be after "found"`);
    if (!plain(n.note) || words(n.note) < 5 || words(n.note) > 40) problems.push(`${at}: "note" must be 5-40 words of plain text`);
    const extra = Object.keys(n).filter((k) => !['watch', 'title', 'source', 'url', 'published', 'found', 'note'].includes(k));
    if (extra.length) problems.push(`${at}: unexpected fields ${extra.join(', ')}`);
  }
}

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('Summaries and digests are valid.');
