export function goKey(env?: NodeJS.ProcessEnv, home?: string): any;
/** Explicit routes never discover credentials. The environment adapter below opts into discovery. */
export function chatProvider({ name, model, key, userAgent, baseUrl }: {
    name: any;
    model: any;
    key: any;
    userAgent?: string;
    baseUrl: any;
}): {
    name: any;
    model: any;
    base: any;
    key: any;
    usageUrl: string;
    modelsUrl: string;
    headers(session: any): {
        'x-api-key': any;
        'anthropic-version': string;
        'content-type': string;
        'user-agent': string;
    } | {
        'x-opencode-session'?: any;
        authorization: string;
        'content-type': string;
        'user-agent': string;
    };
    public(): {
        name: any;
        model: any;
        base: any;
    };
    toJSON(): {
        name: any;
        model: any;
        base: any;
    };
};
/**
 * Build a route from environment variables (opts into credential discovery).
 * @param {Record<string, string|undefined>} [env]
 * @param {{ home?: string, userAgent?: string }} [options]
 */
export function provider(env?: Record<string, string | undefined>, { home, userAgent }?: {
    home?: string;
    userAgent?: string;
}): {
    name: any;
    model: any;
    base: any;
    key: any;
    usageUrl: string;
    modelsUrl: string;
    headers(session: any): {
        'x-api-key': any;
        'anthropic-version': string;
        'content-type': string;
        'user-agent': string;
    } | {
        'x-opencode-session'?: any;
        authorization: string;
        'content-type': string;
        'user-agent': string;
    };
    public(): {
        name: any;
        model: any;
        base: any;
    };
    toJSON(): {
        name: any;
        model: any;
        base: any;
    };
};
/**
 * The stronger model for advice: on the gateway by default (DF_PERSONA_STRONG_MODEL); on Go only if /v1/models lists it.
 * @param {Record<string, string|undefined>} [env]
 * @param {{ home?: string, userAgent?: string, goModels?: string[]|null }} [options]
 */
export function strongProvider(env?: Record<string, string | undefined>, { home, userAgent, goModels }?: {
    home?: string;
    userAgent?: string;
    goModels?: string[] | null;
}): {
    model: string;
    name: any;
    base: any;
    key: any;
    usageUrl: string;
    modelsUrl: string;
    headers(session: any): {
        'x-api-key': any;
        'anthropic-version': string;
        'content-type': string;
        'user-agent': string;
    } | {
        'x-opencode-session'?: any;
        authorization: string;
        'content-type': string;
        'user-agent': string;
    };
    public(): {
        name: any;
        model: any;
        base: any;
    };
    toJSON(): {
        name: any;
        model: any;
        base: any;
    };
};
/** Usage of one response, the same shape for both providers. */
export function usageOf(j: any, model: any, reservedUsd: any): {
    in: any;
    out: any;
    cached: any;
    reasoning: any;
    cost: any;
    cost_source: string;
    allowance: {
        billing_source: any;
        allowance: any;
    };
};
export function ledgerFile(home: any, wave: any): string;
export function waveSpent(home: any, wave: any): any;
export function meter(home: any, wave: any, row: any): void;
/**
 * One chat completion with retries for transient errors. `reserveUsd` is checked against both caps before sending.
 * Returns { json, usage, latency_ms }. Throws Stop('credit'|'allowance'|'budget'|'wave_budget') for budget stops.
 */
export function complete(p: any, { messages, tools, session, maxTokens, budget: budgetForCall, limits, signal, retries, fetchImpl, sleep, }: {
    messages: any;
    tools: any;
    session: any;
    maxTokens?: number;
    budget: any;
    limits: any;
    signal: any;
    retries?: number;
    fetchImpl?: typeof fetch;
    sleep?: (ms: any) => Promise<any>;
}): Promise<{
    json: unknown;
    usage: {
        in: any;
        out: any;
        cached: any;
        reasoning: any;
        cost: any;
        cost_source: string;
        allowance: {
            billing_source: any;
            allowance: any;
        };
    };
    latency_ms: number;
    reserved: number;
}>;
/**
 * Before a wave on Go: refuse when the 5-hour window is over 80% or any window is rate-limited.
 * @param {any} p
 * @param {{ fetchImpl?: typeof fetch, session?: string, signal?: AbortSignal, allowed?: (response: any) => boolean }} [options]
 * @returns {Promise<{ ok: boolean, why?: string, [key: string]: any }>}
 */
export function allowanceOk(p: any, { fetchImpl, session, signal, allowed }?: {
    fetchImpl?: typeof fetch;
    session?: string;
    signal?: AbortSignal;
    allowed?: (response: any) => boolean;
}): Promise<{
    ok: boolean;
    why?: string;
    [key: string]: any;
}>;
export function goModels(p: any, { fetchImpl }?: {
    fetchImpl?: typeof fetch;
}): Promise<any>;
/**
 * When to ask: two failed attempts at one intent, two unchanged screens after expected progress, toast and saved state
 * disagreeing, the worker's own confidence under 0.65, a consequential money / fraud decision, or the final report.
 * Normal polling never triggers it.
 */
export function adviceTrigger(sig: any): "final_report" | "two_failures" | "screen_unchanged" | "toast_vs_saved" | "low_confidence" | "consequential";
export const UA: "dogfood-kit/0.1";
export const GO_BASE: string;
export const GATEWAY_BASE: string;
/** List prices per million tokens (input, output), for reservations and for providers that return no cost. */
export const PRICES: {
    'deepseek/deepseek-v4.1-flash': number[];
    'deepseek-v4.1-flash': number[];
    'openai/gpt-5.4-mini': number[];
    'gpt-5.4-mini': number[];
    'openai/gpt-5.4': number[];
    'gpt-5.4': number[];
};
export function costOf(model: any, inTok: any, outTok: any): number;
export function gatewayKey(env?: NodeJS.ProcessEnv): string;
/** Stops that are budget events, not product findings. */
export class Stop extends Error {
    constructor(reason: any, message?: any);
    reason: any;
}
export const ADVICE_MAX: number;
export const ADVICE_MAX_USD: number;
export class Advisor {
    constructor(p: any, { max, maxUsd, fetchImpl }?: {
        max?: number;
        maxUsd?: number;
        fetchImpl?: typeof fetch;
    });
    p: any;
    max: number;
    maxUsd: number;
    used: number;
    spent: number;
    fetchImpl: typeof fetch;
    cooldownUntilTurn: number;
    available(turn: any): boolean;
    /** Tool-free: the goal, authorized facts, latest scoped evidence, what failed. One next step, or "hold". */
    ask({ goal, facts, evidence, failed, reason, turn, session, limits }: {
        goal: any;
        facts: any;
        evidence: any;
        failed: any;
        reason: any;
        turn: any;
        session: any;
        limits: any;
    }): Promise<{
        text: string;
        usage: {
            in: any;
            out: any;
            cached: any;
            reasoning: any;
            cost: any;
            cost_source: string;
            allowance: {
                billing_source: any;
                allowance: any;
            };
        };
        model: any;
    }>;
}
