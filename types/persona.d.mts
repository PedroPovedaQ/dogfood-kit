/**
 * Run one tool-using employee. The host supplies a confined /work transport,
 * never a function that evaluates worker input in the coordinator process.
 *
 * Pass `reports` (from `createReports`) to give the worker the `report_bug` tool: the runner attaches the last
 * actions, the errors it saw and a screenshot, and tells the worker what became of its earlier reports.
 * `hooks.bugEvidence(persona)` may add `{ errors, screenshot, role }` from the adapter's own records.
 */
export function runPersona({ persona, home, wave, hooks, session, provider, strong, redact: sanitize, daemon, idPatterns, budgetCalls, maxUsd, waveMaxUsd, maxTokens, reports, }: {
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
    reports?: any;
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
