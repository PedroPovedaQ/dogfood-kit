// Where a persona's model calls go, what they cost, and when a stronger model is asked for advice.
// This is the harness's own client: it shares nothing with whatever AI routing your application has.
//
// Providers (DF_PERSONA_PROVIDER=opencode-go|gateway; default opencode-go when a Go key exists, else gateway):
//   opencode-go  OpenCode Go subscription, https://opencode.ai/inference/go/openai/v1 (OpenAI-compatible). Key from
//                DF_OPENCODE_GO_KEY, else ~/.local/share/opencode/auth.json (.opencode.key). Every call carries
//                `x-opencode-session` (one stable id per persona per shift: it drives their prompt caching; without it
//                Go answers 400 MissingSessionID) and `User-Agent: dogfood-kit/0.1`. Cost = usage.opencode.list_cost
//                (usage.cost is 0 on Go); the allowance is recorded. 429 / rate-limited = an "allowance" stop.
//   gateway      Vercel AI Gateway (DF_AI_GATEWAY_API_KEY), cost = usage.cost. 402 = a "credit" stop.
// Budgets: every request reserves its worst case (prompt estimate + max completion at list prices) against the
// persona's DF_PERSONA_MAX_USD and the wave's DF_WAVE_MAX_USD (a shared append-only ledger, metering only). A missing
// cost is counted at the reservation, never as free.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const UA = 'dogfood-kit/0.1';
export const GO_BASE = (process.env.DF_OPENCODE_GO_BASE_URL || 'https://opencode.ai/inference/go').replace(
  /\/$/,
  ''
);
export const GATEWAY_BASE = (process.env.AI_GATEWAY_BASE_URL || 'https://ai-gateway.vercel.sh/v1').replace(
  /\/$/,
  ''
);
/** List prices per million tokens (input, output), for reservations and for providers that return no cost. */
export const PRICES = {
  'deepseek/deepseek-v4.1-flash': [0.3, 1.2],
  'deepseek-v4.1-flash': [0.3, 1.2],
  'openai/gpt-5.4-mini': [0.75, 4.5],
  'gpt-5.4-mini': [0.75, 4.5],
  'openai/gpt-5.4': [2.5, 15],
  'gpt-5.4': [2.5, 15],
};
const priceOf = (model) => PRICES[model] || PRICES[String(model).split('/').pop()] || [3, 15];
export const costOf = (model, inTok, outTok) =>
  (priceOf(model)[0] * inTok + priceOf(model)[1] * outTok) / 1e6;

export function goKey(env = process.env, home = os.homedir()) {
  if (env.DF_OPENCODE_GO_KEY) return env.DF_OPENCODE_GO_KEY;
  try {
    return (
      JSON.parse(fs.readFileSync(path.join(home, '.local/share/opencode/auth.json'), 'utf8'))?.opencode
        ?.key || null
    );
  } catch {
    return null;
  }
}
export const gatewayKey = (env = process.env) => env.DF_AI_GATEWAY_API_KEY || env.AI_GATEWAY_API_KEY || null;

/** Explicit routes never discover credentials. The environment adapter below opts into discovery. */
export function chatProvider({ name, model, key, userAgent = UA, baseUrl }) {
  const bases = {
    'opencode-go': 'https://opencode.ai/inference/go',
    gateway: 'https://ai-gateway.vercel.sh/v1',
    openai: 'https://api.openai.com/v1',
    anthropic: 'https://api.anthropic.com/v1',
  };
  if (!Object.hasOwn(bases, name) || !model) throw new Stop('configuration');
  const root = (baseUrl || bases[name]).replace(/\/$/, '');
  const url = new URL(root);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.protocol !== 'https:' &&
      !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
  )
    throw new Stop('configuration');
  const go = name === 'opencode-go';
  const base = go ? root + '/openai/v1' : root;
  return {
    name,
    model,
    base,
    key,
    usageUrl: go ? root + '/v1/usage' : null,
    modelsUrl: go ? root + '/v1/models' : base + '/models',
    headers(session) {
      const common = { 'content-type': 'application/json', 'user-agent': userAgent };
      if (name === 'anthropic') return { ...common, 'x-api-key': key, 'anthropic-version': '2023-06-01' };
      return {
        ...common,
        authorization: 'Bearer ' + key,
        ...(go && session ? { 'x-opencode-session': session } : {}),
      };
    },
    public() {
      return { name: this.name, model: this.model, base: this.base };
    },
    toJSON() {
      return this.public();
    },
  };
}

