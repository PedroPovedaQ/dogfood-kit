// Bug reports from workers, with the answer coming back to them.
//
// A worker calls the `report_bug` tool. The runner attaches the evidence it already has (the last actions, the
// errors it saw, a screenshot), stores the report in an append-only ledger and checks it against the reports that
// are still open: a look-alike adds its evidence to the existing one instead of opening a new one. The worker gets
// an id back. The coordinator triages (confirmed, not a bug, environment, tooling, fixed in <ref>), and the next
// time that worker starts a shift, or on its next turn, it reads a short "your reports" list, so it can recheck a
// fix and stops reporting what is already known.
import fs from 'node:fs';
import path from 'node:path';

/**
 * @typedef {'open'|'confirmed'|'not_a_bug'|'env'|'tooling'|'fixed'} ReportStatus
 *
 * @typedef {object} BugReportInput What a worker sends.
 * @property {string} title
 * @property {string} [page] Page or URL.
 * @property {string|string[]} [steps]
 * @property {string} [expected]
 * @property {string} [actual]
 * @property {string} [error] The exact error text.
 * @property {'low'|'medium'|'high'|'critical'} [severity]
 * @property {string} [screenshot] A screenshot reference.
 *
 * @typedef {object} ReportEvidence What the runner attaches.
 * @property {string[]} [actions] The worker's last actions.
 * @property {string[]} [errors] Refusals, console errors and failed calls it saw.
 * @property {string|null} [screenshot]
 * @property {string} [role]
 *
 * @typedef {object} BugReport
 * @property {string} id
 * @property {string} title
 * @property {string} [reported_title] The reporter's own title, once triage corrected it.
 * @property {string} page
 * @property {string} severity
 * @property {ReportStatus} status
 * @property {string} ref What fixed it, e.g. a pull request.
 * @property {string} note The coordinator's note.
 * @property {string} reporter The first reporter.
 * @property {string[]} reporters Everyone who reported it.
 * @property {number} reports How many times it was reported.
 * @property {string} at
 * @property {string} updated
 * @property {Record<string, string|number|boolean>} fields Project-specific fields from the adapter.
 * @property {object[]} evidence One entry per report.
 */

export const REPORT_STATUSES = ['open', 'confirmed', 'not_a_bug', 'env', 'tooling', 'fixed'];
const STILL_OPEN = new Set(['open', 'confirmed']);
const SEVERITIES = ['low', 'medium', 'high', 'critical'];

/**
 * The `report_bug` tool, in OpenAI function-calling form. Pass extra JSON-schema properties for project fields.
 * @param {Record<string, object>} [extraProperties]
 */
export function reportBugTool(extraProperties = {}) {
  return {
    type: 'function',
    function: {
      name: 'report_bug',
      description:
        'Report a bug in the app (no effect on the app). Use it when the app is wrong: an error, a wrong number, a save that did not stick, an action offered and then refused. Give the exact error text. Your recent actions, the errors you saw and a screenshot are attached for you. You get an id back; if it matches a report that is already open you get that id instead, so do not report the same thing twice.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'One line: what is wrong.' },
          page: { type: 'string', description: 'The page or URL where it happened.' },
          steps: { type: 'array', items: { type: 'string' }, description: 'What you did, in order.' },
          expected: { type: 'string' },
          actual: { type: 'string' },
          error: { type: 'string', description: 'The exact error text you saw, if any.' },
          severity: { type: 'string', enum: SEVERITIES, description: 'Your guess.' },
          screenshot: { type: 'string', description: 'The name of one of your screenshots, if you took one.' },
          ...extraProperties,
        },
        required: ['title', 'actual'],
      },
    },
  };
}
export const REPORT_BUG_TOOL = reportBugTool();

