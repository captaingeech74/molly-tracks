// Minimal LegiScan Pull API client. The API key is never logged or included in errors.
const BASE = 'https://api.legiscan.com/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class LegiScan {
  constructor(key, { pauseMs = 120 } = {}) {
    if (!key) throw new Error('LEGISCAN_API_KEY is not set');
    this.key = key.trim();
    this.pauseMs = pauseMs;
    this.count = 0; // queries spent this run
  }

  async call(op, params = {}) {
    const url = new URL(BASE);
    url.searchParams.set('key', this.key);
    url.searchParams.set('op', op);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));

    let lastError;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        this.count++;
        const res = await fetch(url, { signal: AbortSignal.timeout(45000), headers: { accept: 'application/json' } });
        if (res.status >= 500 || res.status === 429) throw new Error(`HTTP ${res.status}`);
        if (!res.ok) throw Object.assign(new Error(`LegiScan ${op}: HTTP ${res.status}`), { fatal: true });
        const data = await res.json();
        if (data.status !== 'OK') {
          const message = data.alert?.message || 'unknown API error';
          throw Object.assign(new Error(`LegiScan ${op}: ${message}`), { fatal: true });
        }
        await sleep(this.pauseMs);
        return data;
      } catch (err) {
        lastError = err;
        if (err.fatal) break;
        await sleep(1500 * attempt);
      }
    }
    // Strip anything that could echo the request URL.
    throw new Error(String(lastError?.message || lastError).replace(/key=[^&\s]+/g, 'key=***'));
  }

  // Full-text search returning { bill_id, change_hash, relevance } for every page.
  async searchRaw({ query, state = 'ALL', year = 2, maxPages = 5 }) {
    const out = [];
    let page = 1;
    let pageTotal = 1;
    do {
      const data = await this.call('getSearchRaw', { state, query, year, page });
      const sr = data.searchresult || {};
      const summary = sr.summary || {};
      const rows = Array.isArray(sr.results)
        ? sr.results
        : Object.entries(sr).filter(([k]) => k !== 'summary').map(([, v]) => v);
      for (const r of rows) {
        if (r && r.bill_id) out.push({ bill_id: Number(r.bill_id), change_hash: r.change_hash || '', relevance: Number(r.relevance) || 0 });
      }
      pageTotal = Number(summary.page_total) || 1;
      page++;
    } while (page <= pageTotal && page <= maxPages);
    return out;
  }

  async getBill(id) {
    const data = await this.call('getBill', { id });
    if (!data.bill) throw new Error(`LegiScan getBill ${id}: empty response`);
    return data.bill;
  }
}
