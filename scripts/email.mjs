// Builds the email digest (everything since the last email) and sends it with Resend.
//
//   node scripts/email.mjs            send if today/now matches config.email (used by the workflow)
//   node scripts/email.mjs --force    send now regardless of schedule
//   node scripts/email.mjs --dry      write email-preview.html instead of sending
//   node scripts/email.mjs --dry --alert   preview the short news alert instead
//
// Between digests, a new article about a watched subject (config.watch) is sent once as a short alert.
//
// Secrets (GitHub Actions): RESEND_API_KEY, DIGEST_EMAIL_TO. Optional: DIGEST_EMAIL_FROM.
import { DATA, ROOT, join, loadConfig, readJson, writeJson, writeText, todayIn, hourIn, weekdayIn, truncate } from './lib/util.mjs';
import { loadStore } from './lib/store.mjs';
import { buildEmail } from './lib/mail.mjs';

const args = new Set(process.argv.slice(2));
const dry = args.has('--dry');
const force = args.has('--force') || process.env.FORCE_SEND === 'true';
let alert = args.has('--alert'); // with --dry, previews the news alert instead of the digest

const config = await loadConfig();
const tz = config.site.timezone;
const today = todayIn(tz);
const statePath = join(DATA, 'email-state.json');
const state = (await readJson(statePath)) || { lastSentDate: null };

if (!dry && !force) {
  const reasons = [];
  if (!config.email.enabled) reasons.push('email is disabled in config.json');
  if (!config.email.days.includes(weekdayIn(tz))) reasons.push(`${weekdayIn(tz)} is not a send day (${config.email.days.join(', ')})`);
  // "At or after" the send hour, so a delayed scheduler run still sends.
  if (hourIn(tz) < config.email.hourLocal) reasons.push(`it is ${hourIn(tz)}:00 in ${tz}, send hour is ${config.email.hourLocal}:00`);
  if (state.lastSentDate === today) reasons.push('already sent today');
  if (reasons.length) {
    // Not time for a digest. A new article about a watched subject still goes out, once, as a short alert.
    const pending = config.email.enabled && hourIn(tz) >= config.email.hourLocal
      ? buildEmail(await loadStore(config, today), { state, alert: true }).news.length
      : 0;
    if (!pending) {
      console.log(`Not sending: ${reasons.join('; ')}.`);
      process.exit(0);
    }
    console.log(`No digest now (${reasons.join('; ')}), but ${pending} news item(s) are waiting: sending an alert.`);
    alert = true;
  }
}

const store = await loadStore(config, today);
const { subject, html, text, items, dayCount, news } = buildEmail(store, { state, alert });

if (dry) {
  const out = join(ROOT, 'email-preview.html');
  await writeText(out, html);
  console.log(`Subject: ${subject}\nWrote ${out} (${items} items from ${dayCount} days)`);
  process.exit(0);
}

const key = process.env.RESEND_API_KEY;
const to = process.env.DIGEST_EMAIL_TO;
if (!key || !to) {
  // Not set up yet is expected before the Resend signup; a forced send must not pass silently.
  console.log('::warning::Email not sent: RESEND_API_KEY and DIGEST_EMAIL_TO are not set as GitHub Actions secrets.');
  process.exit(force ? 1 : 0);
}
if (!store.status) {
  console.error('No data yet: refusing to send an empty first email.');
  process.exit(1);
}

const res = await fetch('https://api.resend.com/emails', {
  method: 'POST',
  headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
  body: JSON.stringify({
    from: process.env.DIGEST_EMAIL_FROM || 'Molly Tracks <onboarding@resend.dev>',
    to: to.split(',').map((s) => s.trim()).filter(Boolean),
    subject, html, text,
  }),
  signal: AbortSignal.timeout(30000),
});
if (!res.ok) {
  // Resend error bodies describe the problem and never echo the key.
  console.error(`Resend rejected the email: HTTP ${res.status} ${truncate(await res.text(), 300)}`);
  process.exit(1);
}
// An alert leaves the digest's own record alone; both remember which articles have gone out.
await writeJson(statePath, {
  ...state,
  ...(alert ? {} : { lastSentDate: today, lastSentAt: new Date().toISOString(), items }),
  newsAlerted: [...(state.newsAlerted || []), ...news].slice(-300),
});
console.log(`Sent "${subject}" (${items} items).`);
