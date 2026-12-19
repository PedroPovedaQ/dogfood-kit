/**
 * Run one tool-using employee. The host supplies a confined /work transport,
 * never a function that evaluates worker input in the coordinator process.
 */
export function runPersona({ persona, home, wave, hooks, session, provider, strong, redact: sanitize, daemon, idPatterns, budgetCalls, maxUsd, waveMaxUsd, maxTokens, }: {
    persona: any;
    home: any;
    wave: any;
    hooks: any;
    session: any;
    provider: any;
    strong: any;
    redact?: StringConstructor;
    daemon: any;
    idPatterns: any;
    budgetCalls?: number;
    maxUsd?: number;
    waveMaxUsd?: any;
    maxTokens?: number;
}): Promise<{
    persona: any;
    mode: any;
    runtime: string;
    provider: any;
    model: any;
    wave: any;
    session: any;
    pid: number;
    started: string;
    status: string;
    calls: number;
    turns: number;
    tokens_in: number;
    tokens_out: number;
    tokens_cached: number;
    tokens_reasoning: number;
    cost: number;
    list_cost: number;
    allowance: any;
    advice: number;
    advice_cost: number;
    compactions: number;
}>;
