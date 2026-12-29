// Builds the email digest (everything since the last email) and sends it with Resend.
//
//   node scripts/email.mjs            send if today/now matches config.email (used by the workflow)
//   node scripts/email.mjs --force    send now regardless of schedule
//   node scripts/email.mjs --dry      write email-preview.html instead of sending
//
// Secrets (GitHub Actions): RESEND_API_KEY, DIGEST_EMAIL_TO. Optional: DIGEST_EMAIL_FROM.
import { DATA, ROOT, join, loadConfig, readJson, writeJson, writeText, todayIn, hourIn, weekdayIn, addDays, esc, fmtDate, truncate, plural, safeUrl } from './lib/util.mjs';
import { loadStore, sectionsOf, countsLine } from './lib/store.mjs';

const args = new Set(process.argv.slice(2));
const dry = args.has('--dry');
const force = args.has('--force') || process.env.FORCE_SEND === 'true';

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
    console.log(`Not sending: ${reasons.join('; ')}.`);
    process.exit(0);
  }
}

const store = await loadStore(config, today);
// Everything after the last email, capped at a week so a long gap stays readable.
const from = state.lastSentDate && state.lastSentDate > addDays(today, -7) ? addDays(state.lastSentDate, 1) : addDays(today, -6);
const days = store.days.filter((d) => d.date >= from && d.date <= today);
const events = days.flatMap((d) => d.main.map((e) => ({ ...e, day: d.date })));
const site = config.site.url;

// ---------- render (tables and inline styles: email clients ignore modern CSS) ----------
const C = { ink: '#15151a', muted: '#666672', faint: '#a09faa', line: '#e8e5de', bg: '#faf9f6', accent: '#1f3fd1', good: '#157a43' };
const topicColor = { 'daniels-law': '#7a3ee6', 'data-brokers': '#c2680a', alpr: '#0a8f83', comprehensive: '#2463eb' };
const font = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const mono = "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace";

function item(e) {
  const b = e.bill;
  const url = `${site}/d/${e.day}#b${b.id}`;
  const source = safeUrl(b.stateUrl) || safeUrl(b.url);
  const blurb = b.summary || '';
  return `<tr><td style="padding:14px 0;border-bottom:1px solid ${C.line};">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      <td width="44" valign="top" style="font:500 12px ${mono};color:${e.kind === 'enacted' ? C.good : C.muted};padding-top:3px;">${esc(b.state)}</td>
      <td valign="top">
        <a href="${esc(url)}" style="font:600 16px/1.4 ${font};color:${C.ink};text-decoration:none;">${esc(truncate(b.title, 140))}</a>
        <div style="font:400 14px/1.5 ${font};color:${C.muted};padding-top:3px;"><span style="font:500 12px ${mono};color:${C.ink};">${esc(b.number)}</span>&nbsp; ${esc(e.headline)}${e.actionDate ? ` <span style="color:${C.faint};">${esc(fmtDate(e.actionDate, 'short'))}</span>` : ''}</div>
        ${blurb ? `<div style="font:400 14px/1.55 ${font};color:${C.ink};padding-top:8px;">${esc(truncate(blurb, 320))}</div>` : ''}
        ${b.why ? `<div style="font:400 14px/1.55 ${font};color:${C.ink};padding-top:8px;"><b>Why it matters:</b> ${esc(truncate(b.why, 320))}</div>` : ''}
        <div style="font:400 13px/1.5 ${font};padding-top:8px;">
          ${e.topics.map((t) => `<span style="color:${topicColor[t] || C.muted};">● ${esc(store.topicMap.get(t)?.name || t)}</span>`).join(' &nbsp; ')}
          &nbsp;·&nbsp; <a href="${esc(url)}" style="color:${C.accent};text-decoration:none;">Details</a>${source ? ` &nbsp;·&nbsp; <a href="${esc(source)}" style="color:${C.accent};text-decoration:none;">Source</a>` : ''}
        </div>
      </td>
    </tr></table>
  </td></tr>`;
}

