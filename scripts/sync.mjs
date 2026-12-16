#!/usr/bin/env node
// Same as the "Sync now" button, from your terminal:  npm run sync   (reads .env)
import { syncNow } from '../lib/sync.js';

const r = await syncNow();
console.log(`${r.queued} new finding(s) in the review queue; ${r.renewed} monitor(s) renewed for 30 days.`);
for (const d of r.drafts) console.log(`  - ${d.type} ${d.id}`);
if (r.ended.length) console.log(`! ${r.ended.length} monitor(s) had already ended. Run: npm run setup-monitors`);