/**
 * Build a route from environment variables (opts into credential discovery).
 * @param {Record<string, string|undefined>} [env]
 * @param {{ home?: string, userAgent?: string }} [options]
 */
export function provider(env = process.env, { home, userAgent } = {}) {
  const go = (env.DF_PERSONA_PROVIDER || (goKey(env, home) ? 'opencode-go' : 'gateway')) === 'opencode-go';
  return chatProvider({
    name: go ? 'opencode-go' : 'gateway',
    userAgent,
    key: go ? goKey(env, home) : gatewayKey(env),
    baseUrl: go ? env.DF_OPENCODE_GO_BASE_URL || GO_BASE : env.AI_GATEWAY_BASE_URL || GATEWAY_BASE,
    model: env.DF_PERSONA_MODEL || (go ? 'deepseek-v4.1-flash' : 'deepseek/deepseek-v4.1-flash'),
  });
}
/**
 * The stronger model for advice: on the gateway by default (DF_PERSONA_STRONG_MODEL); on Go only if /v1/models lists it.
 * @param {Record<string, string|undefined>} [env]
 * @param {{ home?: string, userAgent?: string, goModels?: string[]|null }} [options]
 */
export function strongProvider(env = process.env, { home, userAgent, goModels = null } = {}) {
  const model = env.DF_PERSONA_STRONG_MODEL || 'openai/gpt-5.4-mini';
  const p = provider(env, { home, userAgent });
  if (p.name === 'opencode-go' && goModels && goModels.includes(model.split('/').pop()))
    return { ...p, model: model.split('/').pop() };
  const g = provider({ ...env, DF_PERSONA_PROVIDER: 'gateway' }, { home, userAgent });
  return g.key ? { ...g, model } : null;
}

