// Tiny Upstash Redis REST client (works with Vercel's Upstash/KV marketplace integration).
// Env: KV_REST_API_URL + KV_REST_API_TOKEN, or UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN.

const url = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

export const kvConfigured = () => Boolean(url() && token());

export async function cmd(...args) {
  if (!kvConfigured()) throw new Error('KV not configured: add the Upstash Redis integration in Vercel.');
  const res = await fetch(url(), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args.map(String)),
  });
  const json = await res.json();
  if (!res.ok || json.error) throw new Error(`KV ${args[0]} failed: ${json.error || res.status}`);
  return json.result;
}

export const get = async (key) => {
  const v = await cmd('GET', key);
  return v == null ? null : JSON.parse(v);
};
export const set = (key, value) => cmd('SET', key, JSON.stringify(value));
export const hgetall = async (key) => {
  const flat = (await cmd('HGETALL', key)) || [];
  const out = {};
  for (let i = 0; i < flat.length; i += 2) out[flat[i]] = JSON.parse(flat[i + 1]);
  return out;
};
export const hset = (key, field, value) => cmd('HSET', key, field, JSON.stringify(value));
export const hdel = (key, field) => cmd('HDEL', key, field);
// SADD returns 1 if the member is new, 0 if it was already there: a cheap dedupe.
export const addOnce = async (key, member) => (await cmd('SADD', key, member)) === 1;

export const KEYS = {
  cursor: 'telem:cursor',      // last change-feed cursor
  seen: 'telem:seen',          // set of processed change keys
  monitors: 'telem:monitors',  // hash monitor_id -> {kind, id}
  queue: 'review:queue',       // hash draft_id -> candidate awaiting review
  overrides: 'board:overrides',// hash prediction_id -> approved verdict changes
  added: 'board:added',        // hash prediction_id -> approved new predictions
};
