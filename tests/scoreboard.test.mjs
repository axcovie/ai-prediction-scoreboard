import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

// ---- fakes: an in-memory Upstash REST server and a scripted Telem API ----
const store = new Map();
const telemPages = [];
const patched = [];
let monitorList = [{ id: 'mon_ev', status: 'active' }, { id: 'mon_p', status: 'active' }, { id: 'mon_old', status: 'ended' }];
const redis = ([c, ...a]) => {
  const h = (k) => store.get(k) || store.set(k, new Map()).get(k);
  const s = (k) => store.get(k) || store.set(k, new Set()).get(k);
  switch (c) {
    case 'GET': return store.get(a[0]) ?? null;
    case 'SET': store.set(a[0], a[1]); return 'OK';
    case 'HSET': h(a[0]).set(a[1], a[2]); return 1;
    case 'HDEL': return h(a[0]).delete(a[1]) ? 1 : 0;
    case 'HGETALL': return [...h(a[0]).entries()].flat();
    case 'SADD': { const set = s(a[0]); const n = set.has(a[1]) ? 0 : 1; set.add(a[1]); return n; }
    default: throw new Error('unsupported ' + c);
  }
};
globalThis.fetch = async (url, opts = {}) => {
  if (url === 'https://kv.test') {
    return new Response(JSON.stringify({ result: redis(JSON.parse(opts.body)) }));
  }
  if (String(url).startsWith('https://telem.test/v1/monitors/changes')) {
    return new Response(JSON.stringify(telemPages.shift() || { changes: [], next_cursor: null }));
  }
  if (String(url).startsWith('https://telem.test/v1/monitors?')) {
    return new Response(JSON.stringify({ monitors: monitorList, next_cursor: null }));
  }
  if (opts.method === 'PATCH' && String(url).startsWith('https://telem.test/v1/monitors/')) {
    patched.push([String(url).split('/').pop(), JSON.parse(opts.body)]);
    return new Response(JSON.stringify({}));
  }
  throw new Error('unexpected fetch ' + url);
};
Object.assign(process.env, {
  KV_REST_API_URL: 'https://kv.test', KV_REST_API_TOKEN: 't', TELEM_API_KEY: 'k',
  TELEM_BASE_URL: 'https://telem.test', ADMIN_TOKEN: 'admin-secret',
});

const { candidate } = await import('../lib/detect.js');
const { ingest, decide, board, baseData } = await import('../lib/board.js');
const kv = await import('../lib/kv.js');
const sync = await import('../api/admin/sync.js');
const admin = await import('../api/admin/queue.js');
const webhook = await import('../api/webhook.js');
const { monitorSpec } = await import('../lib/telem.js');

const req = (url, { token, method = 'GET', body } = {}) =>
  new Request('https://x.test' + url, { method, body: body && JSON.stringify(body),
    headers: token ? { authorization: `Bearer ${token}` } : {} });

beforeEach(async () => {
  store.clear();
  await kv.hset(kv.KEYS.monitors, 'mon_ev', { kind: 'evidence', id: 'altman-ai-researcher-2028' });
  await kv.hset(kv.KEYS.monitors, 'mon_p', { kind: 'person', id: 'huang' });
});

test('seed data is complete and consistent', () => {
  const d = baseData();
  const people = new Set(d.people.map((p) => p.id));
  const ids = d.predictions.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const p of d.predictions) {
    assert.ok(people.has(p.person), p.id);
    assert.ok(['hit', 'partly', 'missed', 'unclear', 'open'].includes(p.status), p.id);
    assert.match(p.said_source.url, /^https:\/\//, p.id);
    assert.ok(Array.isArray(p.evidence) && p.reasoning, p.id);
    for (const e of p.evidence) {
      assert.match(e.url, /^https:\/\//, p.id);
      assert.ok(e.text && e.label && (e.date || e.date_label), p.id);
    }
    assert.ok(d.companies.some((c) => c.id === p.company), `unknown company: ${p.id}`);
    assert.ok(!p.quote || p.quote.split(/\s+/).length < 15, `quote too long: ${p.id}`);
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(p.said_on) && /^\d{4}-\d{2}-\d{2}$/.test(p.deadline), p.id);
    assert.ok(p.said_on < p.deadline, p.id);
    if (p.status === 'open') assert.ok(p.deadline > d.updated, `open but past deadline: ${p.id}`);
    if (['hit', 'missed', 'partly'].includes(p.status)) assert.ok(p.resolved_on, p.id);
  }
  const monitors = [...d.predictions, ...d.people].filter((x) => x.monitor_query).length;
  assert.ok(monitors <= 10, 'Telem allows 10 live agent monitors per project');
});

test('monitor tags satisfy Telem rules', () => {
  for (const kind of ['person', 'evidence']) {
    const spec = monitorSpec(kind, 'anthropic-something-very-long-id-here', 'q');
    for (const t of spec.tags) assert.match(t, /^[a-z0-9_-]{1,32}$/);
  }
});

test('detects verdicts and new predictions from varied shapes', () => {
  const ev = { kind: 'evidence', id: 'x' }, pe = { kind: 'person', id: 'huang' };
  assert.equal(candidate({ kind: 'value_changed', after: { outcome: 'Happened' } }, ev).suggested_status, 'hit');
  assert.equal(candidate({ kind: 'entity_added', after: { attrs: { outcome: { value: 'abandoned' } } } }, ev).suggested_status, 'missed');
  assert.equal(candidate({ kind: 'value_changed', after: { outcome: 'not_yet' } }, ev), null);
  assert.equal(candidate({ kind: 'run', after: { outcome: 'happened' } }, ev), null);
  assert.equal(candidate({ kind: 'fact_added', after: { prediction: 'AGI by 2030' } }, pe), null, 'needs a source');
  const n = candidate({ kind: 'fact_added', after: { attributes: [{ name: 'prediction', value: 'AGI by 2030' }, { name: 'source_url', value: 'https://a' }] } }, pe);
  assert.equal(n.type, 'new_prediction');
});

