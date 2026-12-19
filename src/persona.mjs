import { verifyHandoffs } from './verification.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { complete, Stop, meter, waveSpent, Advisor, adviceTrigger } from './persona-route.mjs';
import { Ledger, compactMessages, estimateTokens, shouldCompact, fingerprint } from './persona-context.mjs';
import { EMPLOYEE_CALLS } from './employee.mjs';
import { NAME_RE, existingSafeFile } from './worker-browser.mjs';
import { REPORT_BUG_TOOL } from './reports.mjs';

const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'browser',
      description:
        'Run a short script against the real app, signed in as you. `code` is the BODY of an async function with P, snap, shot, issues, print, text, api (GET only), log, status, state, lib, uploads, WEB, ALT in scope. Returns what it printed. Batch two to four dependent reads or fills with checks; keep a consequential save on its own and read it back after.',
      parameters: {
        type: 'object',
        properties: {
          why: { type: 'string', description: 'One short line: what you are doing and why.' },
          code: { type: 'string' },
        },
        required: ['why', 'code'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'look',
      description:
        "See one of your own screenshots (saved with shot(page, name)). Only for what the accessibility snapshot can't tell you (layout, charts, what is visible).",
      parameters: {
        type: 'object',
        properties: { name: { type: 'string', description: 'The name you passed to shot(), without .png' } },
        required: ['name'],
      },
    },
  },
];
const CONSEQUENTIAL =
  /\b(save|submit|send|post|book|invoice|pay|approve|override|apply|reject|confirm|delete|cancel)\b/i;
const ACTION = /\b(click|fill|press|check|select|save|submit|send|book|upload|set)/i;

const ERROR_LINE = /^ERROR|\bHTTP [45]\d\d\b|\b(40[0-9]|422|429|50[0-9])\b.*\b(error|refus|forbidden|denied|failed)|console (error|warning)/i;
const MAX_REPORTS = 12;

/** The newest screenshot in a worker's own folder, as `<worker>/<file>`. */
function latestShot(dir, persona) {
  try {
    const newest = fs
      .readdirSync(dir)
      .filter((f) => existingSafeFile(dir, f) && f.endsWith('.png'))
      .map((f) => ({ f, m: fs.statSync(path.join(dir, f)).mtimeMs }))
      .sort((a, b) => b.m - a.m)[0];
    return newest ? `${persona}/${newest.f}` : null;
  } catch {
    return null;
  }
}

/**
 * Run one tool-using employee. The host supplies a confined /work transport,
 * never a function that evaluates worker input in the coordinator process.
 *
 * Pass `reports` (from `createReports`) to give the worker the `report_bug` tool: the runner attaches the last
 * actions, the errors it saw and a screenshot, and tells the worker what became of its earlier reports.
 * `hooks.bugEvidence(persona)` may add `{ errors, screenshot, role }` from the adapter's own records.
 */
