import { syncNow } from '../../lib/sync.js';
import { json, bearerOk, fail } from '../../lib/http.js';

// Manual update, triggered by the "Sync now" button on /admin.html. Requires Bearer ADMIN_TOKEN.
export async function POST(request) {
  if (!bearerOk(request, process.env.ADMIN_TOKEN)) return json({ error: 'unauthorized' }, 401);
  try {
    return json(await syncNow());
  } catch (e) {
    return fail(e);
  }
}
