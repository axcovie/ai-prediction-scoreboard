import { timingSafeEqual } from 'node:crypto';

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...headers } });

export function bearerOk(request, secret) {
  if (!secret) return false;
  const got = Buffer.from((request.headers.get('authorization') || '').replace(/^Bearer\s+/i, ''));
  const want = Buffer.from(secret);
  return got.length === want.length && timingSafeEqual(got, want);
}

export const fail = (e) => json({ error: e.message }, e.status || 500);