const STOP = new Set(
  'a an the is are was were be to of in on at for and or but with by it this that i my me you when then after before not no does do did can cannot could should would has have had from as page button error'.split(
    ' '
  )
);
const tokens = (s) =>
  new Set(
    String(s ?? '')
      .toLowerCase()
      .replace(/https?:\/\/[^\s/]+/g, ' ')
      .replace(/\d+/g, '#')
      .split(/[^a-z#]+/)
      .filter((t) => t.length > 1 && !STOP.has(t))
  );
const route = (page) => {
  const s = String(page ?? '').trim();
  if (!s) return '';
  let p = s;
  try {
    p = new URL(s, 'http://x').pathname;
  } catch {
    /* keep */
  }
  return p.replace(/\/\d+(?=\/|$)/g, '/:id').replace(/\/+$/, '').toLowerCase();
};
const normError = (e) =>
  String(e ?? '')
    .toLowerCase()
    .replace(/\d+/g, '#')
    .replace(/\s+/g, ' ')
    .trim();

/** Two pages are the same place when their routes match or one is a screen inside the other (/orders and /orders/:id/edit). */
const samePlace = (a, b) => {
  const ra = route(a);
  const rb = route(b);
  if (!ra || !rb) return false;
  return ra === rb || ra.startsWith(rb + '/') || rb.startsWith(ra + '/');
};
/**
 * How alike two reports are, from 0 to 1. Two reports are the same bug when they are about the same page AND
 * describe the same symptom: shared words alone never join them (a "review dialog will not open" report is not
 * a "review notification has a typo" report). So the words of the page itself are left out of the comparison,
 * and without a shared page the word score stays under 0.4. The same exact error text is near certainty on the
 * same page and still strong elsewhere.
 * @param {Partial<BugReportInput>} a
 * @param {Partial<BugReportInput>} b
 * @returns {number}
 */
export function similarity(a, b) {
  const place = tokens(`${route(a.page)} ${route(b.page)}`.replace(/[/:_-]+/g, ' '));
  const symptom = (r) => new Set([...tokens(`${r.title} ${r.actual} ${r.error}`)].filter((t) => !place.has(t)));
  const ta = symptom(a);
  const tb = symptom(b);
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  const union = ta.size + tb.size - shared;
  let score = union ? shared / union : 0;
  const samePage = samePlace(a.page, b.page);
  if (samePage) score += 0.15;
  else score = Math.min(score, 0.39);
  const ea = normError(a.error);
  if (ea.length >= 8 && ea === normError(b.error)) score = Math.max(score, samePage ? 0.95 : 0.8);
  return Math.min(1, Math.round(score * 100) / 100);
}

const clip = (v, n) => String(v ?? '').replace(/[ \t]+/g, ' ').trim().slice(0, n);
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * A bug-report ledger in one append-only JSONL file. Safe to share between the workers' runner processes and
 * the coordinator's board.
 *
 * @param {object} options
 * @param {string} options.file The ledger file. Keep it in the private run folder.
 * @param {string} [options.prefix] Id prefix (default `F`, so ids read F1, F2, ...).
 * @param {number} [options.startAt] First number, to continue an existing findings list.
 * @param {number} [options.threshold] Similarity at which a report joins an open one (default 0.55): the same page and the same symptom, or the same exact error text.
 * @param {number} [options.lastActions] How many recent actions to keep as evidence (default 5).
 * @param {(input: any, context: { worker: string, evidence: ReportEvidence }) => Record<string, any> | void} [options.fields]
 *   Adapter hook: return project-specific fields to store with the report (scalars only).
 * @param {(finding: import('./evidence.mjs').Finding, report: BugReport) => void} [options.onFinding]
 *   Called for every new report with a finding candidate, e.g. `run.finding`.
 * @param {(text: string) => string} [options.redact]
 * @param {() => Date} [options.now]
 */
export function createReports({
  file,
  prefix = 'F',
  startAt = 1,
  threshold = 0.55,
  lastActions = 5,
  fields,
  onFinding,
  redact = String,
  now = () => new Date(),
}) {
  if (typeof file !== 'string' || !file) throw Error('reports need a ledger file');
  if (!/^[A-Za-z]{1,8}$/.test(prefix)) throw Error('invalid id prefix');
  const safe = (v, n) => clip(redact(String(v ?? '')), n);

  const append = (row) => {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.appendFileSync(file, JSON.stringify(row) + '\n', { mode: 0o600 });
  };
  /** One writer at a time across processes, so two workers never get the same id. */
  function locked(work) {
    const lock = file + '.lock';
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    for (let i = 0; ; i++) {
      try {
        fs.mkdirSync(lock);
        break;
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
        // A lock left by a process that died is taken over after two seconds.
        let stale = false;
        try {
          stale = Date.now() - fs.statSync(lock).mtimeMs > 2000;
        } catch {
          continue;
        }
        if (stale || i > 400) {
          try {
            fs.rmdirSync(lock);
          } catch {
            /* someone else took it */
          }
          continue;
        }
        sleep(10);
      }
    }
    try {
      return work();
    } finally {
      try {
        fs.rmdirSync(lock);
      } catch {
        /* already gone */
      }
    }
  }

  /** Replay the ledger into the current state. */
  function load() {
    /** @type {Map<string, BugReport>} */
    const reports = new Map();
    const seen = new Map(); // worker -> { id -> updated }
    let text = '';
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      /* no reports yet */
    }
    for (const line of text.split('\n')) {
      if (!line) continue;
      let row;
      try {
        row = JSON.parse(line);
      } catch {
        continue;
      }
      const r = reports.get(row.id);
      if (row.op === 'report') {
        reports.set(row.id, {
          id: row.id,
          title: row.title,
          page: row.page || '',
          severity: row.severity || '',
          status: 'open',
          ref: '',
          note: '',
          reporter: row.worker,
          reporters: [row.worker],
          reports: 1,
          at: row.at,
          updated: row.at,
          fields: row.fields || {},
          evidence: [row.evidence],
        });
      } else if (row.op === 'evidence' && r) {
        if (!r.reporters.includes(row.worker)) r.reporters.push(row.worker);
        r.reports++;
        r.evidence.push(row.evidence);
      } else if (row.op === 'triage' && r) {
        Object.assign(r, { status: row.status, ref: row.ref || '', note: row.note || '', updated: row.at });
        // A corrected title replaces the reporter's; their own words are kept beside it.
        if (row.title) Object.assign(r, { reported_title: r.reported_title || r.title, title: row.title });
      } else if (row.op === 'seen') {
        seen.set(row.worker, { ...(seen.get(row.worker) || {}), ...row.ids });
      }
    }
    return { reports, seen };
  }

  const statusLine = (r) => {
    const head = `${r.id} you reported (${r.title})`;
    const note = r.note ? ` Note: ${r.note}` : '';
    if (r.status === 'fixed') return `${head}: fixed${r.ref ? ` in ${r.ref}` : ''}, recheck it.${note}`;
    if (r.status === 'confirmed') return `${head}: confirmed, not fixed yet. Work around it and do not report it again.${note}`;
    if (r.status === 'not_a_bug') return `${head}: not a bug.${note}`;
    if (r.status === 'env') return `${head}: an environment problem, not the app. Do not report it again.${note}`;
    if (r.status === 'tooling') return `${head}: a problem with your tools, not the app. Do not report it again.${note}`;
    return `${head}: received, not triaged yet. Do not report it again.`;
  };

  /** @param {BugReport} r @returns {import('./evidence.mjs').Finding} */
  const toFinding = (r) => {
    const e = r.evidence[0] || {};
    return {
      id: r.id,
      identity: r.reporter,
      type: 'problem',
      mast: 'unknown',
      cause: 'unknown',
      replay: 'pending',
      symptom: r.title,
      evidence: [e.actual, e.error, e.page, ...(e.actions || []), ...(e.errors || [])]
        .map((x) => clip(x, 400))
        .filter(Boolean)
        .slice(0, 12)
        .concat(r.title)
        .slice(0, 12),
    };
  };

  return {
    file,
    toFinding,

    /**
     * File a report for a worker. Returns the id of the new report, or of the open report it matches.
     * @param {string} worker
     * @param {BugReportInput} input
     * @param {ReportEvidence} [evidence]
     * @returns {{ id: string, duplicate: boolean, related: string|null, message: string }}
     */
    report(worker, input, evidence = {}) {
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(String(worker))) throw Error('invalid worker');
      const title = safe(input?.title, 160);
      const actual = safe(input?.actual, 600);
      if (!title || !actual) throw Error('a bug report needs a title and what actually happened');
      const steps = (Array.isArray(input.steps) ? input.steps : String(input.steps ?? '').split('\n'))
        .map((s) => safe(s, 200))
        .filter(Boolean)
        .slice(0, 12);
      const entry = {
        worker,
        role: safe(evidence.role, 40),
        at: now().toISOString(),
        page: safe(input.page, 300),
        steps,
        expected: safe(input.expected, 400),
        actual,
        error: safe(input.error, 600),
        severity: SEVERITIES.includes(input.severity) ? input.severity : '',
        actions: (evidence.actions || []).map((a) => safe(a, 300)).filter(Boolean).slice(-lastActions),
        errors: (evidence.errors || []).map((a) => safe(a, 300)).filter(Boolean).slice(-8),
        screenshot: evidence.screenshot ? safe(evidence.screenshot, 200) : null,
      };
      let extra = {};
      try {
        const out = fields?.(input, { worker, evidence }) || {};
        for (const [k, v] of Object.entries(out).slice(0, 20))
          if (/^[\w-]{1,40}$/.test(k) && ['string', 'number', 'boolean'].includes(typeof v))
            extra[k] = typeof v === 'string' ? safe(v, 300) : v;
      } catch {
        extra = {};
      }
      const probe = { title, actual, error: entry.error, page: entry.page };

      const result = locked(() => {
        const { reports } = load();
        let best = null;
        for (const r of reports.values()) {
          const score = Math.max(
            ...r.evidence.map((e) => similarity(probe, { title: r.title, actual: e.actual, error: e.error, page: e.page }))
          );
          if (score >= threshold && (!best || score > best.score)) best = { r, score };
        }
        if (best && STILL_OPEN.has(best.r.status)) {
          append({ op: 'evidence', id: best.r.id, worker, evidence: entry, score: best.score, at: entry.at });
          return {
            id: best.r.id,
            duplicate: true,
            related: null,
            message: `Looks like ${best.r.id} (${best.r.title}), which is already ${
              best.r.status === 'confirmed' ? 'confirmed' : 'open'
            }: added your evidence. Do not report it again.`,
          };
        }
        const numbers = [...reports.keys()].map((id) => Number(id.slice(prefix.length))).filter(Number.isFinite);
        const id = prefix + Math.max(startAt, ...numbers.map((n) => n + 1));
        append({ op: 'report', id, worker, title, page: entry.page, severity: entry.severity, fields: extra, evidence: entry, at: entry.at });
        const related = best ? best.r : null;
        return {
          id,
          duplicate: false,
          related: related?.id || null,
          message:
            `Reported as ${id}. You will hear back here when it is triaged.` +
            (related
              ? ` It resembles ${related.id}, which was closed as ${related.status.replace(/_/g, ' ')}${
                  related.ref ? ` (${related.ref})` : ''
                }.`
              : ''),
        };
      });
      if (!result.duplicate && onFinding) {
        try {
          const r = load().reports.get(result.id);
          if (r) onFinding(toFinding(r), r);
        } catch {
          /* the ledger entry stands on its own */
        }
      }
      return result;
    },

    /**
     * The coordinator's verdict on a report.
     * @param {string} id
     * @param {{ status: ReportStatus, ref?: string, note?: string, by?: string, title?: string }} verdict
     *   `title`: what the report turned out to be, when the reporter's own title claims something that did not
     *   happen. It replaces the title everywhere (the board, the worker's "your reports" list); the reporter's words
     *   stay in `reported_title`.
     * @returns {BugReport}
     */
    triage(id, { status, ref = '', note = '', by = 'coordinator', title = '' }) {
      if (!REPORT_STATUSES.includes(status)) throw Error('invalid status');
      return locked(() => {
        if (!load().reports.has(id)) throw Error('no such report');
        append({ op: 'triage', id, status, ref: safe(ref, 120), note: safe(note, 400), by: safe(by, 60), ...(safe(title, 200) ? { title: safe(title, 200) } : {}), at: now().toISOString() });
        return load().reports.get(id);
      });
    },

    /** Every report, oldest first. */
    list() {
      return [...load().reports.values()];
    },
    /** @param {string} id */
    get(id) {
      return load().reports.get(id) || null;
    },

    /**
     * The "your reports" list for one worker.
     * @param {string} worker
     * @param {{ unseenOnly?: boolean, mark?: boolean, max?: number }} [options]
     *   `unseenOnly`: only reports whose status changed since the worker was last told. `mark`: remember that it was told.
     * @returns {{ lines: string[], text: string }}
     */
    statusFor(worker, { unseenOnly = false, mark = false, max = 8 } = {}) {
      const { reports, seen } = load();
      const told = seen.get(worker) || {};
      const mine = [...reports.values()].filter((r) => r.reporters.includes(worker));
      const pick = mine
        .filter((r) => (unseenOnly ? told[r.id] !== r.updated && r.status !== 'open' : true))
        .sort((a, b) => (a.updated < b.updated ? 1 : -1))
        .slice(0, max);
      if (mark && pick.length)
        append({ op: 'seen', worker, ids: Object.fromEntries(pick.map((r) => [r.id, r.updated])), at: now().toISOString() });
      const lines = pick.map(statusLine);
      return { lines, text: lines.length ? 'Your bug reports:\n' + lines.map((l) => `- ${l}`).join('\n') : '' };
    },
  };
}
