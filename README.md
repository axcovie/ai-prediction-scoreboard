# AI Prediction Scoreboard

Dated, public AI predictions from tech CEOs, graded against what happened, with sources. Telem Monitors watch for new predictions and for evidence on open ones. A person approves every change before it reaches the public board.

## Deploy to Vercel (about 10 minutes)

1. Push this folder to a GitHub repo and click **Add New → Project** in Vercel. No framework preset is needed, because `vercel.json` sets the build.
2. In the project, open **Storage → Marketplace → Upstash (Redis)** and connect it. This adds `KV_REST_API_URL` and `KV_REST_API_TOKEN`.
3. Add these environment variables (see `.env.example`):
   - `TELEM_API_KEY`: from https://telem.ai
   - `ADMIN_TOKEN`: any long random string. It protects the review queue and the Sync button.
4. Deploy. The board works right away from `data/predictions.json`, even before Telem or Redis are set up.
5. Create the monitors, once, from your machine:
   ```bash
   cp .env.example .env   # fill in TELEM_API_KEY and the KV_* values from Vercel
   npm run setup-monitors:dry   # preview
   npm run setup-monitors
   ```
6. Whenever you want fresh data, open `https://<your-app>.vercel.app/admin.html`, enter your `ADMIN_TOKEN`, and click **Sync now**. Then approve or reject each finding. You can also run `npm run sync` from your terminal.

## Updating by hand

Nothing runs on a schedule in this project. A sync:
1. Pulls everything the monitors found since your last sync into the review queue. Telem keeps findings in its change feed until you read them, so syncing rarely doesn't lose anything.
2. Extends every monitor's lifetime by 30 days.

**Sync at least once every 30 days.** Telem ends a monitor 30 days after its last renewal. If that happens, the sync result says so, and `npm run setup-monitors` recreates the ended monitors.

The monitors themselves still search on Telem's side between your syncs. That's how Telem Monitors work, and it uses credits. The cadence is set low to save credits: daily for people, weekly for evidence. You can change it in `lib/telem.js` before running setup.

## Where Telem is used

| Step | What it does | Telem endpoint |
|---|---|---|
| `npm run setup-monitors` (once) | Creates the 10 monitors and saves which prediction or person each one watches | `POST /v1/monitors` |
| Sync now / `npm run sync` | Reads everything the monitors found since the last sync into the review queue | `GET /v1/monitors/changes` |
| (same sync) | Keeps each monitor alive for another 30 days | `GET /v1/monitors`, `PATCH /v1/monitors/{id}` |
| `api/webhook.js` (optional) | Receives findings pushed by Telem instead of pulling them | Telem webhook, signed |

The public page itself never calls Telem. It shows the data in `data/predictions.json` plus whatever you've approved.

## "Re-running" the monitors

You don't re-run monitors. Once created, they search on Telem's servers on their own cadence (daily for people, weekly for evidence) until they expire. To see what they've found, **sync**: click **Sync now** on `/admin.html` or run `npm run sync`. To make them search more often, delete them in Telem, change `frequency` in `lib/telem.js` (`1h`, `6h`, `12h`, `1d` or `7d`), and run `npm run setup-monitors` again. If more than 30 days pass without a sync, the monitors expire; the next sync tells you, and `npm run setup-monitors` recreates them.

## How it fits together

```
data/predictions.json    the seed board: people, predictions, grades, sources (edit by PR)
site/template.html       the public page; scripts/build.mjs bakes the data in -> public/index.html
public/admin.html        review queue UI (noindex)
api/predictions.js       GET  board = seed + approved verdicts/new rows from Redis (cached 5 min)
api/admin/sync.js        POST the "Sync now" button: change feed -> review drafts, renews monitors
api/admin/queue.js       GET/POST list, approve or reject drafts (Bearer ADMIN_TOKEN)
api/webhook.js           POST optional, off by default: push mode if you ever want it (npm i @telemai/sdk)
scripts/sync.mjs         npm run sync: the same as the button, from your terminal
lib/                     Telem client, detection, Redis client, board merge logic
scripts/setup-monitors.mjs  creates monitors and stores monitor_id -> target in Redis
tests/                   npm test (Node's built-in runner, fakes for Telem and Redis)
```

There are two kinds of monitors, 10 in total, which is Telem's per-project limit for agent monitors:
- **Person monitors (7)** watch leaders for new dated predictions. All 10 slots are in use, so Mustafa Suleyman (`"monitor_query": null` in `data/predictions.json`) is not watched. To change that, add a query there and set someone else's to `null`. A finding becomes a "new prediction" draft. You write the plain-words claim and the deadline before it's added.
- **Evidence monitors (3)** watch open or uncallable predictions for signs they happened, partly happened or were abandoned. A finding becomes a "verdict" draft. You confirm the grade and write the public note.

Telem documents the change envelope but not the exact shape of `after`, so `lib/detect.js` reads it defensively. After your first real sync, look at one raw change and tighten the parser if needed.

## Favicon and link preview

`public/favicon.ico`, `favicon.png` and `apple-touch-icon.png` are a prompt and cursor on a dark tile. `public/og.png` (1200×630) is the picture shown when the link is shared. Preview images need a full address, so the build uses Vercel's production domain. Set `SITE_URL` (for example `https://example.com`) to use a different one.

## Grading rules (shown on the site)

| Grade | Meaning |
|---|---|
| Hit | Happened by the deadline as stated. Marked "self-reported" if only the company confirms it. |
| Partly | Happened in a narrower form, or only in some places. |
| Missed | The deadline passed and it clearly didn't happen. |
| Can't call | The deadline passed, but there's no agreed test or the numbers were never reported. |
| Open | The deadline hasn't arrived yet. |

House rules: grade the claim as it was said, hedges included. Every row needs a date and a public source. Quotes stay under 15 words. Treat every company the same way. Corrections with a link get priority.
