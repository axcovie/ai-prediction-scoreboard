// Turn Telem change events into review candidates. Telem documents the change envelope
// (seq, kind, monitor_id, subject, before, after, at) but not the inner shape of `after`,
// so fields are searched for defensively, and unknown change kinds are skipped.

const RELEVANT = new Set(['value_changed', 'entity_added', 'fact_added', 'alert']);

export function find(obj, key) {
  if (Array.isArray(obj)) {
    for (const v of obj) { const f = find(v, key); if (f != null) return f; }
  } else if (obj && typeof obj === 'object') {
    if (key in obj) {
      const v = obj[key];
      return v && typeof v === 'object' && 'value' in v ? v.value : v;
    }
    if (obj.name === key && 'value' in obj) return obj.value;
    for (const v of Object.values(obj)) { const f = find(v, key); if (f != null) return f; }
  }
  return null;
}

const OUTCOME_TO_STATUS = { happened: 'hit', partly: 'partly', abandoned: 'missed' };

/** @param target {kind:'person'|'evidence', id} from the monitor map */
export function candidate(change, target) {
  if (!target || !RELEVANT.has(change.kind)) return null;
  const after = change.after || {};
  const base = { seq: change.seq, monitor_id: change.monitor_id, at: change.at, target };

  if (target.kind === 'evidence') {
    const outcome = String(find(after, 'outcome') || '').toLowerCase();
    if (!OUTCOME_TO_STATUS[outcome]) return null; // 'not_yet' and noise are ignored
    return {
      ...base, type: 'verdict',
      prediction_id: target.id,
      suggested_status: OUTCOME_TO_STATUS[outcome],
      evidence_date: find(after, 'evidence_date'),
      url: find(after, 'evidence_url') || find(after, 'source_url') || find(after, 'url'),
    };
  }
  if (target.kind === 'person') {
    const prediction = find(after, 'prediction');
    const url = find(after, 'source_url') || find(after, 'url');
    if (!prediction || !url) return null; // a new row needs a source
    return {
      ...base, type: 'new_prediction',
      person: target.id,
      claim: String(prediction).slice(0, 400),
      deadline_text: find(after, 'deadline'),
      said_on: find(after, 'said_on'),
      url,
    };
  }
  return null;
}
