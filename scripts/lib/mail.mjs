// Renders the email digest. Shared by scripts/email.mjs (which sends it) and
// scripts/build.mjs (which publishes the same HTML as the on-site preview).
import { addDays, esc, fmtDate, fmtRange, truncate, plural, safeUrl } from './util.mjs';
import { sectionsOf, countsLine, windowOf } from './store.mjs';

// Tables and inline styles throughout: email clients ignore modern CSS.
const C = { ink: '#15151a', muted: '#666672', faint: '#a09faa', line: '#e8e5de', bg: '#faf9f6', accent: '#1f3fd1', good: '#157a43' };
const topicColor = { 'daniels-law': '#7a3ee6', 'data-brokers': '#c2680a', alpr: '#0a8f83', comprehensive: '#2463eb' };
const font = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const mono = "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace";

// The email covers everything after the last one sent, capped at a week so a long gap stays readable.
export function emailPeriod(state, today) {
  const last = state?.lastSentDate;
  return last && last > addDays(today, -7) && last < today ? addDays(last, 1) : addDays(today, -6);
}

// preview: true adds <base target="_blank"> so links open outside the on-site preview frame.
export function buildEmail(store, { state = null, preview = false } = {}) {
  const { config, today } = store;
  const site = config.site.url;
  const from = emailPeriod(state, today);
  const days = store.days.filter((d) => d.date >= from && d.date <= today);
  // Newest first, so the dates down the margin read as a timeline.
  const events = days.flatMap((d) => d.main).sort((a, b) => (b.actionDate || '').localeCompare(a.actionDate || '') || a.state.localeCompare(b.state));

  // Margin date: month over day, with the year when it isn't this one. A date repeating the row above is dimmed.
  const dateCell = (ymd, rep) => {
    if (!ymd) return '<td width="46" valign="top">&nbsp;</td>';
    const [mon, day] = fmtDate(ymd, 'short').split(' ');
    const year = ymd.slice(0, 4);
    return `<td width="46" valign="top" style="padding-top:2px;">
        <div style="font:500 10px/1 ${mono};letter-spacing:1px;text-transform:uppercase;color:${rep ? C.faint : C.muted};">${esc(mon)}</div>
        <div style="font:500 17px/1 ${mono};color:${rep ? C.faint : C.ink};padding-top:4px;">${esc(day)}</div>
        ${year !== today.slice(0, 4) ? `<div style="font:400 10px/1 ${mono};color:${C.faint};padding-top:4px;">${esc(year)}</div>` : ''}
      </td>`;
  };

  const item = (e, i, all) => {
    const b = e.bill;
    const url = `${site}/d/${e.day}#b${b.id}`;
    const source = safeUrl(b.stateUrl) || safeUrl(b.url);
    return `<tr><td style="padding:14px 0;border-bottom:1px solid ${C.line};">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      ${dateCell(e.actionDate, i > 0 && all[i - 1].actionDate === e.actionDate)}
      <td width="38" valign="top" style="font:500 12px ${mono};color:${e.kind === 'enacted' ? C.good : C.muted};padding-top:3px;">${esc(b.state)}</td>
      <td valign="top">
        <a href="${esc(url)}" style="font:600 16px/1.4 ${font};color:${C.ink};text-decoration:none;">${esc(truncate(b.title, 140))}</a>
        <div style="font:400 14px/1.5 ${font};color:${C.muted};padding-top:3px;"><span style="font:500 12px ${mono};color:${C.ink};">${esc(b.number)}</span>&nbsp; ${esc(e.headline)}</div>
        ${b.summary ? `<div style="font:400 14px/1.55 ${font};color:${C.ink};padding-top:8px;">${esc(truncate(b.summary, 320))}</div>` : ''}
        ${b.why ? `<div style="font:400 14px/1.55 ${font};color:${C.ink};padding-top:8px;"><b>Why it matters:</b> ${esc(truncate(b.why, 320))}</div>` : ''}
        <div style="font:400 13px/1.5 ${font};padding-top:8px;">
          ${e.topics.map((t) => `<span style="color:${topicColor[t] || C.muted};">● ${esc(store.topicMap.get(t)?.name || t)}</span>`).join(' &nbsp; ')}
          &nbsp;·&nbsp; <a href="${esc(url)}" style="color:${C.accent};text-decoration:none;">Details</a>${source ? ` &nbsp;·&nbsp; <a href="${esc(source)}" style="color:${C.accent};text-decoration:none;">Source</a>` : ''}
        </div>
      </td>
    </tr></table>
  </td></tr>`;
  };

  const first = days[0]?.date || today;
  const range = first !== today ? `${fmtDate(first, 'short')} – ${fmtDate(today, 'short')}` : fmtDate(today, 'medium');
  const counts = countsLine(events);
  const subject = events.length
    ? `Molly Tracks · ${range}: ${counts.slice(0, 3).join(', ')}`
    : `Molly Tracks · ${range}: no changes`;
  const sections = sectionsOf(events);
  // Top of the email: the latest day's headline, then a TL;DR with the dates the items actually happened on.
  const stateCount = new Set(events.map((e) => e.state)).size;
  const headline = [...days].reverse().find((d) => d.title)?.title
    || (events.length ? `${plural(events.length, 'change')} in ${plural(stateCount, 'state')}` : 'No changes');
  const ledes = [...days].reverse().filter((d) => d.lede);
  const win = windowOf(events, today);
  const head = (label, n) => `<tr><td style="font:500 11px ${mono};letter-spacing:1.5px;text-transform:uppercase;color:${C.muted};padding:28px 0 8px;border-bottom:1px solid ${C.line};">${esc(label)} <span style="color:${C.faint};">${n}</span></td></tr>`;

  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only">${preview ? '<meta name="robots" content="noindex"><base target="_blank">' : ''}<title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:${C.bg};">
<div style="display:none;max-height:0;overflow:hidden;">${esc(counts.join(' · ') || 'No tracked bills changed.')}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.bg};"><tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;">
  <tr><td style="font:500 11px ${mono};letter-spacing:1.5px;text-transform:uppercase;color:${C.muted};">Molly Tracks · ${esc(fmtDate(today, 'weekday'))}${days.length > 1 ? ` · ${days.length} days` : ''}</td></tr>
  <tr><td style="font:400 30px/1.12 Georgia,'Times New Roman',serif;color:${C.ink};padding:10px 0 4px;">${esc(headline)}</td></tr>
  <tr><td style="font:500 11px ${mono};letter-spacing:1.2px;text-transform:uppercase;color:${C.muted};padding:14px 0 6px;"><span style="color:#ffffff;background:${C.ink};padding:3px 6px;border-radius:4px;">TL;DR</span>${win ? ` &nbsp;Activity from ${esc(fmtRange(win.from, win.to))}` : ''}</td></tr>
  ${ledes.map((d) => `<tr><td style="font:400 16px/1.5 ${font};color:${C.ink};padding-bottom:6px;">${ledes.length > 1 ? `<b>${esc(fmtDate(d.date, 'short'))}:</b> ` : ''}${esc(d.lede)}</td></tr>`).join('')}
  <tr><td style="font:400 14px/1.5 ${font};color:${C.muted};padding:2px 0 8px;">${events.length ? `${esc(counts.join(' · '))} · ${plural(new Set(events.map((e) => e.state)).size, 'state')}` : 'No tracked bills changed in this period. Every source was checked.'}</td></tr>
  ${sections.map((s) => `${head(s.label, s.items.length)}${s.items.map(item).join('')}`).join('')}
  ${store.upcoming.length ? `${head('Coming up', store.upcoming.length)}
  ${store.upcoming.slice(0, 8).map((h) => `<tr><td style="font:400 14px/1.5 ${font};color:${C.ink};padding:10px 0;border-bottom:1px solid ${C.line};"><span style="font:500 12px ${mono};color:${C.muted};">${esc(fmtDate(h.date, 'weekday'))}</span> &nbsp; <a href="${esc(site + h.bill.path)}" style="color:${C.ink};text-decoration:none;"><b>${esc(h.bill.state)} ${esc(h.bill.number)}</b> ${esc(truncate(h.bill.title, 80))}</a></td></tr>`).join('')}` : ''}
  <tr><td style="padding:28px 0 0;"><a href="${esc(site)}" style="display:inline-block;font:600 14px ${font};color:#ffffff;background:${C.ink};text-decoration:none;padding:11px 18px;border-radius:999px;">Open Molly Tracks</a></td></tr>
  <tr><td style="font:400 12px/1.6 ${font};color:${C.faint};padding:28px 0 0;">Legislative data from LegiScan (CC BY 4.0). Summaries are automated and may contain errors: check the source before relying on them. Not legal advice.</td></tr>