export async function runPersona({
  persona,
  home,
  wave,
  hooks,
  session,
  provider,
  strong,
  redact: sanitize = String,
  daemon,
  idPatterns,
  budgetCalls = hooks.mode === 'employee' ? EMPLOYEE_CALLS : 160,
  maxUsd = 3,
  waveMaxUsd = null,
  maxTokens = 8192,
  reports = null,
}) {
  if (!NAME_RE.test(persona)) throw Error('invalid persona');
  if (
    !Number.isSafeInteger(budgetCalls) ||
    budgetCalls <= 0 ||
    !Number.isFinite(maxUsd) ||
    maxUsd < 0 ||
    (waveMaxUsd != null && (!Number.isFinite(waveMaxUsd) || waveMaxUsd < 0)) ||
    !Number.isSafeInteger(maxTokens) ||
    maxTokens <= 0
  )
    throw Error('invalid budget');
  const secrets = [provider.key, strong?.key].filter(Boolean);
  const redact = (value) =>
    secrets.reduce((s, key) => s.replaceAll(key, '[redacted]'), sanitize(value ?? ''));
  const mode = hooks.mode;
  const workers = path.join(home, 'workers');
  for (const dir of [workers, path.join(home, 'reports')])
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const log = path.join(workers, `${persona}.jsonl`);
  const ev = (e) =>
    fs.appendFileSync(log, redact(JSON.stringify({ t: new Date().toISOString(), ...e })) + '\n', {
      mode: 0o600,
    });
  const meta = {
    persona,
    mode,
    runtime: 'gateway',
    provider: provider.name,
    model: provider.model,
    wave,
    session,
    pid: process.pid,
    started: new Date().toISOString(),
    status: 'working',
    calls: 0,
    turns: 0,
    tokens_in: 0,
    tokens_out: 0,
    tokens_cached: 0,
    tokens_reasoning: 0,
    cost: 0,
    list_cost: 0,
    allowance: null,
    advice: 0,
    advice_cost: 0,
    compactions: 0,
  };
  const save = () =>
    fs.writeFileSync(path.join(workers, `${persona}.json`), redact(JSON.stringify(meta, null, 1)), {
      mode: 0o600,
    });
  save();
  fs.writeFileSync(log, '', { mode: 0o600 });
  ev({
    type: 'start',
    mode,
    provider: provider.name,
    model: provider.model,
    budget: budgetCalls,
    max_usd: maxUsd,
    wave: wave,
  });

  const tools = [...TOOLS, ...(hooks.extraTools || []), ...(reports ? [hooks.reportTool || REPORT_BUG_TOOL] : [])];
  const recent = []; // the last actions and the errors they met, attached to bug reports
  const sawErrors = [];
  let filed = 0;
  const reportStatus = (options) => {
    try {
      return reports ? reports.statusFor(persona, options).text : '';
    } catch {
      return '';
    }
  };
  const ledger = new Ledger(6000, idPatterns);
  const ctx = { calls: 0, turn: 0, ledger, signals: {}, overSaid: false };
  const budget = {
    max: maxUsd,
    spent: () => meta.cost + meta.advice_cost,
    waveMax: waveMaxUsd,
    waveSpent: () => waveSpent(home, wave),
  };
  const advisor = new Advisor(strong);
  // Runner-side checks before the worker reads anything (e.g. notebook items the app shows as finished).
  if (hooks.prepare) {
    try {
      const p = await hooks.prepare();
      if (p?.resolved?.length) ev({ type: 'notebook', resolved: p.resolved.map((x) => redact(x).slice(0, 200)) });
    } catch (e) {
      ev({ type: 'error', text: `prepare: ${redact(e.message)}` });
    }
  }
  let messages = [
    { role: 'system', content: hooks.systemPrompt() },
    {
      role: 'user',
      content: [hooks.firstMessage(ctx), redact(reportStatus({ mark: true }))].filter(Boolean).join('\n\n'),
    },
  ];
  let lastCompact = 0;
  let final = '';
  let lastIntent = '';
  let lastPrint = null;
  let nudges = 0;
  // A reply cut at the output limit before any text or tool call: the next call gets twice the room, once.
  let boosted = false;
  let emptyStop = false;
  const account = (u, kind = 'turn', latency = null) => {
    const source = kind === 'advice' ? strong : provider;
    meta.tokens_in += u.in;
    meta.tokens_out += u.out;
    meta.tokens_cached += u.cached;
    meta.tokens_reasoning += u.reasoning;
    if (kind === 'advice') meta.advice_cost = Math.round((meta.advice_cost + u.cost) * 1e6) / 1e6;
    else meta.cost = Math.round((meta.cost + u.cost) * 1e6) / 1e6;
    if (source.name === 'opencode-go') meta.list_cost = Math.round((meta.list_cost + u.cost) * 1e6) / 1e6;
    if (u.allowance) meta.allowance = u.allowance;
    ev({
      type: 'usage',
      kind,
      turn: ctx.turn,
      in: u.in,
      out: u.out,
      cached: u.cached,
      reasoning: u.reasoning,
      cost: u.cost,
      cost_source: u.cost_source,
      latency_ms: latency,
      ...(u.allowance ? { allowance: u.allowance } : {}),
    });
    meter(home, wave, {
      persona,
      kind,
      provider: source.name,
      cost: u.cost,
      in: u.in,
      out: u.out,
      cached: u.cached,
    });
  };
  try {
    for (let turn = 1; turn <= budgetCalls * 3; turn++) {
      ctx.turn = turn;
      meta.turns = turn;
      const plan = (await hooks.beforeTurn(turn, ctx)) || { tools: true, push: [] };
      messages.push(...plan.push);
      // What became of this worker's bug reports since it was last told (a triage made during the shift).
      const news = turn > 1 ? reportStatus({ unseenOnly: true, mark: true }) : '';
      if (news) {
        ev({ type: 'text', text: `(runner) ${redact(news)}` });
        messages.push({ role: 'user', content: `[runner] ${redact(news)}` });
      }
      if (shouldCompact({ turn, lastCompactTurn: lastCompact, tokens: estimateTokens(messages) })) {
        const before = estimateTokens(messages);
        messages = compactMessages(messages, ledger, { note: hooks.compactNote || '' });
        lastCompact = turn;
        meta.compactions++;
        ev({ type: 'compact', turn, tokens_before: before, tokens_after: estimateTokens(messages) });
      }
      // Advice, when stuck (never for normal polling); the worker re-observes before acting on it.
      const why = adviceTrigger(ctx.signals) || (ctx.signals.askedAdvice ? 'asked' : null);
      if (why && why !== 'final_report' && plan.tools && advisor.available(turn)) {
        try {
          const a = await advisor.ask({
            goal: lastIntent,
            facts: ledger.text().slice(-1500),
            evidence: String(lastPrint || '').slice(0, 2500),
            failed: ctx.signals.failedWhat || '',
            reason: why,
            turn,
            session,
            limits: budget,
          });
          account(a.usage, 'advice');
          meta.advice = advisor.used;
          ev({ type: 'advice', reason: why, model: a.model, text: redact(a.text) });
          messages.push({
            role: 'user',
            content: `[advice from a senior colleague (${why}); look at the page again before acting on it, and it never lifts a hold]: ${a.text}`,
          });
        } catch (e) {
          if (e instanceof Stop) ev({ type: 'advice_skipped', reason: e.reason, text: redact(e.message) });
          else ev({ type: 'advice_failed', text: redact(e.message).slice(0, 300) });
          advisor.cooldownUntilTurn = turn + 3;
        }
        ctx.signals = {};
      }
      const r = await complete(provider, {
        messages,
        tools: plan.tools ? tools : undefined,
        session,
        maxTokens: boosted ? maxTokens * 2 : maxTokens,
        budget,
      });
      account(r.usage, 'turn', r.latency_ms);
      const choice = r.json.choices[0];
      // The model spent its whole output limit (thinking counts) and produced neither text nor a tool call. That is
      // not the worker stopping: it costs no reminder. Once, the call is repeated with twice the room.
      if (choice.finish_reason === 'length' && !String(choice.message?.content || '').trim() && !choice.message?.tool_calls?.length) {
        const limit = boosted ? maxTokens * 2 : maxTokens;
        meta.output_limit_hits = (meta.output_limit_hits || 0) + 1;
        ev({ type: 'output_limit', turn, max_tokens: limit, retried: !boosted });
        if (boosted)
          throw new Stop(
            'output_limit',
            `the model used its whole output limit (${limit} tokens) twice in a row without text or a tool call`
          );
        boosted = true;
        messages.push({
          role: 'user',
          content:
            '[runner] Your last reply ran out of room before it said or did anything: the thinking used all of it. Nothing was lost. Think briefly and take one small step now: a single tool call.',
        });
        continue;
      }
      boosted = false;
      const msg = JSON.parse(
        JSON.stringify(r.json.choices[0].message, (_, v) => (typeof v === 'string' ? redact(v) : v))
      );

      if (msg.content) ev({ type: 'text', text: redact(msg.content).slice(0, 4000) });
      messages.push({
        role: 'assistant',
        content: msg.content || '',
        ...(msg.tool_calls?.length ? { tool_calls: msg.tool_calls } : {}),
      });
      if (!msg.tool_calls?.length) {
        const looksFinal = /(^|\n)#{1,3} /.test(msg.content || '') && (msg.content || '').length > 300;
        if (plan.tools && !looksFinal && ++nudges <= 2) {
          ev({
            type: 'text',
            text: '(runner) nudge: the worker stopped before its report; asked it to continue',
          });
          messages.push({
            role: 'user',
            content:
              mode === 'employee'
                ? 'You stopped without a report. If there is work, continue with your tools; if there is none, say so with shift "idle". The report comes at close.'
                : 'You stopped before finishing. Continue with the next step of your plan using the browser tool. Write the final report (with its sections) only when every step is done or the budget is nearly spent.',
          });
          continue;
        }
        final = msg.content || '';
        emptyStop = !final.trim();
        break;
      }
      // The worker is working again: earlier reminders are behind it.
      nudges = 0;
      const images = [];
      for (const call of msg.tool_calls) {
        let args = {};
        try {
          args = JSON.parse(call.function.arguments || '{}') ?? {};
        } catch {
          /* answered below */
        }
        let result;
        // Every call in a multi-call turn is checked against the budget, not only the turn.
        if (ctx.calls >= budgetCalls || !plan.tools) result = 'Not run: no calls left. Write your report.';
        else if (call.function.name === 'browser') {
          ctx.calls++;
          meta.calls = ctx.calls;
          ev({
            type: 'tool',
            tool: 'browser',
            why: redact(args.why || ''),
            code: redact(args.code || '').slice(0, 4000),
          });
          meta.doing = redact(args.why || '').slice(0, 200);
          save();
          result =
            typeof args.code === 'string' && args.code
              ? await daemon(persona, args.code, { why: redact(args.why || '').slice(0, 200) }).catch(
                  (e) => `ERROR: daemon: ${e.message}`
                )
              : 'ERROR: no code';
          result = redact(result);
          recent.push(`${String(args.why || 'browser').slice(0, 120)} -> ${result.split('\n')[0].slice(0, 160)}`);
          if (recent.length > 8) recent.shift();
          for (const line of result.split('\n'))
            if (ERROR_LINE.test(line)) {
              sawErrors.push(line.trim().slice(0, 300));
              if (sawErrors.length > 8) sawErrors.shift();
            }
          const intent = String(args.why || '')
            .toLowerCase()
            .replace(/\W+/g, ' ')
            .trim()
            .slice(0, 60);
          const failed = /(^|\n)ERROR/.test(result);
          if (failed && intent === lastIntent) {
            ctx.signals.failedSameIntent = (ctx.signals.failedSameIntent || 0) + 1;
            ctx.signals.failedWhat = `${args.why}: ${result.split('\n').find((l) => l.startsWith('ERROR'))}`;
          } else if (!failed) ctx.signals.failedSameIntent = 0;
          const fp = fingerprint(result);
          if (ACTION.test(args.code || '') && lastPrint && fp === fingerprint(lastPrint))
            ctx.signals.unchangedAfterAction = (ctx.signals.unchangedAfterAction || 0) + 1;
          else ctx.signals.unchangedAfterAction = 0;
          if (/toast|saved|success/i.test(result) && failed) ctx.signals.conflict = true;
          lastIntent = intent;
          lastPrint = result;
          ledger.step(turn, args.why, result, { consequential: CONSEQUENTIAL.test(args.why || '') });
        } else if (call.function.name === 'look') {
          ctx.calls++;
          meta.calls = ctx.calls;
          const name = String(args.name || '').replace(/\.png$/, '');
          const file = existingSafeFile(path.join(home, 'shots', persona), `${name}.png`);
          ev({ type: 'tool', tool: 'look', why: `look at ${name}` });
          if (!file) result = `No screenshot of yours named ${name}.`;
          else {
            result = `Showing ${name}.png below.`;
            messages.push({ role: 'tool', tool_call_id: call.id, content: result });
            images.push(
              { type: 'text', text: `Screenshot ${name}:` },
              {
                type: 'image_url',
                image_url: { url: `data:image/png;base64,${fs.readFileSync(file).toString('base64')}` },
              }
            );
            ev({ type: 'result', text: result, shot: `${persona}/${name}.png` });
            continue;
          }
        } else if (call.function.name === 'shift' && hooks.onShift) {
          ev({
            type: 'tool',
            tool: 'shift',
            why: `shift: ${args.action || '?'}`,
            code: redact(JSON.stringify(args)).slice(0, 1500),
          });
          result = await hooks.onShift(args, ctx);
        } else if (call.function.name === 'report_bug' && reports) {
          ev({
            type: 'tool',
            tool: 'report_bug',
            why: `report a bug: ${redact(args.title || '').slice(0, 120)}`,
            code: redact(JSON.stringify(args)).slice(0, 1500),
          });
          if (++filed > MAX_REPORTS) result = 'Not filed: you have reported enough this shift. Put the rest in your report.';
          else
            try {
              const extra = (await hooks.bugEvidence?.(persona)) || {};
              const shots = path.join(home, 'shots', persona);
              const named = String(args.screenshot || '').replace(/\.png$/, '');
              const shot = named && existingSafeFile(shots, `${named}.png`) ? `${persona}/${named}.png` : null;
              const out = reports.report(persona, args, {
                role: extra.role || hooks.role,
                actions: recent,
                errors: [...sawErrors, ...(extra.errors || [])],
                screenshot: shot || extra.screenshot || latestShot(shots, persona),
              });
              ev({ type: 'bug_report', id: out.id, duplicate: out.duplicate, title: redact(args.title || '').slice(0, 160) });
              result = JSON.stringify({ id: out.id, message: out.message });
            } catch (e) {
              result = `Not filed: ${redact(e.message).slice(0, 200)}`;
            }
        } else result = `Unknown tool ${call.function.name}`;
        ev({ type: 'result', text: redact(result).slice(0, 3000) });
        messages.push({ role: 'tool', tool_call_id: call.id, content: redact(result) });
      }
      if (images.length) messages.push({ role: 'user', content: images });
      save();
    }
    if (!final.trim())
      throw emptyStop
        ? new Stop('empty_reply', 'the model answered with no text and no tool call, after the reminders or at the report')
        : new Stop('turns', 'turn limit reached without a report');
    meta.status = 'done';
  } catch (e) {
    meta.status = e instanceof Stop ? 'stopped' : 'failed';
    if (e instanceof Stop) meta.stop_reason = e.reason;
    meta.error = redact(e.message).slice(0, 400);
    ev({ type: 'error', text: meta.error, stop_reason: meta.stop_reason || null });
  }
  if (!final) {
    // No report from the model (a budget stop, a crash): the runner writes one from what it recorded.
    final = hooks.localReport(
      ledger,
      meta.stop_reason ? `${meta.stop_reason} stop` : meta.error || 'no report'
    );
    meta.report_source = 'runner';
  } else meta.report_source = 'model';
  const proposals = hooks.stateForReport?.().handoffs || [];
  if (proposals.length) {
    const { items, ...counts } = await verifyHandoffs(
      proposals.map((handoff) => ({ worker: persona, handoff })),
      hooks.checkHandoff
    );
    meta.handoffs = counts;
    final = final.replace(/^## Handoffs\s*$/im, '## Handoffs (reported)');
    final += '\n\n## Handoff delivery (runner)\n';
    for (const item of items) {
      ev({ type: 'handoff', wave, ...item });
      const { record, owner } = item.handoff;
      final += `- ${String(record || '?').replace(/\s+/g, ' ')} -> ${(owner || 'unassigned').replace(
        /\s+/g,
        ' '
      )} — ${item.delivery}\n`;
    }
  }
  fs.writeFileSync(path.join(home, 'reports', `${persona}.md`), redact(final), { mode: 0o600 });
  ev({ type: 'final', text: redact(final).slice(0, 8000), source: meta.report_source });
  if (hooks.finish) {
    try {
      const f = await hooks.finish({ report: final });
      meta.notebook = f.notes;
    } catch (e) {
      ev({ type: 'error', text: `notebook: ${redact(e.message)}` });
    }
  }
  meta.ended = new Date().toISOString();
  delete meta.doing;
  save();
  return meta;
}
