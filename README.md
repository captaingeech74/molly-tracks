# Molly Tracks

A daily digest of US state data-privacy legislation: Daniel's Law, data broker registries,
automated license plate readers (ALPR) and comprehensive consumer privacy acts.

Live site: https://molly-tracks.vercel.app

## How it runs

Nothing runs on a personal computer. Everything is driven from this repository.

| When | What | Where |
|---|---|---|
| Daily, 10:00 UTC | `scripts/fetch.mjs` searches LegiScan, fetches new or changed bills, diffs them against `data/bills/`, writes `data/events/<date>.json`, and commits | `.github/workflows/daily.yml` |
| Every push | Vercel runs `scripts/build.mjs` and publishes `dist/` | `vercel.json` |
| Mon, Wed, Fri at 7am Central | `scripts/email.mjs` emails everything since the previous email | `.github/workflows/email.yml` |

There are no dependencies: the scripts use only Node's standard library.

## Settings

`config.json` holds everything adjustable:

- `email.days`, `email.hourLocal`, `email.enabled`: the email schedule. If the hour changes,
  update the cron hours in `.github/workflows/email.yml` to match.
- `topics[].queries`: the LegiScan full-text searches for each topic.
- `topics[].strong`: patterns that mark a bill as clearly on-topic from its title or summary.
  Bills that only match in their full text are shown under "Possibly related".
- `limits`: fetch caps and the monthly LegiScan query budget.

## Secrets (GitHub Actions)

- `LEGISCAN_API_KEY`: free key from legiscan.com
- `RESEND_API_KEY`: free key from resend.com
- `DIGEST_EMAIL_TO`: where the digest is sent

## Data layout

- `data/bills/<id>.json`: latest snapshot of each tracked bill
- `data/events/<date>.json`: what changed on that day's run
- `data/summaries/<id>.json`: optional AI-written `{ summary, why, relevant, topics }` for a bill
- `data/digests/<date>.json`: optional `{ lede }` one-line headline for a day
- `data/index.json`, `data/status.json`, `data/email-state.json`: bookkeeping

## Working on it

```bash
node scripts/dev-fixture.mjs
DATA_DIR=.fixture/data DIST_DIR=.fixture/dist node scripts/build.mjs
node scripts/dev-server.mjs .fixture/dist 4173
```

Legislative data is from LegiScan and licensed CC BY 4.0. Nothing here is legal advice.