</table></td></tr></table></body></html>`;

  const text = [
    `Molly Tracks · ${range}`,
    headline,
    ...(win ? [`TL;DR (activity from ${fmtRange(win.from, win.to)})`] : []),
    ...ledes.map((d) => (ledes.length > 1 ? `${fmtDate(d.date, 'short')}: ` : '') + d.lede),
    counts.join(' · ') || 'No tracked bills changed.',
    '',
    ...sections.flatMap((s) => [s.label.toUpperCase(), ...s.items.map((e) => `- ${e.actionDate ? `${fmtDate(e.actionDate, 'short')} · ` : ''}${e.bill.state} ${e.bill.number}: ${truncate(e.bill.title, 100)}\n  ${e.headline}\n  ${site}/d/${e.day}#b${e.bill.id}`), '']),
    site,
  ].join('\n');

  return { subject, html, text, range, items: events.length, dayCount: days.length };
}

// "Mon, Wed and Fri at 7am" for the preview's caption.
export function scheduleLine(config) {
  const { days, hourLocal, enabled } = config.email;
  if (!enabled || !days.length) return 'Email is switched off';
  const list = days.length > 1 ? `${days.slice(0, -1).join(', ')} and ${days.at(-1)}` : days[0];
  const hour = `${((hourLocal + 11) % 12) + 1}${hourLocal < 12 ? 'am' : 'pm'}`;
  return `Sends ${list} at ${hour} Central`;
}