/** Usage of one response, the same shape for both providers. */
export function usageOf(j, model, reservedUsd) {
  const u = j?.usage || {};
  const go = u.opencode || null;
  const inTok =
    u.prompt_tokens ??
    go?.tokens?.input ??
    (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
  const outTok = u.completion_tokens ?? go?.tokens?.output ?? u.output_tokens ?? 0;
  const cached =
    u.prompt_tokens_details?.cached_tokens ?? go?.tokens?.cache_read ?? u.cache_read_input_tokens ?? 0;
  const reasoning = u.completion_tokens_details?.reasoning_tokens ?? go?.tokens?.reasoning ?? 0;
  let cost = null;
  let source = 'reported';
  if (go && Number.isFinite(go.list_cost) && go.list_cost >= 0) cost = go.list_cost;
  else if (Number.isFinite(u.cost) && u.cost >= 0 && !go) cost = u.cost;
  if (cost == null) {
    cost = inTok || outTok ? costOf(model, inTok, outTok) : reservedUsd;
    source = inTok || outTok ? 'list-price' : 'reservation';
  }
  return {
    in: inTok,
    out: outTok,
    cached,
    reasoning,
    cost,
    cost_source: source,
    allowance: go ? { billing_source: go.billing_source ?? null, allowance: go.allowance ?? null } : null,
  };
}

// --- the wave ledger (metering only) --------------------------------------------------------------------------------
export function ledgerFile(home, wave) {
  const w = /^[\w.-]{1,80}$/.test(wave || '') ? wave : 'default';
  return path.join(home, 'ledger', `${w}.jsonl`);
}
export function waveSpent(home, wave) {
  try {
    return fs
      .readFileSync(ledgerFile(home, wave), 'utf8')
      .split('\n')
      .filter(Boolean)
      .reduce((a, l) => {
        try {
          return a + (JSON.parse(l).cost || 0);
        } catch {
          return a;
        }
      }, 0);
  } catch {
    return 0;
  }
}
export function meter(home, wave, row) {
  const f = ledgerFile(home, wave);
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
  fs.appendFileSync(f, JSON.stringify({ t: new Date().toISOString(), ...row }) + '\n', { mode: 0o600 });
}

/** Stops that are budget events, not product findings. */
export class Stop extends Error {
  constructor(reason, message = reason) {
    super(message);
    this.reason = reason;
  }
}

/**
 * One chat completion with retries for transient errors. `reserveUsd` is checked against both caps before sending.
 * Returns { json, usage, latency_ms }. Throws Stop('credit'|'allowance'|'budget'|'wave_budget') for budget stops.
 */
export async function complete(
  p,
  {
    messages,
    tools,
    session,
    maxTokens = 4096,
    budget: budgetForCall,
    limits,
    signal,
    retries = 3,
    fetchImpl = fetch,
    sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  }
) {
  if (!p.key)
    throw new Stop(
      'no_key',
      `no key for ${p.name} (${
        p.name === 'opencode-go' ? 'DF_OPENCODE_GO_KEY or opencode auth.json' : 'DF_AI_GATEWAY_API_KEY'
      })`
    );
  if (p.name === 'opencode-go' && !session) throw new Stop('configuration');
  const native = p.name === 'anthropic';
  if (native && tools) throw new Stop('unsupported_tools');
  const body = { model: p.model, messages, max_tokens: maxTokens, ...(tools ? { tools } : {}) };
  if (native && messages[0]?.role === 'system') {
    body.system = messages[0].content;
    body.messages = messages.slice(1);
  }
  const wire = JSON.stringify(body, (_, v) =>
    typeof v === 'string' ? v.replaceAll(p.key, '[redacted]') : v
  );
  const reserve = costOf(p.model, Math.ceil(wire.length / 4), maxTokens);
  for (const budget of [budgetForCall, limits].filter(Boolean)) {
    if (budget.spent() + reserve > budget.max)
      throw new Stop(
        'budget',
        `persona budget: $${budget.spent().toFixed(4)} spent + $${reserve.toFixed(4)} worst case > $${
          budget.max
        }`
      );
    if (budget.waveMax != null && budget.waveSpent() + reserve > budget.waveMax)
      throw new Stop(
        'wave_budget',
        `wave budget: $${budget.waveSpent().toFixed(4)} + $${reserve.toFixed(4)} > $${budget.waveMax}`
      );
  }
  const endpoint = p.base + (native ? '/messages' : '/chat/completions');
  for (let attempt = 0; ; attempt++) {
    const t0 = Date.now();
    let r;
    try {
      r = await fetchImpl(endpoint, {
        method: 'POST',
        headers: p.headers(session),
        body: wire,
        redirect: 'error',
        signal: signal ?? AbortSignal.timeout(240_000),
      });
    } catch (e) {
      if (attempt < retries) {
        await sleep(5000 * (attempt + 1));
        continue;
      }
      throw new Error('provider request failed');
    }
    if (r.status === 402) throw new Stop('credit', `${p.name} 402: out of credit`);
    if (r.status === 429 && p.name === 'opencode-go')
      throw new Stop('allowance', 'OpenCode Go allowance reached (429)');
    if ((r.status === 429 || r.status >= 500) && attempt < retries) {
      await sleep(Number(r.headers.get('retry-after')) * 1000 || 5000 * (attempt + 1));
      continue;
    }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const code = j?.error?.code || j?.error?.type || j?.type || '';
      if (/rate.?limit|allowance/i.test(String(code)))
        throw new Stop('allowance', 'provider allowance reached');
      throw new Error(`${p.name} HTTP ${r.status}`);
    }
    if (native) {
      const content = j.content?.find((block) => block.type === 'text')?.text;
      j.choices = [{ message: { role: 'assistant', content } }];
    }
    if (!j.choices?.[0]?.message) throw new Error('invalid provider response');
    return { json: j, usage: usageOf(j, p.model, reserve), latency_ms: Date.now() - t0, reserved: reserve };
  }
}

/**
 * Before a wave on Go: refuse when the 5-hour window is over 80% or any window is rate-limited.
 * @param {any} p
 * @param {{ fetchImpl?: typeof fetch, session?: string, signal?: AbortSignal, allowed?: (response: any) => boolean }} [options]
 * @returns {Promise<{ ok: boolean, why?: string, [key: string]: any }>}
 */
