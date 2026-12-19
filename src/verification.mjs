import fs from 'node:fs';
import path from 'node:path';

export const STATES = ['verified', 'failed', 'blocked', 'unexercised'];

/** `expect`: { col: value } (equal) or { col: { eq | gte | lte | gt | lt | ne: v } }. Every column must hold. */
export function matches(row, expect = {}) {
  const bad = [];
  for (const [k, want] of Object.entries(expect)) {
    const got = row?.[k];
    if (got === undefined || (got === null && want !== null)) {
      bad.push(`${k} missing or null`);
      continue;
    }
    const ops = want !== null && typeof want === 'object' ? want : { eq: want };
    for (const [op, v] of Object.entries(ops)) {
      const ok =
        op === 'eq'
          ? got === v || (typeof v === 'number' && Number(got) === v)
          : op === 'ne'
          ? got !== v
          : op === 'gte'
          ? Number(got) >= v
          : op === 'lte'
          ? Number(got) <= v
          : op === 'gt'
          ? Number(got) > v
          : op === 'lt'
          ? Number(got) < v
          : false;
      if (!ok) bad.push(`${k} ${op} ${JSON.stringify(v)} (got ${JSON.stringify(got)})`);
    }
  }
  return { ok: !bad.length, bad };
}

/** Observations by eligible workers since the wave started: pages they reached, code they ran, refusals they hit. */
export function observed(
  spec,
  { activity = [], workerEvents = {}, uiPermitted = [], since = null, until = null, roster = {} }
) {
  if (!spec) return { ok: false, hits: [] };
  const t0 = since ? Date.parse(since) : -Infinity;
  const t1 = until ? Date.parse(until) : Infinity;
  const inWindow = (t) => Date.parse(t) >= t0 && Date.parse(t) < t1;
  const eligible = (w) => {
    if (spec.workers?.length && !spec.workers.includes(w)) return false;
    if (spec.roles?.length && !spec.roles.includes(roster[w]?.role)) return false;
    return true;
  };
  const url = spec.url ? new RegExp(spec.url) : null;
  const code = spec.code ? new RegExp(spec.code, 'i') : null;
  const hits = [];
  if (url)
    for (const a of activity) {
      if (!inWindow(a.t) || !eligible(a.worker)) continue;
      for (const p of a.pages || [])
        if (url.test(String(p.url || '').replace(/^https?:\/\/[^/]+/, '')))
          hits.push({
            t: a.t,
            worker: a.worker,
            kind: 'page',
            what: String(p.url).replace(/^https?:\/\/[^/]+/, ''),
          });
    }
  if (code)
    for (const [w, evs] of Object.entries(workerEvents)) {
      if (!eligible(w)) continue;
      for (const e of evs)
        if (
          e.type === 'tool' &&
          e.why !== 'shift: handoff' &&
          inWindow(e.t) &&
          code.test(`${e.why || ''}\n${e.code || ''}`)
        )
          hits.push({ t: e.t, worker: w, kind: 'action', what: String(e.why || '').slice(0, 120) });
    }
  if (spec.refusal)
    for (const r of uiPermitted) {
      if (!inWindow(r.t) || !eligible(r.worker)) continue;
      if (
        (!spec.refusal.code || r.code === spec.refusal.code) &&
        (!spec.refusal.status || r.status === spec.refusal.status)
      )
        hits.push({
          t: r.t,
          worker: r.worker,
          kind: 'refusal',
          what: `${r.control} -> ${r.status} ${r.code || ''}`,
        });
    }
  return { ok: hits.length > 0, hits: hits.slice(0, 20) };
}

/** One experiment's state from its three checks (pure). */
export function classify({ pre, exercised, outcome }) {
  if (pre && !pre.ok)
    return {
      state: 'blocked',
      why: pre.error
        ? `precondition query failed: ${pre.error}`
        : `precondition not met: ${pre.bad.join('; ')}`,
    };
  if (!exercised.ok)
    return {
      state: 'unexercised',
      why: exercised.error
        ? `exercise query failed: ${exercised.error}`
        : 'no eligible worker reached the trigger: replay it with the same role',
    };
  if (outcome.error) return { state: 'blocked', why: `outcome query failed: ${outcome.error}` };
  return outcome.ok
    ? { state: 'verified', why: 'the persisted outcome matches' }
    : { state: 'failed', why: outcome.bad.join('; ') };
}

