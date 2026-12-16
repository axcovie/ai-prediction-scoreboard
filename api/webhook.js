import { ingest } from '../lib/board.js';
import { json, fail } from '../lib/http.js';

// Optional push mode: Telem POSTs {"type":"agent.changes", ...} here.
// Signatures are verified with the official SDK against the raw body; unsigned requests get 401.
async function verifier() {
  try {
    const sdk = await import('@telemai/sdk');
    return sdk.verifyWebhook || sdk.default?.verifyWebhook || null;
  } catch {
    return null;
  }
}

export async function POST(request) {
  const raw = await request.text();
  const secret = process.env.TELEM_WEBHOOK_SECRET;
  const verify = await verifier();
  if (!secret || !verify) return json({ error: 'webhook verification not configured' }, 503);
  let ok = false;
  try {
    ok = await verify(raw, request.headers.get('telem-signature') || '', secret);
  } catch {
    ok = false;
  }
  if (!ok) return json({ error: 'bad signature' }, 401);
  try {
    const payload = JSON.parse(raw);
    const created = payload.type === 'agent.changes' ? await ingest(payload.changes) : [];
    return json({ queued: created.length });
  } catch (e) {
    return fail(e);
  }
}
