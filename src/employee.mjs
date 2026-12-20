import { stablePrefix } from './persona-context.mjs';
import { BROWSER_READS } from './worker-browser.mjs';
import * as notebook from './notebook.mjs';
export const EMPLOYEE_CALLS = 220;
export const REPORT_RESERVE_CALLS = 10;
export const CLOSE_MINUTES = 5;
const ACTIONS = ['choose', 'claim', 'progress', 'escalate', 'handoff', 'note', 'remember', 'idle', 'advice'];

export const SHIFT_TOOL = {
  type: 'function',
  function: {
    name: 'shift',
    description:
      'Record your shift state (no effect on the app): choose (up to 3 candidates and your pick), claim (a record you took), progress (done / waiting / blocked / failed with the fact you saw), escalate, handoff, note (use kind environment for setup, login or harness problems, expires this shift), remember (a conclusion you reached or a decision you made this shift, in text: it stays in front of you when your older steps are dropped, so record it as soon as you have it), idle (nothing useful to do), advice (ask a senior colleague when stuck). Returns the time and budget left.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ACTIONS },
        candidates: {
          type: 'array',
          maxItems: 3,
          items: {
            type: 'object',
            properties: {
              what: { type: 'string' },
              evidence: { type: 'string' },
              deadline: { type: 'string' },
              owner: { type: 'string' },
              metric: { type: 'string' },
              next: { type: 'string' },
            },
          },
        },
        pick: { type: 'integer' },
        record: { type: 'string', description: 'The exact in-app record, e.g. "thread 34".' },
        state: { type: 'string', enum: ['done', 'waiting', 'blocked', 'failed', 'open', 'resolved'] },
        fact: { type: 'string', description: 'The exact text or number you saw in the app' },
        confidence: {
          type: 'number',
          description: '0..1: how sure you are that the fact is right and saved',
        },
        consequential: {
          type: 'boolean',
          description: 'true for money, fraud, safety or customer-promise decisions',
        },
        to: { type: 'string' },
        why: { type: 'string' },
        owner: { type: 'string' },
        blocker: { type: 'string' },
        next: { type: 'string' },
        due: { type: 'string' },
        acknowledged: { type: 'boolean' },
        kind: { type: 'string', enum: ['open_item', 'teammate', 'practice', 'summary', 'environment'] },
        decided: {
          type: 'boolean',
          description: 'remember: true when the text is a decision you made (with its reason), not a fact you found',
        },
        text: { type: 'string' },
        name: { type: 'string' },
        role: { type: 'string' },
      },
      required: ['action'],
    },
  },
};

