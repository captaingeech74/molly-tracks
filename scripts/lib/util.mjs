// Shared helpers: paths, dates, JSON IO, constants. No dependencies.
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
// DATA_DIR can be overridden so the UI can be tested against fixtures.
export const DATA = process.env.DATA_DIR ? resolve(process.env.DATA_DIR) : join(ROOT, 'data');
export const DIST = process.env.DIST_DIR ? resolve(process.env.DIST_DIR) : join(ROOT, 'dist');

export async function readJson(path, fallback = null) {
  if (!existsSync(path)) return fallback;
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (err) {
    throw new Error(`Could not parse ${path}: ${err.message}`);
  }
}

export async function writeJson(path, value) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(value, null, 2) + '\n');
}

export async function writeText(path, text) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
}

export async function listJson(dir) {
  if (!existsSync(dir)) return [];
  return (await readdir(dir)).filter((f) => f.endsWith('.json')).sort();
}

export async function loadConfig() {
  const config = await readJson(join(ROOT, 'config.json'));
  if (!config) throw new Error('config.json is missing');
  return config;
}

// ---------- dates (all digest dates are calendar days in the site timezone) ----------

export function todayIn(timeZone, now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function hourIn(timeZone, now = new Date()) {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', hourCycle: 'h23' }).format(now));
}

export function weekdayIn(timeZone, now = new Date()) {
  return new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(now);
}

const asUtc = (ymd) => new Date(`${ymd}T12:00:00Z`);
export const isYmd = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(asUtc(s).getTime());

export function addDays(ymd, n) {
  const d = asUtc(ymd);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(a, b) {
  return Math.round((asUtc(b) - asUtc(a)) / 86400000);
}

export function fmtDate(ymd, style = 'long') {
  if (!isYmd(ymd)) return ymd || '';
  const opts = {
    long: { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' },
    medium: { month: 'short', day: 'numeric', year: 'numeric' },
    short: { month: 'short', day: 'numeric' },
    weekday: { weekday: 'short', month: 'short', day: 'numeric' },
  }[style];
  return new Intl.DateTimeFormat('en-US', { ...opts, timeZone: 'UTC' }).format(asUtc(ymd));
}

// "Dec 15 – Dec 28, 2026", or a single date when both ends match.
// year: false drops the year, for places where it is obvious.
export function fmtRange(from, to, { year = true } = {}) {
  if (!from || !to) return '';
  const end = fmtDate(to, year ? 'medium' : 'short');
  if (from === to) return end;
  return `${fmtDate(from, !year || from.slice(0, 4) === to.slice(0, 4) ? 'short' : 'medium')} – ${end}`;
}

// ---------- text ----------

export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function truncate(text, max) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return (space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, '') + '…';
}

export function plural(n, one, many = one + 's') {
  return `${n} ${n === 1 ? one : many}`;
}

// Only http(s) links are ever emitted into pages or email.
export function safeUrl(url) {
  if (typeof url !== 'string') return '';
  return /^https?:\/\//i.test(url.trim()) ? url.trim() : '';
}

// ---------- constants ----------

export const STATES = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado',
  CT: 'Connecticut', DE: 'Delaware', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho',
  IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana',
  ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi',
  MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey',
  NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma',
  OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota',
  TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington',
  WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
  // LegiScan's nationwide search also returns these two.
  DC: 'District of Columbia', US: 'US Congress',
};

// LegiScan bill status codes -> plain language and a 0-3 stage for the progress bar.
export const STATUS = {
  0: { label: 'Prefiled', stage: 0, open: true },
  1: { label: 'Introduced', stage: 0, open: true },
  2: { label: 'Passed one chamber', stage: 1, open: true },
  3: { label: 'Passed legislature', stage: 2, open: true },
  4: { label: 'Enacted', stage: 3, open: false },
  5: { label: 'Vetoed', stage: 2, open: false },
  6: { label: 'Failed', stage: 0, open: false },
};
export const STAGES = ['Introduced', 'Passed one chamber', 'Passed legislature', 'Enacted'];
export const statusInfo = (code) => STATUS[code] || { label: 'In progress', stage: 0, open: true };

// Digest sections, in reading order.
export const SECTIONS = [
  { key: 'enacted', label: 'Signed & vetoed', short: 'Signed or vetoed', one: 'signed or vetoed' },
  { key: 'advanced', label: 'Advanced', short: 'Advanced', one: 'advanced' },
  { key: 'hearings', label: 'Hearings & amendments', short: 'In committee', one: 'in committee' },
  { key: 'introduced', label: 'Introduced', short: 'Introduced', one: 'introduced' },
  { key: 'failed', label: 'Stalled or failed', short: 'Stalled', one: 'stalled' },
  { key: 'other', label: 'Other activity', short: 'Other', one: 'other' },
];
export const SECTION_RANK = Object.fromEntries(SECTIONS.map((s, i) => [s.key, i]));

export { join, existsSync };
