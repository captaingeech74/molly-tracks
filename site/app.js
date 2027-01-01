// Molly Tracks: theme, filters, map, section tracking, keyboard navigation and search.
(() => {
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const store = {
    get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} },
  };

  // ---------- toast ----------
  const toastEl = $('.toast');
  let toastTimer;
  function toast(message) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1800);
  }

  // ---------- theme ----------
  function toggleTheme() {
    const root = document.documentElement;
    const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    root.dataset.theme = dark ? 'light' : 'dark';
    try { localStorage.setItem('theme', root.dataset.theme); } catch {}
  }
  $('[data-theme-toggle]')?.addEventListener('click', toggleTheme);

  // ---------- stay current ----------
  // A phone can restore a tab from memory hours later. When a page is shown again, compare its build
  // with the live one and reload once if the site has been rebuilt since.
  const build = document.documentElement.dataset.build;
  async function checkBuild() {
    if (!build || document.visibilityState !== 'visible') return;
    try {
      const live = (await (await fetch('/build.json', { cache: 'no-store' })).json()).build;
      if (!live || live === build || sessionStorage.getItem('reloaded-for') === live) return;
      sessionStorage.setItem('reloaded-for', live);
      location.reload();
    } catch { /* offline: keep showing what we have */ }
  }
  window.addEventListener('pageshow', (ev) => { if (ev.persisted) checkBuild(); });
  document.addEventListener('visibilitychange', checkBuild);

  // ---------- phone menu: Email, Search and theme fold behind one button ----------
  const tools = $('[data-menu]');
  const menuBtn = $('[data-menu-toggle]');
  if (tools && menuBtn) {
    const setMenu = (open) => { tools.classList.toggle('open', open); menuBtn.setAttribute('aria-expanded', String(open)); };
    menuBtn.addEventListener('click', () => setMenu(!tools.classList.contains('open')));
    $('.tools-items', tools).addEventListener('click', () => setMenu(false));
    document.addEventListener('click', (ev) => { if (!tools.contains(ev.target)) setMenu(false); });
    document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') setMenu(false); });
  }

  // ---------- filters: topic chips, state (map or select), status ----------
  const filter = { topic: '', state: '', status: '', time: '', from: '', to: '' };
  const statePill = $('[data-state-pill]');
  const isYmd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const nice = (s) => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${s}T00:00:00Z`));

  // The chosen period as [from, to] dates; either end may be open.
  function timeRange() {
    const now = new Date();
    if (filter.time === 'custom') return [filter.from, filter.to];
    if (filter.time === 'year') return [`${now.getFullYear()}-01-01`, ''];
    if (!filter.time) return ['', ''];
    now.setDate(now.getDate() - (Number(filter.time) - 1));
    return [ymd(now), ''];
  }

  function applyFilters() {
    // A news watch chip ("watch:<slug>") shows that subject's articles on their own. Otherwise the
    // articles sit with the bills, as long as nothing but the period is being filtered.
    const watch = filter.topic.startsWith('watch:') ? filter.topic.slice(6) : '';
    const bills = $$('.item, .brow[data-topics]');
    const news = $$('[data-watch-sec] .brow');
    const rows = [...news, ...bills];
    const [from, to] = timeRange();
    const timed = !!(from || to);
    let shown = 0, newsShown = 0;
    for (const el of bills) {
      const topics = (el.dataset.topics || '').split(' ');
      let ok = !watch && (!filter.topic || topics.includes(filter.topic));
      if (ok && timed && el.dataset.date !== undefined) {
        const d = el.dataset.date;
        ok = !!d && (!from || d >= from) && (!to || d <= to);
      }
      if (ok && filter.state && el.dataset.state) ok = el.dataset.state === filter.state;
      if (ok && filter.status && el.dataset.status !== undefined) {
        ok = filter.status === 'open' ? el.dataset.open === '1' : el.dataset.status === filter.status;
      }
      el.classList.toggle('filtered', !ok);
      if (ok) shown++;
    }
    const newsOn = watch || (!filter.topic && !filter.state && !filter.status);
    for (const sec of $$('[data-watch-sec]')) {
      // With no period chosen, a page shows the articles from its own period; the chip shows them all.
      const [nf, nt] = timed || watch ? [from, to] : [sec.dataset.from || '', sec.dataset.to || ''];
      const cap = watch ? Infinity : Number(sec.dataset.cap) || 3;
      let n = 0;
      for (const el of $$('.brow', sec)) {
        const d = el.dataset.date;
        const ok = !!newsOn && (!watch || el.dataset.watch === watch) && (!nf || d >= nf) && (!nt || d <= nt);
        if (ok) n++;
        el.classList.toggle('filtered', !ok || n > cap);
      }
      sec.classList.toggle('filtered', n === 0);
      for (const c of $$('[data-watch-count]')) c.textContent = n;
      const more = $('[data-watch-more]', sec);
      if (more) { more.hidden = n <= cap; more.textContent = `Show all ${n} →`; }
      newsShown += Math.min(n, cap);
    }
    // Dim a margin date that repeats the visible row above it, so each change of date stands out.
    let prev = null, group = null;
    for (const el of rows) {
      if (el.classList.contains('filtered')) continue;
      if (el.parentElement !== group) { group = el.parentElement; prev = null; }
      el.classList.toggle('rep', !!el.dataset.date && el.dataset.date === prev);
      prev = el.dataset.date;
    }
    for (const sec of $$('.sec')) {
      const kids = $$('.item, .brow[data-topics]', sec);
      if (kids.length) sec.classList.toggle('filtered', kids.every((k) => k.classList.contains('filtered')));
    }
    for (const a of $$('.toc a')) {
      const target = document.getElementById(a.dataset.spy);
      a.classList.toggle('filtered', !!target?.classList.contains('filtered'));
    }
    for (const c of $$('[data-filter]')) c.setAttribute('aria-pressed', String(c.dataset.filter === filter.topic));
    for (const t of $$('[data-state-filter]')) t.setAttribute('aria-pressed', String(t.dataset.stateFilter === filter.state));
    if (statePill) {
      statePill.hidden = !filter.state;
      const name = $(`[data-state-filter="${filter.state}"]`)?.title.split(':')[0];
      $('span', statePill).textContent = filter.state ? `Showing ${name || filter.state}` : '';
    }
    // The unfiltered choice names the dates the bills cover; articles are not bound by them.
    for (const o of $$('[data-time-select] option[data-all]')) o.textContent = watch ? 'Any time' : o.dataset.all;
    for (const s of $$('[data-time-select]')) s.value = filter.time;
    for (const box of $$('[data-time-custom]')) box.hidden = filter.time !== 'custom';
    for (const note of $$('[data-time-note]')) {
      note.hidden = !timed;
      const span = from && to ? `${nice(from)} – ${nice(to)}` : from ? `Since ${nice(from)}` : to ? `Up to ${nice(to)}` : '';
      const onNews = watch || !bills.length;
      $('span', note).textContent = `${span} · ${onNews ? newsShown : shown} of ${onNews ? news.length : bills.length}`;
      const more = $('[data-time-link]', note);
      if (more) more.hidden = !!watch;
      if (more) more.href = filter.time === 'custom' ? `/bills?from=${from}&to=${to}` : `/bills?t=${filter.time}`;
    }
    for (const q of $$('[data-quiet]')) q.classList.toggle('filtered', !!watch);
    const none = $('[data-none]');
    if (none) none.hidden = shown + newsShown > 0 || rows.length === 0;
  }

  for (const sel of $$('[data-time-select]')) {
    sel.addEventListener('change', () => { filter.time = sel.value; applyFilters(); });
  }
  for (const input of $$('[data-time-from], [data-time-to]')) {
    input.addEventListener('change', () => {
      filter[input.hasAttribute('data-time-from') ? 'from' : 'to'] = isYmd(input.value) ? input.value : '';
      applyFilters();
    });
  }
  // A period can arrive in the address, e.g. /bills?t=30 from a digest.
  if ($('[data-time-select]')) {
    const q = new URLSearchParams(location.search);
    if (['7', '30', '90', 'year'].includes(q.get('t'))) filter.time = q.get('t');
    else if (isYmd(q.get('from')) || isYmd(q.get('to'))) {
      filter.time = 'custom';
      filter.from = isYmd(q.get('from')) ? q.get('from') : '';
      filter.to = isYmd(q.get('to')) ? q.get('to') : '';
      for (const i of $$('[data-time-from]')) i.value = filter.from;
      for (const i of $$('[data-time-to]')) i.value = filter.to;
    }
    if (filter.time) applyFilters();
  }

  for (const chip of $$('[data-filter]')) {
    chip.addEventListener('click', () => { filter.topic = chip.dataset.filter; applyFilters(); });
  }
  for (const tile of $$('[data-state-filter]')) {
    tile.addEventListener('click', () => {
      filter.state = filter.state === tile.dataset.stateFilter ? '' : tile.dataset.stateFilter;
      applyFilters();
      if (filter.state) $('.feed')?.scrollIntoView({ block: 'start' });
    });
  }
  for (const sel of $$('[data-select]')) {
    sel.addEventListener('change', () => { filter[sel.dataset.select] = sel.value; applyFilters(); });
  }
  $('[data-clear-state]')?.addEventListener('click', () => { filter.state = ''; applyFilters(); });
  for (const btn of $$('[data-clear-all]')) {
    btn.addEventListener('click', () => {
      filter.topic = filter.state = filter.status = filter.time = filter.from = filter.to = '';
      for (const sel of $$('[data-select], [data-time-from], [data-time-to]')) sel.value = '';
      applyFilters();
    });
  }

  // ---------- states page: recolour the map by topic ----------
  const stateMap = $('[data-state-map]');
  for (const chip of $$('[data-map-topic]')) {
    chip.addEventListener('click', () => {
      const topic = chip.dataset.mapTopic;
      for (const c of $$('[data-map-topic]')) c.setAttribute('aria-pressed', String(c === chip));
      for (const tile of $$('.tile', stateMap)) {
        const has = (list) => { const items = (list || '').split(' ').filter(Boolean); return topic ? items.includes(topic) : items.length > 0; };
        const enacted = has(tile.dataset.enacted);
        tile.classList.toggle('e', enacted);
        tile.classList.toggle('m', !enacted && has(tile.dataset.moving));
      }
    });
  }

  // ---------- section tracking for the rail ----------
  const spies = $$('.toc a[data-spy]');
  if (spies.length && 'IntersectionObserver' in window) {
    const visible = new Set();
    const mark = () => {
      const first = spies.find((a) => visible.has(a.dataset.spy)) || null;
      for (const a of spies) a.classList.toggle('here', a === first);
    };
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) en.isIntersecting ? visible.add(en.target.id) : visible.delete(en.target.id);
      mark();
    }, { rootMargin: '-15% 0px -55% 0px' });
    for (const a of spies) { const el = document.getElementById(a.dataset.spy); if (el) io.observe(el); }
  }

  // ---------- remember which items have been opened ----------
  const seen = new Set(store.get('seen', []));
  for (const item of $$('.item[data-key]')) {
    if (seen.has(item.dataset.key)) item.classList.add('seen');
    item.addEventListener('toggle', () => {
      if (!item.open || seen.has(item.dataset.key)) return;
      seen.add(item.dataset.key);
      item.classList.add('seen');
      store.set('seen', [...seen].slice(-600));
    });
  }

  // ---------- copy link ----------
  for (const btn of $$('[data-copy]')) {
    btn.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(btn.dataset.copy); toast('Link copied'); } catch { toast('Could not copy'); }
    });
  }

  // Open the item named in the URL (#b12345), e.g. from a state page or the email.
  function openFromHash() {
    const el = location.hash.length > 1 ? document.getElementById(location.hash.slice(1)) : null;
    if (el?.matches?.('details.item')) {
      el.closest('details.related')?.setAttribute('open', '');
      el.open = true;
      el.scrollIntoView({ block: 'center' });
      $('summary', el)?.focus({ preventScroll: true });
    }
  }
  addEventListener('hashchange', openFromHash);
  openFromHash();

  // ---------- email preview ----------
  const mail = $('dialog.mail');
  function openMail() {
    if (!mail || mail.open) return;
    const frame = $('iframe', mail);
    if (!frame.src) frame.src = frame.dataset.src; // loaded on first open only
    mail.showModal();
  }
  if (mail) {
    for (const btn of $$('[data-open-mail]')) btn.addEventListener('click', openMail);
    $('[data-close-mail]', mail).addEventListener('click', () => mail.close());
    mail.addEventListener('click', (ev) => { if (ev.target === mail) mail.close(); });
    for (const btn of $$('[data-mail-size]', mail)) {
      btn.addEventListener('click', () => {
        $('.mail-stage', mail).classList.toggle('phone', btn.dataset.mailSize === 'phone');
        for (const b of $$('[data-mail-size]', mail)) b.setAttribute('aria-pressed', String(b === btn));
      });
    }

    // Schedule editor. Saving opens a pre-filled GitHub issue; a workflow there applies it for the repo owner.
    const sched = $('.sched', mail);
    if (sched) {
      const toggles = $$('[data-sched-toggle]', mail);
      const pressed = (b) => b.getAttribute('aria-pressed') === 'true';
      for (const t of toggles) {
        t.addEventListener('click', () => {
          sched.hidden = !sched.hidden;
          toggles[0].setAttribute('aria-expanded', String(!sched.hidden));
        });
      }
      for (const b of $$('[data-day]', sched)) b.addEventListener('click', () => b.setAttribute('aria-pressed', String(!pressed(b))));
      for (const b of $$('[data-sched-on]', sched)) {
        b.addEventListener('click', () => { for (const o of $$('[data-sched-on]', sched)) o.setAttribute('aria-pressed', String(o === b)); });
      }
      sched.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const days = $$('[data-day]', sched).filter(pressed).map((b) => b.dataset.day);
        const on = pressed($('[data-sched-on="1"]', sched));
        const note = $('[data-sched-note]', sched);
        if (on && !days.length) {
          note.textContent = 'Pick at least one day, or switch the email off.';
          note.classList.add('warn');
          return;
        }
        const body = `days: ${days.join(', ')}\nhour: ${$('select', sched).value}\nenabled: ${on}\n\nSubmit this issue to apply the change. Only the repository owner can change the schedule.`;
        window.open(`https://github.com/${sched.dataset.repo}/issues/new?title=${encodeURIComponent('Set email schedule')}&body=${encodeURIComponent(body)}`, '_blank', 'noopener');
        note.classList.remove('warn');
        note.textContent = 'Opened GitHub in a new tab. Submit the request there, then reload this page in about a minute to see the new schedule.';
      });
    }
  }

  // ---------- about ----------
  const about = $('dialog.about');
  const openAbout = () => { if (about && !about.open) about.showModal(); };
  if (about) {
    for (const btn of $$('[data-open-about]')) btn.addEventListener('click', openAbout);
    $('[data-close-about]', about).addEventListener('click', () => about.close());
    about.addEventListener('click', (ev) => { if (ev.target === about) about.close(); });
  }

  // ---------- search palette ----------
  const dialog = $('.palette');
  const input = $('input', dialog);
  const list = $('ul', dialog);
  let index = null;
  let results = [];
  let cursor = 0;
  const actions = [
    { k: 'action', t: 'Switch theme', d: 'Light or dark', run: toggleTheme, x: 'dark light mode appearance' },
    { k: 'action', t: 'Expand all', d: 'Open or close every item on this page', run: () => expandAll(), x: 'collapse open' },
    ...(mail ? [{ k: 'action', t: 'Preview email', d: "See today's email digest", run: openMail, x: 'mail newsletter' }] : []),
    ...(about ? [{ k: 'action', t: 'About', d: 'What this tracks and why', run: openAbout, x: 'purpose criteria topics' }] : []),
  ];

  async function openSearch() {
    if (dialog.open) return;
    dialog.showModal();
    input.value = '';
    search('');
    input.focus();
    if (!index) {
      try { index = (await (await fetch('/search.json')).json()).concat(actions); } catch { index = actions; }
      search(input.value);
    }
  }

  function score(entry, terms) {
    const title = entry.t.toLowerCase();
    const hay = `${title} ${entry.d} ${entry.x}`.toLowerCase();
    const compact = title.replace(/\s+/g, '');
    let total = 0;
    for (const term of terms) {
      if (title.startsWith(term) || compact.startsWith(term)) total += 6;
      else if (title.includes(term) || compact.includes(term)) total += 4;
      else if (hay.includes(term)) total += 1;
      else return 0;
    }
    return total + (entry.k === 'bill' ? 0 : 0.5);
  }

  function search(q) {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    const all = index || [];
    results = terms.length
      ? all.map((e) => [score(e, terms), e]).filter(([s]) => s > 0).sort((a, b) => b[0] - a[0]).slice(0, 40).map(([, e]) => e)
      : [...all.filter((e) => e.k === 'page'), ...all.filter((e) => e.k === 'topic'), ...all.filter((e) => e.k === 'action')];
    cursor = 0;
    list.replaceChildren(...results.map((e, i) => {
      const li = document.createElement('li');
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', String(i === 0));
      const a = document.createElement('a');
      a.href = e.u || '#';
      if (e.run) a.addEventListener('click', (ev) => { ev.preventDefault(); choose(e); });
      const b = document.createElement('b');
      b.textContent = e.t;
      const span = document.createElement('span');
      span.textContent = e.d;
      a.append(b, span);
      li.append(a);
      return li;
    }));
  }

  function choose(entry) {
    if (entry.run) { dialog.close(); entry.run(); } else location.href = entry.u;
  }

  function move(delta) {
    if (!results.length) return;
    cursor = (cursor + delta + results.length) % results.length;
    $$('li', list).forEach((li, i) => {
      li.setAttribute('aria-selected', String(i === cursor));
      if (i === cursor) li.scrollIntoView({ block: 'nearest' });
    });
  }

  input.addEventListener('input', () => search(input.value));
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown') { ev.preventDefault(); move(1); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); move(-1); }
    else if (ev.key === 'Enter' && results[cursor]) { ev.preventDefault(); choose(results[cursor]); }
  });
  dialog.addEventListener('click', (ev) => { if (ev.target === dialog) dialog.close(); });
  for (const btn of $$('[data-open-search]')) btn.addEventListener('click', openSearch);

  // ---------- keyboard ----------
  const rows = () => $$('.item:not(.filtered) > summary, .brow:not(.filtered), .drow').filter((el) => el.offsetParent !== null);
  function step(delta) {
    const all = rows();
    if (!all.length) return;
    const at = all.indexOf(document.activeElement);
    const next = all[Math.max(0, Math.min(all.length - 1, at === -1 ? (delta > 0 ? 0 : all.length - 1) : at + delta))];
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: 'nearest' });
  }
  function expandAll() {
    const items = $$('.item:not(.filtered)');
    if (!items.length) return;
    const open = !items.every((d) => d.open);
    if (open) $('details.related')?.setAttribute('open', '');
    for (const d of items) d.open = open;
  }

  addEventListener('keydown', (ev) => {
    if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') { ev.preventDefault(); dialog.open ? dialog.close() : openSearch(); return; }
    if (dialog.open || mail?.open || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (ev.target.closest?.('input, textarea, select, [contenteditable]')) return;
    const focused = document.activeElement;
    switch (ev.key) {
      case '/': ev.preventDefault(); openSearch(); break;
      case 'j': step(1); break;
      case 'k': step(-1); break;
      case 'o': if (focused?.matches?.('.item > summary')) { ev.preventDefault(); focused.click(); } break;
      case 'e': expandAll(); break;
      case 'Escape': if (filter.topic || filter.state) { filter.topic = filter.state = ''; applyFilters(); } break;
      case 'ArrowLeft': $('a[rel="prev"]')?.click(); break;
      case 'ArrowRight': $('a[rel="next"]')?.click(); break;
    }
  });

  // ---------- swipe between days on touch screens ----------
  let touch = null;
  addEventListener('touchstart', (ev) => { touch = ev.touches.length === 1 ? { x: ev.touches[0].clientX, y: ev.touches[0].clientY } : null; }, { passive: true });
  addEventListener('touchend', (ev) => {
    if (!touch || !$('[data-digest]')) return;
    const dx = ev.changedTouches[0].clientX - touch.x;
    const dy = ev.changedTouches[0].clientY - touch.y;
    touch = null;
    if (Math.abs(dx) < 90 || Math.abs(dy) > 50) return;
    $(dx > 0 ? 'a[rel="prev"]' : 'a[rel="next"]')?.click();
  }, { passive: true });
})();