/** standup() returns only this employee's authorized metrics. Clocks are injectable for replay. */
export function createEmployeeHooks({
  persona,
  home,
  tenant,
  wave,
  arm,
  image,
  role,
  minutes = 60,
  seconds = 0,
  budgetCalls = EMPLOYEE_CALLS,
  adapter = {},
  toolsText,
  clock = Date.now,
  businessNow = () => new Date(),
  formatTime = (date) => date.toISOString(),
  pack: p,
  company,
  standup,
  introduction,
  liveChars = 1200,
  liveOpenChars = 3000,
}) {
  const nbFile = notebook.notebookPath(home, tenant, persona);
  let nb = notebook.startShift(notebook.load(nbFile, { role: role, arm, tenant }), {
    image,
    wave: Number(String(wave).match(/(\d+)$/)?.[1]) || undefined,
  });
  const start = clock();
  const lengthMs = seconds > 0 ? seconds * 1000 : minutes * 60e3;
  const st = {
    phase: 'open',
    active: null,
    waiting: [],
    claims: [],
    handoffs: [],
    escalations: [],
    progress: [],
    choices: 0,
    idle: 0,
    idleWaits: 0,
    lastIdleTurn: -9,
    ended: null,
    notes: { accepted: 0, refused: [] },
    lastUpdateTurn: 0,
    lastScore: null,
  };
  /** Open notebook items the adapter's verifier found finished in the app: closed by the runner, never by a claim. */
  const resolvedAtStart = [];
  const resolveVerified = async (only = () => true) => {
    if (typeof adapter.verifyOpenItem !== 'function') return [];
    const closed = [];
    for (const item of nb.open.filter((x) => x.state === 'open' && only(x))) {
      let fact = null;
      try {
        fact = await adapter.verifyOpenItem({ ...item }, { persona, role });
      } catch {
        fact = null; // an unreadable source proves nothing: the item stays open
      }
      if (!fact) continue;
      item.state = 'resolved';
      item.resolved_by = 'runner';
      closed.push(`${item.record}${typeof fact === 'string' ? ` (${fact.slice(0, 120)})` : ''}`);
    }
    return closed;
  };
  /**
   * The active and waiting items the app shows as finished (someone else closed the thread, the load was cancelled):
   * dropped from the status line with each time update, so a worker is not sent back to work that is done. The
   * adapter's verifier gets `{ record: <the item's text> }` and `active: true` in its context; an unreadable source
   * proves nothing and the item stays.
   */
  const refreshActive = async () => {
    if (typeof adapter.verifyOpenItem !== 'function') return [];
    const dropped = [];
    for (const what of [st.active, ...st.waiting].filter(Boolean)) {
      let fact = null;
      try {
        fact = await adapter.verifyOpenItem({ record: what }, { persona, role, active: true });
      } catch {
        fact = null;
      }
      if (!fact) continue;
      dropped.push(`${String(what).slice(0, 70)}${typeof fact === 'string' ? ` (${fact.slice(0, 120)})` : ''}`);
      if (st.active === what) st.active = null;
      else st.waiting = st.waiting.filter((x) => x !== what);
    }
    if (!st.active && st.waiting.length) st.active = st.waiting.shift();
    return dropped;
  };
  /** The adapter's live line (new work that arrived, with what fits it): read at the start and with each time update. */
  let liveReads = 0;
  /** Whole lines up to `max` characters: a status cut in the middle of a line reads as a fact that is not there. */
  const fitLines = (text, max) => {
    if (text.length <= max) return text;
    const cut = text.slice(0, max);
    const at = cut.lastIndexOf('\n');
    return at > max / 2 ? cut.slice(0, at) : cut;
  };
  const refreshLive = async () => {
    if (typeof adapter.liveStatus !== 'function') return '';
    try {
      const text = await adapter.liveStatus(role, { persona });
      // The first read opens the shift (the standup) and may be longer; the repeated ones stay short.
      st.live = typeof text === 'string' ? fitLines(text.trim(), Math.max(200, liveReads++ === 0 ? liveOpenChars : liveChars)) : '';
    } catch {
      // an unreadable source changes nothing: the last line stands
    }
    return st.live || '';
  };
  const left = () => Math.max(0, lengthMs - (clock() - start));
  const closeAt = Math.min(CLOSE_MINUTES * 60e3, lengthMs / 6);
  const summary = (ctx) =>
    `[runner] ${formatTime(businessNow())} · ${Math.round(left() / 60e3)} min left · ${Math.max(
      0,
      budgetCalls - ctx.calls
    )} calls left · phase ${st.phase}` +
    (st.active ? ` · active: ${st.active}` : '') +
    (st.waiting.length ? ` · waiting: ${st.waiting.join(', ')}` : '');

  return {
    mode: 'employee',
    /** Added to the runner's message when older steps are dropped. */
    compactNote:
      'Only the lines below and the last exchanges are left of your shift so far. When you reach a conclusion or make a decision, record it at once with shift "remember" (one or two sentences, with the record and the numbers), so it is still here after the next cut.',
    checkHandoff: adapter.checkHandoff,
    role: role,
    extraTools: [SHIFT_TOOL],
    /**
     * Before the first message (async): with `adapter.verifyOpenItem`, open notebook items whose work the app shows
     * as finished are marked resolved, so the worker is not sent to check them again.
     */
    async prepare() {
      resolvedAtStart.push(...(await resolveVerified()));
      await refreshLive();
      return { resolved: [...resolvedAtStart] };
    },
    systemPrompt() {
      return stablePrefix([
        { title: 'You', body: introduction },
        { title: 'Tools', body: toolsText },
        { title: 'Browser reads', body: BROWSER_READS },
        { title: 'Read API', body: adapter.readApiHints },
        { title: 'Company policy', body: p.policy },
        { title: 'Your job', body: p.pack },
        { title: 'How a shift works', body: p.shift },
        { title: 'Handoffs', body: p.handoff },
        { title: 'The company', body: company },
      ]);
    },
    firstMessage(ctx) {
      const s = standup();
      const digest = adapter.standupDigest?.(role);
      // Optional: one or two places nobody has used, so exploring happens by itself and never as a checklist.
      const unexplored = adapter.coverageHint?.(role);
      // Optional: what this version of the app fixed or added, so nobody repeats last version's workaround.
      let changes = '';
      try {
        changes = String(adapter.imageChanges?.(role, { image }) || '').trim().slice(0, 1500);
      } catch {
        changes = '';
      }
      st.lastScore = JSON.stringify(s.company || {});
      return `${summary(ctx)}
Your shift: ${Math.round(
        lengthMs / 60e3
      )} minutes from now (hard stop at the end), about ${budgetCalls} tool calls; the last ${CLOSE_MINUTES} minutes or ${REPORT_RESERVE_CALLS} calls are for handoffs and your report.

Your notebook (your own notes from earlier shifts: open items get one look to see where they stand; finished work stays finished):
${notebook.promptText(nb) || '(empty: first shift)'}${
        resolvedAtStart.length
          ? `\nFinished since your last shift (the runner checked the app; do not reopen or verify again): ${resolvedAtStart.join('; ')}`
          : ''
      }

Scorecard for your standup (numbers only; ${
        s.available
          ? s.stale
            ? 'STALE, treat as unknown'
            : `company day ${s.company_day}`
          : `not available: ${s.reason}`
      }):
${JSON.stringify(s.available ? { company: s.company, yours: s.mine } : {}, null, 0)}

${
  changes
    ? 'New in this version of the app (it replaces any older note or habit that says otherwise; look for yourself):\n' +
      changes +
      '\n\n'
    : ''
}${
  digest
    ? 'Queue at standup (recheck availability and ownership in the app before acting):\n' + digest + '\n'
    : ''
}${
  unexplored
    ? 'Not used by anyone so far (only if it fits your work today; this is not a task list):\n' + unexplored + '\n\n'
    : ''
}${st.live ? 'Right now (read from the app a moment ago):\n' + st.live + '\n\n' : ''}Start with Open.`;
    },
    /** Before each model call: phases, time updates, the hard stop. Returns { tools: bool, push: [messages], stop: bool }. */
    beforeTurn(turn, ctx) {
      const out = { tools: true, push: [] };
      const ms = left();
      const callsLeft = budgetCalls - ctx.calls;
      if (st.ended || ms <= 0 || callsLeft <= 0) {
        if (st.phase !== 'report') {
          st.phase = 'report';
          out.push.push({
            role: 'user',
            content: `${summary(ctx)}\n${
              st.ended ? `Your shift ends early (${st.ended}).` : 'Hard stop: your shift is over.'
            } No more tools. Write your report now, with its sections.`,
          });
        }
        out.tools = false;
        return out;
      }
      if (st.phase !== 'close' && (ms <= closeAt || callsLeft <= REPORT_RESERVE_CALLS)) {
        st.phase = 'close';
        out.push.push({
          role: 'user',
          content: `${summary(
            ctx
          )}\nClose now: finish at a safe point, hand off each open record you own the way your Handoffs section says and record it (shift "handoff"), propose notebook notes, then write your report. No new work.`,
        });
        return out;
      }
      if (st.phase === 'open' && (clock() - start > Math.min(5 * 60e3, lengthMs / 12) || st.choices))
        st.phase = 'work';
      if (turn - st.lastUpdateTurn >= 6) {
        st.lastUpdateTurn = turn;
        const s = standup();
        const score = JSON.stringify(s.company || {});
        const changed = s.available && score !== st.lastScore;
        st.lastScore = score;
        const update = (live, finished = []) => {
          out.push.push({
            role: 'user',
            content:
              summary(ctx) +
              (finished.length
                ? `\nFinished in the app since you took it (checked just now; leave it and pick other work): ${finished.join('; ')}`
                : '') +
              (changed ? `\nScorecard now: ${JSON.stringify({ company: s.company, yours: s.mine })}` : '') +
              (live ? `\nRight now: ${live}` : ''),
          });
          return out;
        };
        // With a live line or a verifier the update waits for the adapter's reads (a Promise); without them it stays synchronous.
        const verifies = typeof adapter.verifyOpenItem === 'function' && (st.active || st.waiting.length);
        if (typeof adapter.liveStatus !== 'function' && !verifies) return update('');
        return (verifies ? refreshActive() : Promise.resolve([])).then((finished) =>
          (typeof adapter.liveStatus === 'function' ? refreshLive() : Promise.resolve('')).then((live) => update(live, finished))
        );
      }
      return out;
    },
    /** The `shift` tool. Typed state only: nothing here touches the app. */
    onShift(a, ctx) {
      const action = a?.action;
      if (!ACTIONS.includes(action)) return `Unknown action. Use one of ${ACTIONS.join(', ')}.`;
      const rec = a.record ? String(a.record).slice(0, 80) : null;
      if (action !== 'idle') st.idle = 0;
      switch (action) {
        case 'choose': {
          const c = (a.candidates || []).slice(0, 3);
          st.choices++;
          const pick = c[Number(a.pick) || 0];
          if (pick?.what) {
            if (st.active && st.active !== pick.what) st.waiting = [st.active, ...st.waiting].slice(0, 2);
            st.active = String(pick.what).slice(0, 100);
            // The choice and what it rested on stay with the worker across compactions.
            const others = c.filter((x) => x !== pick && x?.what).map((x) => String(x.what).slice(0, 60));
            ctx.ledger.decide?.(
              `Chose "${String(pick.what).slice(0, 100)}"${pick.evidence ? ` because ${String(pick.evidence).slice(0, 120)}` : ''}${
                pick.next ? `; next: ${String(pick.next).slice(0, 80)}` : ''
              }${others.length ? `; set aside: ${others.join(' | ')}` : ''}`
            );
          }
          ctx.signals.confidence = typeof a.confidence === 'number' ? a.confidence : undefined;
          if (st.live) return `${summary(ctx)}\nRight now: ${st.live}`;
          break;
        }
        case 'claim':
          if (rec) {
            st.claims.push(rec);
            ctx.ledger.pin(`CLAIMED ${rec}${a.fact ? `: ${a.fact}` : ''}`);
            st.active = st.active || rec;
          }
          break;
        case 'progress':
          st.progress.push({ record: rec, state: a.state, fact: a.fact });
          if (rec)
            ctx.ledger.pin(
              `${String(a.state || 'progress').toUpperCase()} ${rec}: ${String(a.fact || '').slice(0, 200)}`
            );
          if (a.state === 'done' && st.active && (!rec || st.active.includes(rec) || rec.includes(st.active)))
            st.active = st.waiting.shift() || null;
          ctx.signals.confidence = typeof a.confidence === 'number' ? a.confidence : undefined;
          ctx.signals.consequential = !!a.consequential && a.state !== 'done';
          if (a.state === 'failed') ctx.signals.failedSameIntent = (ctx.signals.failedSameIntent || 0) + 1;
          break;
        case 'escalate':
          st.escalations.push({ record: rec, to: a.to, why: a.why });
          if (rec) ctx.ledger.pin(`ESCALATED ${rec} to ${a.to || '?'}: ${String(a.why || '').slice(0, 160)}`);
          break;
        case 'handoff': {
          const field = (v) => (typeof v === 'string' ? v.trim().slice(0, 500) || null : null);
          const h = {
            record: rec,
            owner: field(a.owner),
            last: field(a.fact),
            blocker: field(a.blocker),
            next: field(a.next),
            due: field(a.due),
            acknowledged: !!a.acknowledged,
          };
          const record = (problem) => {
            if (problem) h.problem = String(problem).slice(0, 300);
            // A corrected handoff replaces the refused one for the same record instead of standing beside it.
            const prior = st.handoffs.findIndex((x) => x.problem && x.record === h.record);
            if (prior >= 0) st.handoffs.splice(prior, 1, h);
            else st.handoffs.push(h);
            if (rec)
              ctx.ledger.pin(
                `HANDOFF ${rec} -> ${h.owner || 'unassigned'} (${
                  h.acknowledged ? 'acknowledged' : 'not acknowledged'
                }): next ${h.next || '?'}, due ${h.due || '?'}${h.problem ? ' [not accepted as written]' : ''}`
              );
            return h.problem
              ? `${summary(ctx)}\nHandoff recorded, but not accepted as written: ${h.problem} Fix it in the app if needed and record it again with shift "handoff".`
              : summary(ctx);
          };
          // The adapter may check the handoff while the worker can still fix it (its format, or the saved note itself).
          if (typeof adapter.validateHandoff !== 'function') return record(null);
          return Promise.resolve()
            .then(() => adapter.validateHandoff({ ...h }, { persona, role }))
            .then(
              (problem) => record(typeof problem === 'string' && problem.trim() ? problem.trim() : null),
              () => record(null) // a checker that fails must never block a handoff
            );
        }
        case 'remember': {
          const text = typeof a.text === 'string' && a.text.trim() ? a.text : a.fact;
          const kept = a.decided ? ctx.ledger.decide?.(text, rec) : ctx.ledger.know?.(text, rec);
          if (!kept) return `${summary(ctx)}\nNothing to remember: put the conclusion or the decision in text.`;
          st.remembered = (st.remembered || 0) + 1;
          return `${summary(ctx)}\nKept${rec ? ` for ${rec}` : ''}: it stays in front of you for the rest of the shift.`;
        }
        case 'note': {
          const r = notebook.propose(nb, a, {
            observed: ctx.ledger.observedIds,
            today: businessNow().toISOString().slice(0, 10),
            image,
          });
          if (r.ok) {
            nb = r.nb;
            st.notes.accepted++;
            return `${summary(ctx)}\n${
              r.transient ? 'Environment note expires at shift end.' : r.trimmed ? `Noted, shortened to: "${r.text}"` : 'Noted.'
            }`;
          }
          st.notes.refused.push(r.reason);
          return `${summary(ctx)}\nNot noted: ${r.reason}.`;
        }
        case 'idle': {
          st.idle = turn(ctx) - st.lastIdleTurn <= 3 ? st.idle + 1 : 1;
          st.lastIdleTurn = turn(ctx);
          const openOwned = st.claims.filter(
            (c) =>
              !st.handoffs.some((h) => h.record === c) &&
              !st.progress.some((x) => x.record === c && x.state === 'done')
          );
          if (st.idle >= 2 && !openOwned.length && !a.due) {
            const end = () => {
              st.ended = 'two idle checks, nothing open, nothing due';
              return `${summary(ctx)}\nUnderstood: write your report next.`;
            };
            // Before the shift ends for lack of work, the adapter may wait for something the worker is owed (a reply
            // to their own open question): it polls for a few minutes and returns what arrived, or nothing. At most
            // three such waits a shift, never inside the closing minutes.
            if (typeof adapter.waitBeforeIdleEnd !== 'function' || st.idleWaits >= 3 || left() <= closeAt) return end();
            st.idleWaits++;
            return Promise.resolve()
              .then(() => adapter.waitBeforeIdleEnd({ persona, role, waits: st.idleWaits }))
              .then(
                (news) => {
                  if (typeof news !== 'string' || !news.trim()) return end();
                  st.idle = 0;
                  return `${summary(ctx)}\nWhile you waited: ${news.trim().slice(0, 600)}`;
                },
                () => end() // a wait that fails must never keep anyone at work
              );
          }
          if (st.idle >= 2 && openOwned.length)
            return `${summary(ctx)}\nYou still own ${openOwned.join(
              ', '
            )}: hand them off (shift "handoff") before ending.`;
          break;
        }
        case 'advice':
          ctx.signals.askedAdvice = String(a.why || 'asked');
          break;
      }
      return summary(ctx);
    },
    stateForReport() {
      return st;
    },
    /** At the end: the notebook is written by the runner only, after the shift. */
    finish({ report }) {
      if (!nb.summary && report) {
        const outcome = (report.match(/## Outcomes[^\n]*\n([\s\S]*?)(\n## |$)/) || [])[1];
        const s = String(outcome || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, notebook.LIMITS.summary);
        if (
          s &&
          !notebook.environmentNote(outcome) &&
          !notebook.rejectReason(s.slice(0, notebook.LIMITS.text))
        )
        {
          nb.summary = s.slice(0, notebook.LIMITS.text);
          nb.summary_image = image || null;
        }
      }
      // Claimed records not handed off or done stay as open items (only ids the worker saw).
      const done = () => {
        notebook.save(nbFile, nb);
        return { notebook: nbFile, notes: st.notes };
      };
      if (typeof adapter.verifyOpenItem !== 'function') return done();
      // What is still open in the notebook and finished in the app is closed by the runner's own check.
      return resolveVerified().then((closed) => ({ ...done(), resolved: closed }), done);
    },
    /** A report rendered from the runner's own records when the model can't write one (402, allowance, a crash). */
    localReport(ledger, reason) {
      return [
        `(Report written by the runner from the shift record: ${reason}.)`,
        '## Outcomes',
        ...st.progress.filter((x) => x.state === 'done').map((x) => `- ${x.record}: ${x.fact || ''}`),
        st.progress.some((x) => x.state === 'done') ? '' : '- none recorded',
        '## Handoffs (reported)',
        ...st.handoffs.map(
          (h) =>
            `- ${h.record} -> ${h.owner || 'unassigned'}: last ${h.last || '?'}; blocker ${
              h.blocker || 'none'
            }; next ${h.next || '?'}; due ${h.due || '?'}; ${
              h.acknowledged ? 'acknowledged' : 'not acknowledged'
            }`
        ),
        ...st.claims
          .filter(
            (c) =>
              !st.handoffs.some((h) => h.record === c) &&
              !st.progress.some((x) => x.record === c && x.state === 'done')
          )
          .map((c) => `- ${c}: claimed, NOT handed off (the shift stopped)`),
        '## Problems',
        `- the shift stopped: ${reason}`,
        '## The app let me try',
        '- see ui-permitted.jsonl for refusals the runner recorded',
        '## Numbers',
        ledger.text(),
        '## Untouched',
        st.active ? `- ${st.active} (active when the shift stopped)` : '- unknown',
      ].join('\n');
    },
  };
}
const turn = (ctx) => ctx.turn || 0;