test('manual sync requires the admin token, pages the feed, dedupes, queues, and renews', async () => {
  assert.equal((await sync.POST(req('/api/admin/sync', { method: 'POST' }))).status, 401);
  assert.equal((await sync.POST(req('/api/admin/sync', { method: 'POST', token: 'wrong-token!' }))).status, 401);
  const change = { seq: 1, kind: 'value_changed', monitor_id: 'mon_ev', after: { outcome: 'happened', evidence_url: 'https://openai.com/x', evidence_date: '2028-02-01' } };
  telemPages.push({ changes: [change, { ...change, seq: 2 }], next_cursor: 'c1', watermark: 'c2' });
  telemPages.push({ changes: [{ seq: 3, kind: 'fact_added', monitor_id: 'mon_unknown', after: { outcome: 'happened' } }], next_cursor: 'c2', watermark: 'c2' });
  const res = await (await sync.POST(req('/api/admin/sync', { method: 'POST', token: 'admin-secret' }))).json();
  assert.equal(res.queued, 1);
  assert.equal(await kv.get(kv.KEYS.cursor), 'c2');
  assert.equal(res.renewed, 2);
  assert.deepEqual(res.ended, ['mon_old']);
  assert.deepEqual(patched.map(([id, b]) => [id, b.ttl]), [['mon_ev', '30d'], ['mon_p', '30d']]);
});

test('nothing reaches the board until approved; approval applies the verdict', async () => {
  const [draft] = await ingest([{ seq: 9, kind: 'value_changed', monitor_id: 'mon_ev', after: { outcome: 'partly', evidence_url: 'https://e.test' } }]);
  let p = (await board()).predictions.find((x) => x.id === 'altman-ai-researcher-2028');
  assert.equal(p.status, 'open');
  assert.equal((await admin.POST(req('/api/admin/queue', { method: 'POST', body: { id: draft.id, action: 'approve' } }))).status, 401);
  const ok = await admin.POST(req('/api/admin/queue', { token: 'admin-secret', method: 'POST',
    body: { id: draft.id, action: 'approve', edits: { status: 'partly', reasoning: 'Checked.', evidence_text: 'OpenAI announced it.', source_label: 'OpenAI', resolved_on: '2028-03-31' } } }));
  assert.equal(ok.status, 200);
  p = (await board()).predictions.find((x) => x.id === 'altman-ai-researcher-2028');
  assert.equal(p.status, 'partly');
  assert.equal(p.reasoning, 'Checked.');
  assert.ok(p.evidence.some((e) => e.url === 'https://e.test' && e.text === 'OpenAI announced it.'));
  const q = await (await admin.GET(req('/api/admin/queue', { token: 'admin-secret' }))).json();
  assert.equal(q.drafts.length, 0);
});

test('new predictions need an edited claim and deadline before they are added', async () => {
  const [draft] = await ingest([{ seq: 5, kind: 'fact_added', monitor_id: 'mon_p', after: { prediction: 'AI will design chips by 2027', source_url: 'https://n.test', deadline: '2027' } }]);
  await assert.rejects(decide(draft.id, 'approve', {}), /deadline/);
  await decide(draft.id, 'approve', { claim: 'AI will design most new chips by 2027.', deadline: '2027-12-31', said_on: '2026-12-01' });
  const added = (await board()).predictions.find((x) => x.person === 'huang' && x.status === 'open' && x.said_source.url === 'https://n.test');
  assert.ok(added);
  assert.equal(added.deadline, '2027-12-31');
});

test('webhook fails closed without verification', async () => {
  const r = await webhook.POST(new Request('https://x.test/api/webhook', { method: 'POST', body: '{}' }));
  assert.ok([401, 503].includes(r.status));
});

test('no scheduled jobs are configured', () => {
  const v = JSON.parse(readFileSync('vercel.json', 'utf8'));
  assert.equal(v.crons, undefined);
  assert.ok(!existsSync('api/cron'));
});

test('verdict approval requires reasoning', async () => {
  const [draft] = await ingest([{ seq: 21, kind: 'value_changed', monitor_id: 'mon_ev', after: { outcome: 'happened', evidence_url: 'https://z.test' } }]);
  await assert.rejects(decide(draft.id, 'approve', {}), /Our call/);
});

test('build bakes data into the page and picks up images by id', () => {
  writeFileSync('public/images/people/musk.png', 'x');
  writeFileSync('public/images/logos/not-a-company.svg', 'x');
  let out;
  try { out = execFileSync('node', ['scripts/build.mjs']).toString(); }
  finally { rmSync('public/images/people/musk.png'); rmSync('public/images/logos/not-a-company.svg'); }
  const html = readFileSync('public/index.html', 'utf8');
  assert.ok(html.includes('images/people/musk.png'));
  assert.match(out, /not matched.*not-a-company/);
  execFileSync('node', ['scripts/build.mjs']);
  assert.ok(readFileSync('public/index.html', 'utf8').includes('images/people/musk.')); // the real photo
  assert.ok(!html.includes('__DATA__') && !html.includes('__ASSETS__'));
  assert.ok(html.includes('musk-million-robotaxis-2020'));
  assert.ok(existsSync('public/admin.html'));
});