const range = days.length > 1 ? `${fmtDate(days[0].date, 'short')} – ${fmtDate(today, 'short')}` : fmtDate(today, 'medium');
const counts = countsLine(events);
const subject = events.length
  ? `Molly Tracks · ${range}: ${counts.slice(0, 3).join(', ')}`
  : `Molly Tracks · ${range}: no changes`;

const sections = sectionsOf(events);
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:${C.bg};">
<div style="display:none;max-height:0;overflow:hidden;">${esc(counts.join(' · ') || 'No tracked bills changed.')}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.bg};"><tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;">
  <tr><td style="font:500 11px ${mono};letter-spacing:1.5px;text-transform:uppercase;color:${C.muted};">Molly Tracks · ${esc(days.length > 1 ? `${days.length} days` : 'Daily digest')}</td></tr>
  <tr><td style="font:400 34px/1.1 Georgia,'Times New Roman',serif;color:${C.ink};padding:10px 0 6px;">${esc(range)}</td></tr>
  <tr><td style="font:400 15px/1.5 ${font};color:${C.muted};padding-bottom:8px;">${events.length ? `${esc(counts.join(' · '))} · ${plural(new Set(events.map((e) => e.state)).size, 'state')}` : 'No tracked bills changed in this period. Every source was checked.'}</td></tr>
  ${sections.map((s) => `
  <tr><td style="font:500 11px ${mono};letter-spacing:1.5px;text-transform:uppercase;color:${C.muted};padding:28px 0 8px;border-bottom:1px solid ${C.line};">${esc(s.label)} <span style="color:${C.faint};">${s.items.length}</span></td></tr>
  ${s.items.map(item).join('')}`).join('')}
  ${store.upcoming.length ? `
  <tr><td style="font:500 11px ${mono};letter-spacing:1.5px;text-transform:uppercase;color:${C.muted};padding:28px 0 8px;border-bottom:1px solid ${C.line};">Coming up <span style="color:${C.faint};">${store.upcoming.length}</span></td></tr>
  ${store.upcoming.slice(0, 8).map((h) => `<tr><td style="font:400 14px/1.5 ${font};color:${C.ink};padding:10px 0;border-bottom:1px solid ${C.line};"><span style="font:500 12px ${mono};color:${C.muted};">${esc(fmtDate(h.date, 'weekday'))}</span> &nbsp; <a href="${esc(site + h.bill.path)}" style="color:${C.ink};text-decoration:none;"><b>${esc(h.bill.state)} ${esc(h.bill.number)}</b> ${esc(truncate(h.bill.title, 80))}</a></td></tr>`).join('')}` : ''}
  <tr><td style="padding:28px 0 0;"><a href="${esc(site)}" style="display:inline-block;font:600 14px ${font};color:#ffffff;background:${C.ink};text-decoration:none;padding:11px 18px;border-radius:999px;">Open Molly Tracks</a></td></tr>
  <tr><td style="font:400 12px/1.6 ${font};color:${C.faint};padding:28px 0 0;">Legislative data from LegiScan (CC BY 4.0). Summaries are automated and may contain errors: check the source before relying on them. Not legal advice.</td></tr>
</table></td></tr></table></body></html>`;

const text = [
  `Molly Tracks · ${range}`,
  counts.join(' · ') || 'No tracked bills changed.',
  '',
  ...sections.flatMap((s) => [s.label.toUpperCase(), ...s.items.map((e) => `- ${e.bill.state} ${e.bill.number}: ${truncate(e.bill.title, 100)}\n  ${e.headline}\n  ${site}/d/${e.day}#b${e.bill.id}`), '']),
  site,
].join('\n');

if (dry) {
  const out = join(ROOT, 'email-preview.html');
  await writeText(out, html);
  console.log(`Subject: ${subject}\nWrote ${out} (${events.length} items from ${days.length} days)`);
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
await writeJson(statePath, { lastSentDate: today, lastSentAt: new Date().toISOString(), items: events.length });
console.log(`Sent "${subject}" (${events.length} items).`);
