import { randomUUID } from 'node:crypto';

import { allowanceOk, chatProvider, complete, Stop } from './persona-route.mjs';
export { Stop };

/**
 * @typedef {object} Budget
 * @property {{ calls: number, usd: number }} usage
 * @property {(max: number) => (actual: number|null|undefined) => void} reserve Reserve a worst-case charge; call the returned function to settle it.
 *
 * @typedef {object} Model
 * @property {'openai'|'vercel'|'go'|'anthropic'} provider
 * @property {string} key API key, held in memory only and redacted from everything the model sees or says.
 * @property {string} name Model id as the provider names it.
 * @property {number} ceiling Conservative maximum USD charge for one request.
 * @property {number} [maxTokens]
 * @property {string} [baseUrl] HTTPS, or loopback HTTP for stubs.
 * @property {(response: any) => boolean} [allowed] Replaces the default allowance guard (OpenCode Go).
 *
 * @typedef {object} UsageRow
 * @property {string} provider
 * @property {'cheap'|'strong'} tier
 * @property {number|null} input
 * @property {number|null} output
 * @property {number|null} cached
 * @property {number} usd
 * @property {boolean} estimated
 * @property {number} ms
 *
 * @typedef {object} Chat
 * @property {(system: string, messages: {role: string, content: string}[], signal?: AbortSignal) => Promise<string>} ask
 * @property {((facts: any, signal?: AbortSignal) => Promise<string>) | undefined} [advise] Present when a `strong` model is configured.
 */

/**
 * An in-memory spend limit, shared within one Node process.
 * @param {{ calls: number, usd: number }} limits
 * @returns {Budget}
 */
// Reserve synchronously before any await. Parallel shifts can share a wave meter in one process.
export function budget({ calls, usd }) {
  if (!Number.isSafeInteger(calls) || calls < 0 || !Number.isFinite(usd) || usd < 0)
    throw Error('invalid limits');
  let used = 0,
    spent = 0;
  return {
    get usage() {
      return { calls: used, usd: spent };
    },
    reserve(max) {
      if (!(Number.isFinite(max) && max > 0)) throw Error('invalid call ceiling');
      if (used >= calls || spent + max > usd + 1e-12) throw new Stop('budget');
      used++;
      spent += max;
      return (actual) => {
        if (actual === null) used--; // cancelled before dispatch
        spent += (actual ?? 0) - max;
      };
    },
  };
}

/**
 * One conversation for one shift: a cheap model for every turn, an optional strong model for advice.
 * @param {{ cheap: Model, strong?: Model, meter: Budget, wave?: Budget, onUsage?: (row: UsageRow) => void, request?: typeof fetch }} options
 * @returns {Chat}
 */
export function conversation({ cheap, strong, meter, wave, onUsage = () => {}, request = fetch }) {
  const session = randomUUID();
  const secrets = [cheap.key, strong?.key].filter(Boolean);
  const redact = (text) => secrets.reduce((s, key) => s.replaceAll(key, '[redacted]'), text);
  let stopped;
  async function send(model, system, messages, signal) {
    if (stopped) throw new Stop(stopped);
    const { provider, key, name, ceiling, maxTokens = 512 } = model;
    if (!key || !name) throw new Stop('configuration');
    const route = chatProvider({
      name: provider === 'go' ? 'opencode-go' : provider === 'vercel' ? 'gateway' : provider,
      model: name,
      key,
      baseUrl: model.baseUrl,
    });
    const deadline = AbortSignal.any([AbortSignal.timeout(60000), ...(signal ? [signal] : [])]);
    const settle = meter.reserve(ceiling);
    let settleWave;
    try {
      settleWave = wave?.reserve(ceiling);
    } catch (error) {
      settle(null);
      throw error;
    }

    const start = performance.now();
    let accounting = { input: null, output: null, cached: null, usd: ceiling, estimated: true };
    let dispatched = false;
    try {
      if (route.name === 'opencode-go') {
        const check = await allowanceOk(route, {
          fetchImpl: request,
          session,
          signal: deadline,
          allowed: model.allowed,
        });
        if (!check.ok) throw new Stop('allowance');
      }
      deadline.throwIfAborted();
      const turns = [{ role: 'system', content: system }, ...messages];
      dispatched = true;
      const { json, usage } = await complete(route, {
        messages: JSON.parse(JSON.stringify(turns, (_, v) => (typeof v === 'string' ? redact(v) : v))),
        maxTokens,
        session,
        signal: deadline,
        fetchImpl: request,
        retries: 0,
      });
      const estimated = usage.cost_source !== 'reported';
      accounting = {
        input: usage.in,
        output: usage.out,
        cached: usage.cached,
        estimated,
        usd: estimated ? ceiling : usage.cost,
      };
      if (accounting.usd > ceiling) throw new Stop('budget');
      const content = json.choices[0].message.content;
      if (typeof content !== 'string') throw new Stop('provider');
      return redact(content);
    } catch (error) {
      // Never propagate HTTP bodies, headers or transport exceptions.
      stopped = signal?.aborted
        ? 'deadline'
        : error instanceof Stop
        ? error.reason === 'credit'
          ? 'allowance'
          : error.reason
        : 'provider';
      throw new Stop(stopped);
    } finally {
      settle(dispatched ? accounting.usd : null);
      settleWave?.(dispatched ? accounting.usd : null);
      if (dispatched)
        onUsage({
          provider,
          tier: model === cheap ? 'cheap' : 'strong',
          ...accounting,
          ms: Math.round(performance.now() - start),
        });
    }
  }
  return {
    ask: (system, messages, signal) => send(cheap, system, messages, signal),
    advise:
      strong &&
      ((facts, signal) =>
        send(
          strong,
          'Suggest one safe next step or hold. No actions.',
          [{ role: 'user', content: JSON.stringify(facts) }],
          signal
        )),
  };
}

/**
 * Build the message history, masking superseded navigation while keeping all evidence verbatim.
 * @param {any} opening
 * @param {{ decision: any, observation: any }[]} turns
 * @returns {{ role: string, content: string }[]}
 */
// Only disposable navigation chrome is maskable. Preserve the entire evidence payload verbatim.
export function history(opening, turns) {
  const messages = [{ role: 'user', content: JSON.stringify(opening) }];
  const cutoff = Math.floor(turns.length / 8) * 8 - 4;
  for (const [i, { decision, observation }] of turns.entries()) {
    messages.push({ role: 'assistant', content: JSON.stringify(decision) });
    const visible =
      i < cutoff && observation.navigation !== undefined
        ? { ...observation, navigation: '[superseded]' }
        : observation;
    messages.push({ role: 'user', content: JSON.stringify(visible) });
  }
  return messages;
}
