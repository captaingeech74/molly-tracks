// Molly Tracks: theme, topic filters, keyboard navigation and the search palette.
(() => {
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  // ---------- theme ----------
  $('[data-theme-toggle]')?.addEventListener('click', () => {
    const root = document.documentElement;
    const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    root.dataset.theme = dark ? 'light' : 'dark';
    try { localStorage.setItem('theme', root.dataset.theme); } catch {}
  });

  // ---------- filters (topic chips + selects) ----------
  const state = { topic: '', state: '', status: '' };
  function applyFilters() {
    const rows = $$('.item, .brow[data-topics]');
    let shown = 0;
    for (const el of rows) {
      const topics = (el.dataset.topics || '').split(' ');
      let ok = !state.topic || topics.includes(state.topic);
      if (ok && state.state && el.dataset.state) ok = el.dataset.state === state.state;
      if (ok && state.status && el.dataset.status !== undefined) {
        ok = state.status === 'open' ? el.dataset.open === '1' : el.dataset.status === state.status;
      }
      el.classList.toggle('filtered', !ok);
      if (ok) shown++;
    }
    // Hide section headings left with nothing under them.
    for (const sec of $$('.sec')) {
      const kids = $$('.item, .brow[data-topics]', sec);
      if (kids.length) sec.classList.toggle('filtered', kids.every((k) => k.classList.contains('filtered')));
    }
    const none = $('[data-none]');
    if (none) none.hidden = shown > 0;
  }
  for (const chip of $$('[data-filter]')) {
    chip.addEventListener('click', () => {
      state.topic = chip.dataset.filter;
      for (const c of $$('[data-filter]')) c.setAttribute('aria-pressed', String(c.dataset.filter === state.topic));
      applyFilters();
    });
  }
  for (const sel of $$('[data-select]')) {
    sel.addEventListener('change', () => { state[sel.dataset.select] = sel.value; applyFilters(); });
  }

  // Open the item named in the URL (#b12345), e.g. from a state page or the email.
  function openFromHash() {
    const el = location.hash.length > 1 ? document.getElementById(location.hash.slice(1)) : null;
    if (el?.matches('details')) {
      el.closest('details.related')?.setAttribute('open', '');
      el.open = true;
      el.scrollIntoView({ block: 'center' });
      $('summary', el)?.focus({ preventScroll: true });
    }
  }
  addEventListener('hashchange', openFromHash);
  openFromHash();

  // ---------- search palette ----------
  const dialog = $('.palette');
  const input = $('input', dialog);
  const list = $('ul', dialog);
  let index = null;
  let results = [];
  let cursor = 0;

  async function openSearch() {
    if (dialog.open) return;
    dialog.showModal();
    input.value = '';
    render([]);
    input.focus();
    if (!index) {
      try { index = await (await fetch('/search.json')).json(); } catch { index = []; }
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
    if (!index) return render([]);
    results = terms.length
      ? index.map((e) => [score(e, terms), e]).filter(([s]) => s > 0).sort((a, b) => b[0] - a[0]).slice(0, 40).map(([, e]) => e)
      : index.filter((e) => e.k === 'topic').concat(index.filter((e) => e.k === 'day').slice(0, 5));
    cursor = 0;
    render(results);
  }

  function render(items) {
    list.replaceChildren(...items.map((e, i) => {
      const li = document.createElement('li');
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', String(i === cursor));
      const a = document.createElement('a');
      a.href = e.u;
      const b = document.createElement('b');
      b.textContent = e.t;
      const span = document.createElement('span');
      span.textContent = e.d;
      a.append(b, span);
      li.append(a);
      return li;
    }));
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
    else if (ev.key === 'Enter' && results[cursor]) { ev.preventDefault(); location.href = results[cursor].u; }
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

  addEventListener('keydown', (ev) => {
    if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') { ev.preventDefault(); dialog.open ? dialog.close() : openSearch(); return; }
    if (dialog.open || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (ev.target.closest('input, textarea, select, [contenteditable]')) return;
    const focused = document.activeElement;
    switch (ev.key) {
      case '/': ev.preventDefault(); openSearch(); break;
      case 'j': step(1); break;
      case 'k': step(-1); break;
      case 'o': if (focused?.matches('.item > summary')) { ev.preventDefault(); focused.click(); } break;
      case 'e': {
        const items = $$('.item:not(.filtered)');
        const open = !items.every((d) => d.open);
        if (open) $('details.related')?.setAttribute('open', '');
        for (const d of items) d.open = open;
        break;
      }
      case 'ArrowLeft': $('a[rel="prev"]')?.click(); break;
      case 'ArrowRight': $('a[rel="next"]')?.click(); break;
    }
  });
})();
