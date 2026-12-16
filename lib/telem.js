// Minimal Telem Monitors client. Endpoints per https://docs.telem.ai/api/ and /resources/monitors/.
const BASE = process.env.TELEM_BASE_URL || 'https://router.telem.ai';
export const TAG = 'ceo-scoreboard';

export class TelemError extends Error {
  constructor(status, code, message) {
    super(`${status} ${code}: ${message}`);
    this.status = status;
    this.code = code;
  }
}

export async function telem(method, path, { body, params } = {}, retries = 2) {
  const key = process.env.TELEM_API_KEY;
  if (!key) throw new Error('TELEM_API_KEY is not set');
  const qs = params ? '?' + new URLSearchParams(Object.entries(params).filter(([, v]) => v != null)) : '';
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(BASE + path + qs, {
      method,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.ok) return res.status === 204 ? null : res.json();
    const err = (await res.json().catch(() => ({}))).error || {};
    if ((res.status === 429 || err.code === 'tick_in_progress') && attempt < retries) {
      await new Promise((r) => setTimeout(r, 1000 * Number(res.headers.get('retry-after') || 2 ** attempt)));
      continue;
    }
    throw new TelemError(res.status, err.code || 'http_error', err.message || res.statusText);
  }
}

// Schema the Telem agent fills for each kind of monitor.
const SCHEMAS = {
  // Watches a person for new dated predictions -> candidates for new board rows.
  person: [
    { name: 'prediction', type: 'text', grounding: 'literal' },
    { name: 'deadline', type: 'text', grounding: 'literal' },
    { name: 'said_on', type: 'date', grounding: 'literal' },
    { name: 'source_url', type: 'text', grounding: 'literal' },
  ],
  // Watches one open prediction for evidence it came true, partly, or was abandoned.
  evidence: [
    { name: 'outcome', type: 'enum', grounding: 'classified',
      values: ['happened', 'partly', 'not_yet', 'abandoned'] },
    { name: 'evidence_date', type: 'date', grounding: 'literal' },
    { name: 'evidence_url', type: 'text', grounding: 'literal' },
  ],
};

export function monitorSpec(kind, id, query, webhookUrl) {
  const spec = {
    query,
    // Telem runs these searches on its side; slow cadences keep credit use low since you sync by hand.
    options: { frequency: kind === 'person' ? '1d' : '7d' },
    ttl: '30d',
    agent: true,
    schema: { attributes: SCHEMAS[kind] },
    tags: [TAG, `${kind}-${id}`.slice(0, 32)],
    idempotency_key: `scoreboard-${kind}-${id}`,
  };
  if (webhookUrl) spec.webhook_url = webhookUrl;
  return spec;
}
