import * as kv from './kv.js';
import { telem, TAG } from './telem.js';
import { ingest } from './board.js';

/**
 * One manual update: pull everything Telem found since the last sync into the review
 * queue, then extend each monitor's lifetime so it keeps watching until the next sync.
 * Telem keeps findings in its change feed until you read them, so syncing rarely loses nothing,
 * as long as you sync at least once every 30 days (the longest a monitor can live).
 */
export async function syncNow() {
  let cursor = await kv.get(kv.KEYS.cursor);
  const drafts = [];
  for (let page = 0; page < 50; page++) {
    const res = await telem('GET', '/v1/monitors/changes', { params: { tag: TAG, cursor, limit: 200 } });
    drafts.push(...(await ingest(res.changes)));
    if (res.next_cursor) {
      cursor = res.next_cursor;
      await kv.set(kv.KEYS.cursor, cursor);
    }
    if (!res.next_cursor || res.next_cursor === res.watermark || !res.changes?.length) break;
  }

  const renewed = [], ended = [];
  let mcursor = null;
  do {
    const page = await telem('GET', '/v1/monitors', { params: { tag: TAG, limit: 200, cursor: mcursor } });
    for (const m of page.monitors || page.data || []) {
      if (m.status === 'ended') { ended.push(m.id); continue; }
      await telem('PATCH', `/v1/monitors/${m.id}`, { body: { ttl: '30d' } });
      renewed.push(m.id);
    }
    mcursor = page.next_cursor;
  } while (mcursor);

  return { queued: drafts.length, drafts: drafts.map((d) => ({ id: d.id, type: d.type })), renewed: renewed.length, ended };
}
