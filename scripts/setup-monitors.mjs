#!/usr/bin/env node
// Create Telem monitors and record monitor_id -> target in KV so a sync can map changes back to predictions.
//   npm run setup-monitors              (reads .env)
//   npm run setup-monitors -- --webhook https://your-app.vercel.app/api/webhook
//   npm run setup-monitors:dry          (print what would be created)
import { readFileSync } from 'node:fs';
import { monitorSpec, telem, TelemError } from '../lib/telem.js';
import * as kv from '../lib/kv.js';

const args = process.argv.slice(2);
const dry = args.includes('--dry-run');
const webhook = args.includes('--webhook') ? args[args.indexOf('--webhook') + 1] : undefined;
const MAX = 10; // Telem: 10 live agent monitors per project

const data = JSON.parse(readFileSync(new URL('../data/predictions.json', import.meta.url), 'utf8'));

// Priority: evidence monitors for predictions due soonest, then people (new predictions).
const evidence = data.predictions
  .filter((p) => p.monitor_query && ['open', 'unclear'].includes(p.status))
  .sort((a, b) => a.deadline.localeCompare(b.deadline))
  .map((p) => ({ kind: 'evidence', id: p.id, query: p.monitor_query }));
const people = data.people
  .filter((p) => p.monitor_query)
  .map((p) => ({ kind: 'person', id: p.id, query: p.monitor_query }));
const plan = [...evidence, ...people];

if (plan.length > MAX) console.warn(`! ${plan.length} monitors planned; only the first ${MAX} fit in one Telem project.`);

const existing = dry ? {} : await kv.hgetall(kv.KEYS.monitors);
// Monitors that ended (no sync for 30+ days) are dropped from the map and recreated.
if (!dry) {
  const live = new Set();
  let cursor = null;
  do {
    const page = await telem('GET', '/v1/monitors', { params: { tag: 'ceo-scoreboard', limit: 200, cursor } });
    for (const m of page.monitors || page.data || []) if (m.status !== 'ended') live.add(m.id);
    cursor = page.next_cursor;
  } while (cursor);
  for (const id of Object.keys(existing)) {
    if (!live.has(id)) { await kv.hdel(kv.KEYS.monitors, id); delete existing[id]; }
  }
}
const done = new Set(Object.values(existing).map((t) => `${t.kind}:${t.id}`));
const stamp = new Date().toISOString().slice(0, 10);

for (const t of plan.slice(0, MAX)) {
  const spec = monitorSpec(t.kind, t.id, t.query, webhook);
  spec.idempotency_key += `-${stamp}`; // new key so a recreated monitor isn't a replay of the ended one
  if (dry) { console.log(JSON.stringify(spec)); continue; }
  if (done.has(`${t.kind}:${t.id}`)) { console.log(`= ${t.kind} ${t.id} (exists)`); continue; }
  try {
    const m = await telem('POST', '/v1/monitors', { body: spec });
    await kv.hset(kv.KEYS.monitors, m.id, { kind: t.kind, id: t.id });
    console.log(`+ ${t.kind} ${t.id} -> ${m.id}`);
  } catch (e) {
    console.error(`! ${t.kind} ${t.id}: ${e.message}`);
    if (e instanceof TelemError && e.code === 'project_limit') break;
  }
}