export async function allowanceOk(p, { fetchImpl = fetch, session, signal, allowed } = {}) {
  if (p.name !== 'opencode-go') return { ok: true, why: 'not on Go' };
  try {
    const r = await fetchImpl(p.usageUrl, {
      headers: p.headers(session),
      redirect: 'error',
      signal: signal ?? AbortSignal.timeout(15000),
    });
    const j = await r.json();
    if (!r.ok) return { ok: false, why: 'usage check failed' };
    if (allowed) return { ok: (await allowed(j)) === true };
    const u = j.usage;
    if (!Number.isFinite(u?.rolling?.percent)) return { ok: false, why: 'missing rolling usage' };
    const limited = Object.entries(u)
      .filter(([, v]) => v?.status && v.status !== 'ok')
      .map(([k]) => k);
    if (limited.length) return { ok: false, why: `rate-limited: ${limited.join(', ')}`, usage: u };
    if ((u.rolling?.percent ?? 0) > 80)
      return { ok: false, why: `5-hour window at ${u.rolling.percent}%`, usage: u };
    return { ok: true, usage: u };
  } catch (e) {
    return { ok: false, why: 'usage check failed' };
  }
}
export async function goModels(p, { fetchImpl = fetch } = {}) {
  if (p.name !== 'opencode-go') return null;
  try {
    const r = await fetchImpl(p.modelsUrl, {
      headers: p.headers(),
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    const j = await r.json();
    return (j.data || []).map((m) => m.id);
  } catch {
    return null;
  }
}

// --- advice ------------------------------------------------------------------------------------------------------
export const ADVICE_MAX = Number(process.env.DF_PERSONA_MAX_ADVICE || 3);
export const ADVICE_MAX_USD = Number(process.env.DF_PERSONA_STRONG_MAX_USD || 0.05);
/**
 * When to ask: two failed attempts at one intent, two unchanged screens after expected progress, toast and saved state
 * disagreeing, the worker's own confidence under 0.65, a consequential money / fraud decision, or the final report.
 * Normal polling never triggers it.
 */
export function adviceTrigger(sig) {
  if (sig.final) return 'final_report';
  if ((sig.failedSameIntent || 0) >= 2) return 'two_failures';
  if ((sig.unchangedAfterAction || 0) >= 2) return 'screen_unchanged';
  if (sig.conflict) return 'toast_vs_saved';
  if (typeof sig.confidence === 'number' && sig.confidence < 0.65) return 'low_confidence';
  if (sig.consequential) return 'consequential';
  return null;
}
export class Advisor {
  constructor(p, { max = ADVICE_MAX, maxUsd = ADVICE_MAX_USD, fetchImpl = fetch } = {}) {
    this.p = p;
    this.max = max;
    this.maxUsd = maxUsd;
    this.used = 0;
    this.spent = 0;
    this.fetchImpl = fetchImpl;
    this.cooldownUntilTurn = -1;
  }
  available(turn) {
    return !!this.p && this.used < this.max && this.spent < this.maxUsd && turn >= this.cooldownUntilTurn;
  }
  /** Tool-free: the goal, authorized facts, latest scoped evidence, what failed. One next step, or "hold". */
  async ask({ goal, facts, evidence, failed, reason, turn, session, limits }) {
    const messages = [
      {
        role: 'system',
        content:
          'You advise an employee working in an app. You cannot act. Answer with ONE concrete next step in the app (what to open, what to click or check), or HOLD with the reason when the safe move is to stop and hand off. Never suggest bypassing a hold, a permission, a safety rule or a verification. Two short sentences at most.',
      },
      {
        role: 'user',
        content: `Why you are asked: ${reason}\nGoal: ${String(goal).slice(
          0,
          600
        )}\nWhat is known (from the app): ${String(facts).slice(0, 1500)}\nLatest evidence: ${String(
          evidence
        ).slice(0, 2500)}\nWhat already failed: ${String(failed).slice(0, 800)}`,
      },
    ];
    const budget = { max: this.maxUsd, spent: () => this.spent };
    const r = await complete(this.p, {
      messages,
      session: `${session}-advice`,
      maxTokens: 400,
      budget,
      limits,
      fetchImpl: this.fetchImpl,
    });
    this.used++;
    this.spent += r.usage.cost;
    this.cooldownUntilTurn = turn + 3;
    return {
      text: String(r.json.choices?.[0]?.message?.content || 'HOLD: no advice').slice(0, 600),
      usage: r.usage,
      model: this.p.model,
    };
  }
}
