import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as kv from './kv.js';
import { candidate } from './detect.js';

export const STATUSES = ['hit', 'partly', 'missed', 'unclear', 'open'];

export function baseData() {
  return JSON.parse(readFileSync(join(process.cwd(), 'data', 'predictions.json'), 'utf8'));
}

/** Base data from the repo plus verdicts and rows approved in the review queue. */
export async function board() {
  const data = baseData();
  if (!kv.kvConfigured()) return { ...data, live: false };
  const [overrides, added] = await Promise.all([kv.hgetall(kv.KEYS.overrides), kv.hgetall(kv.KEYS.added)]);
  const predictions = data.predictions.map((p) => {
    const o = overrides[p.id];
    if (!o) return p;
    return { ...p, ...o.fields, evidence: [...p.evidence, ...(o.evidence || [])] };
  });
  const known = new Set(predictions.map((p) => p.id));
  for (const [id, p] of Object.entries(added)) if (!known.has(id)) predictions.push(p);
  return { ...data, predictions, live: true };
}

/** Queue review candidates from a batch of Telem changes. Returns the drafts created. */
export async function ingest(changes) {
  const monitors = await kv.hgetall(kv.KEYS.monitors);
  const created = [];
  for (const ch of changes || []) {
    const c = candidate(ch, monitors[ch.monitor_id]);
    if (!c) continue;
    // One draft per prediction per verdict, and per source URL for new predictions.
    const key = c.type === 'verdict' ? `v:${c.prediction_id}:${c.suggested_status}` : `n:${c.person}:${c.url}`;
    if (!(await kv.addOnce(kv.KEYS.seen, key))) continue;
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const draft = { id, key, created: new Date().toISOString(), ...c };
    await kv.hset(kv.KEYS.queue, id, draft);
    created.push(draft);
  }
  return created;
}

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

/** Apply a reviewer's decision. Nothing reaches the public board without this. */
export async function decide(id, action, edits = {}) {
  const draft = (await kv.hgetall(kv.KEYS.queue))[id];
  if (!draft) throw Object.assign(new Error('No such draft'), { status: 404 });
  if (action === 'approve' && draft.type === 'verdict') {
    const status = edits.status || draft.suggested_status;
    if (!STATUSES.includes(status)) throw Object.assign(new Error('Bad status'), { status: 400 });
    if (!edits.reasoning) throw Object.assign(new Error('Write "Our call" before approving'), { status: 400 });
    const url = edits.url || draft.url;
    if (!url) throw Object.assign(new Error('A verdict needs a source URL'), { status: 400 });
    const prev = (await kv.hgetall(kv.KEYS.overrides))[draft.prediction_id] || { evidence: [] };
    const resolved = status === 'open' ? null
      : (edits.resolved_on || draft.evidence_date || new Date().toISOString().slice(0, 10));
    await kv.hset(kv.KEYS.overrides, draft.prediction_id, {
      fields: { status, resolved_on: resolved, reasoning: edits.reasoning, self_reported: Boolean(edits.self_reported) },
      evidence: [...prev.evidence, {
        date: edits.evidence_date || draft.evidence_date || resolved,
        text: edits.evidence_text || 'See source.',
        label: edits.source_label || 'Source',
        url,
      }],
    });
  } else if (action === 'approve' && draft.type === 'new_prediction') {
    if (!edits.claim || !edits.deadline) {
      throw Object.assign(new Error('New predictions need an edited claim and a deadline (YYYY-MM-DD)'), { status: 400 });
    }
    const pid = `${draft.person}-${slug(edits.claim)}`;
    await kv.hset(kv.KEYS.added, pid, {
      id: pid, person: draft.person, company: edits.company || null, claim: edits.claim, quote: edits.quote || null,
      said_on: edits.said_on || draft.said_on, where: edits.where || 'See source',
      said_source: { label: edits.source_label || 'Source', url: draft.url },
      deadline: edits.deadline, deadline_label: edits.deadline_label || edits.deadline,
      status: 'open', resolved_on: null, self_reported: false,
      evidence: [], reasoning: edits.reasoning || 'Not due yet.', monitor_query: null,
    });
  } else if (action !== 'reject') {
    throw Object.assign(new Error('action must be approve or reject'), { status: 400 });
  }
  await kv.hdel(kv.KEYS.queue, id);
  return { ok: true, id, action };
}
