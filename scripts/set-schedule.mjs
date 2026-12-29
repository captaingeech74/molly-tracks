// Applies an email schedule change to config.json. Run by .github/workflows/schedule.yml.
//
// Input comes from the environment only (never the command line), and is validated strictly:
//   SCHEDULE_TEXT                                   a request issue's body, with lines like
//                                                   "days: Mon, Wed, Fri", "hour: 7", "enabled: true"
//   SCHEDULE_DAYS, SCHEDULE_HOUR, SCHEDULE_ENABLED  the same values from a manual workflow run
//
// Writes `message` and `changed` to $GITHUB_OUTPUT when it is set.
import { readFile, writeFile, appendFile } from 'node:fs/promises';
import { ROOT, join } from './lib/util.mjs';
import { scheduleLine } from './lib/mail.mjs';

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const text = (process.env.SCHEDULE_TEXT || '').slice(0, 2000);
const field = (name) => (text.match(new RegExp(`^[ \\t]*${name}[ \\t]*:[ \\t]*(.*)$`, 'mi'))?.[1] || '').trim();
const raw = {
  days: process.env.SCHEDULE_DAYS || field('days'),
  hour: process.env.SCHEDULE_HOUR || field('hour'),
  enabled: process.env.SCHEDULE_ENABLED || field('enabled'),
};

async function finish(message, changed, code = 0) {
  console.log(message);
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `message=${message}\nchanged=${changed}\n`);
  process.exit(code);
}

const problems = [];
const names = raw.days.split(/[\s,]+/).filter(Boolean).map((d) => d.slice(0, 1).toUpperCase() + d.slice(1, 3).toLowerCase());
const bad = names.filter((d) => !WEEK.includes(d));
if (bad.length) problems.push('days must be chosen from Mon, Tue, Wed, Thu, Fri, Sat, Sun');
const days = WEEK.filter((d) => names.includes(d));
if (!/^\d{1,2}$/.test(raw.hour) || Number(raw.hour) > 23) problems.push('hour must be a whole number from 0 to 23');
if (!/^(true|false)$/i.test(raw.enabled)) problems.push('enabled must be true or false');
const enabled = /^true$/i.test(raw.enabled);
if (enabled && !days.length && !bad.length) problems.push('pick at least one day, or set enabled to false');
if (problems.length) await finish(`Schedule not changed: ${problems.join('; ')}.`, false, 1);

const path = join(ROOT, 'config.json');
const before = await readFile(path, 'utf8');
const config = JSON.parse(before);
// Switching the email off keeps the days it had, so switching it back on restores them.
config.email = { ...config.email, enabled, days: days.length ? days : config.email.days, hourLocal: Number(raw.hour) };
const after = `${JSON.stringify(config, null, 2)}\n`;
if (after === before) await finish(`No change needed. ${scheduleLine(config)}.`, false);
await writeFile(path, after);
await finish(`Email schedule updated. ${scheduleLine(config)}.`, true);