/** Runs one SQL check: the query must select ONE row (as json via row_to_json). Read-only, local DB only. */
async function sqlCheck(check, vars, run) {
  if (!check?.sql) return null;
  try {
    const out = (
      await run(`select row_to_json(q)::text from (${check.sql.replace(/;\s*$/, '')}) q limit 1;`, vars)
    )
      .trim()
      .split('\n')
      .filter(Boolean)
      .pop();
    if (!out) throw Error('check returned no row');
    const row = JSON.parse(out);
    return { row, ...matches(row, check.expect || {}) };
  } catch (e) {
    return { ok: false, bad: [], error: String(e.message).slice(0, 200) };
  }
}

const jsonl = (f) => {
  try {
    return fs
      .readFileSync(f, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
};

/** Only an independently checked, unique application record proves delivery.
 * On replay the same record must still exist. Never trust a worker's acknowledgement. */
export async function verifyHandoffs(proposals, check) {
  const seen = new Set();
  const items = [];
  for (const { worker, handoff, evidence } of proposals) {
    let proof = null;
    try {
      const id = await check?.(handoff, { worker, evidence });
      if (
        typeof id === 'string' &&
        id.trim() &&
        (evidence === undefined || id === evidence) &&
        !seen.has(id)
      ) {
        seen.add(id);
        proof = id;
      }
    } catch {
      // Missing or unavailable evidence leaves the handoff unconfirmed.
    }
    items.push({ worker, handoff, evidence: proof, delivery: proof ? 'delivered' : 'not delivered' });
  }
  return { delivered: seen.size, notDelivered: items.length - seen.size, items };
}

/**
 * Verify a wave privately: preconditions, eligible observations and persisted outcomes, checked separately.
 * @param {any} manifest
 * @param {{ home?: string, since?: string|null, until?: string, run?: (sql: string) => any, checkHandoff?: (handoff: any, ctx: any) => any }} [options]
 * @returns {Promise<any>}
 */
export async function verifyWave(
  manifest,
  { home, since = manifest.since || null, until = new Date().toISOString(), run, checkHandoff } = {}
) {
  const activity = jsonl(path.join(home, 'activity.jsonl'));
  const uiPermitted = jsonl(path.join(home, 'ui-permitted.jsonl'));
  const workerEvents = {};
  const wdir = path.join(home, 'workers');
  for (const f of fs.existsSync(wdir) ? fs.readdirSync(wdir).filter((f) => f.endsWith('.jsonl')) : [])
    workerEvents[f.slice(0, -6)] = jsonl(path.join(wdir, f));
  let roster = {};
  try {
    roster = JSON.parse(fs.readFileSync(path.join(home, 'roster.json'), 'utf8')).employees || {};
  } catch {
    /* none */
  }
  const proposals = [];
  for (const [worker, events] of Object.entries(workerEvents)) {
    for (const e of events) {
      if (e.type !== 'handoff' || e.wave !== manifest.wave || !e.handoff) continue;
      if (
        !(Date.parse(e.t) >= (since ? Date.parse(since) : -Infinity) && Date.parse(e.t) < Date.parse(until))
      )
        continue;
      proposals.push({ worker, handoff: e.handoff, evidence: e.evidence ?? null });
    }
  }
  const handoffs = await verifyHandoffs(
    proposals,
    (h, ctx) => ctx.evidence && checkHandoff?.(h, { ...ctx, identity: roster[ctx.worker] })
  );
  const vars = { since: since || '-infinity', until };
  const results = [];
  for (const x of manifest.experiments || []) {
    const pre = await sqlCheck(x.precondition, vars, run);
    const spec = x.exercised && { ...x.exercised, roles: x.exercised.roles ?? x.eligible_roles };
    const obs = observed(spec, { activity, workerEvents, uiPermitted, since, until, roster });
    let exercised = obs;
    if (x.exercised?.sql) {
      const s = await sqlCheck(x.exercised, vars, run);
      exercised = {
        ok: obs.ok || s.ok,
        hits: obs.hits,
        error: !obs.ok && s.error ? s.error : undefined,
        sql: s.row,
      };
    }
    const outcome =
      x.outcome?.sql && Object.keys(x.outcome.expect || {}).length
        ? await sqlCheck(x.outcome, vars, run)
        : { ok: false, bad: ['no outcome check in the manifest'] };
    const c = classify({ pre, exercised, outcome });
    results.push({
      id: x.id,
      finding: x.finding || null,
      eligible_roles: x.eligible_roles || x.exercised?.roles || [],
      ...c,
      evidence: {
        precondition: pre?.row ?? null,
        observations: exercised.hits || [],
        exercise_sql: exercised.sql ?? null,
        outcome: outcome.row ?? null,
      },
    });
  }
  const counts = Object.fromEntries(STATES.map((s) => [s, results.filter((r) => r.state === s).length]));
  return { wave: manifest.wave, image: manifest.image || null, since, until, counts, results, handoffs };
}
