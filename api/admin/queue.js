import * as kv from '../../lib/kv.js';
import { decide } from '../../lib/board.js';
import { json, bearerOk, fail } from '../../lib/http.js';

// Review queue for /admin.html. Requires "Authorization: Bearer $ADMIN_TOKEN".
export async function GET(request) {
  if (!bearerOk(request, process.env.ADMIN_TOKEN)) return json({ error: 'unauthorized' }, 401);
  try {
    const drafts = Object.values(await kv.hgetall(kv.KEYS.queue)).sort((a, b) => a.created.localeCompare(b.created));
    return json({ drafts });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(request) {
  if (!bearerOk(request, process.env.ADMIN_TOKEN)) return json({ error: 'unauthorized' }, 401);
  try {
    const { id, action, edits } = await request.json();
    return json(await decide(id, action, edits || {}));
  } catch (e) {
    return fail(e);
  }
}
