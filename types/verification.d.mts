/** `expect`: { col: value } (equal) or { col: { eq | gte | lte | gt | lt | ne: v } }. Every column must hold. */
export function matches(row: any, expect?: {}): {
    ok: boolean;
    bad: string[];
};
/** Observations by eligible workers since the wave started: pages they reached, code they ran, refusals they hit. */
export function observed(spec: any, { activity, workerEvents, uiPermitted, since, until, roster }: {
    activity?: any[];
    workerEvents?: {};
    uiPermitted?: any[];
    since?: any;
    until?: any;
    roster?: {};
}): {
    ok: boolean;
    hits: {
        t: any;
        worker: any;
        kind: string;
        what: string;
    }[];
};
/** One experiment's state from its three checks (pure). */
export function classify({ pre, exercised, outcome }: {
    pre: any;
    exercised: any;
    outcome: any;
}): {
    state: string;
    why: any;
};
/** Only an independently checked, unique application record proves delivery.
 * On replay the same record must still exist. Never trust a worker's acknowledgement. */
export function verifyHandoffs(proposals: any, check: any): Promise<{
    delivered: number;
    notDelivered: number;
    items: {
        worker: any;
        handoff: any;
        evidence: string;
        delivery: string;
    }[];
}>;
/**
 * Verify a wave privately: preconditions, eligible observations and persisted outcomes, checked separately.
 * @param {any} manifest
 * @param {{ home?: string, since?: string|null, until?: string, run?: (sql: string) => any, checkHandoff?: (handoff: any, ctx: any) => any }} [options]
 * @returns {Promise<any>}
 */
export function verifyWave(manifest: any, { home, since, until, run, checkHandoff }?: {
    home?: string;
    since?: string | null;
    until?: string;
    run?: (sql: string) => any;
    checkHandoff?: (handoff: any, ctx: any) => any;
}): Promise<any>;
export const STATES: string[];
