/**
 * @typedef {object} Job
 * @property {string} identity
 * @property {string} role
 * @property {string[]} goals Outcomes this worker owns.
 * @property {string[]} kpis Scorecard tile ids this worker is judged by.
 * @property {string[]} [tasks] Numbered steps for a scripted persona. Omit for employee discretion.
 *
 * @typedef {object} ShiftReport
 * @property {string} identity
 * @property {string} reason Why the shift stopped: `done`, `steps`, `deadline`, `stalled`, `uncertain`, `handoff_needed`, `budget`, `environment`, ...
 * @property {number} steps
 * @property {number} advice
 * @property {string[]} handoffs
 *
 * @typedef {object} ShiftOptions
 * @property {import('./run.mjs').Run} run
 * @property {Job} job
 * @property {import('./browser.mjs').Actions} actions
 * @property {Pick<import('./provider.mjs').Chat, 'ask'|'advise'>} chat
 * @property {import('./evidence.mjs').Tile[]} tiles
 * @property {string} arm Experiment arm, e.g. `A` or `B`.
 * @property {string} tenant Tenant lineage the notebook belongs to.
 * @property {number} [maxSteps]
 * @property {number} [durationMs]
 * @property {number} [maxAdvice]
 * @property {ReturnType<typeof import('./reports.mjs').createReports> | null} [reports] Enables `{"action":"report_bug", ...}`.
 */
/**
 * Run one worker shift: one JSON action per turn until done, out of steps, out of budget or uncertain.
 * @param {ShiftOptions} options
 * @returns {Promise<ShiftReport>}
 */
export function shift({ run, job, actions, chat, tiles, arm, tenant, maxSteps, durationMs, maxAdvice, reports, }: ShiftOptions): Promise<ShiftReport>;
export type Job = {
    identity: string;
    role: string;
    /**
     * Outcomes this worker owns.
     */
    goals: string[];
    /**
     * Scorecard tile ids this worker is judged by.
     */
    kpis: string[];
    /**
     * Numbered steps for a scripted persona. Omit for employee discretion.
     */
    tasks?: string[];
};
export type ShiftReport = {
    identity: string;
    /**
     * Why the shift stopped: `done`, `steps`, `deadline`, `stalled`, `uncertain`, `handoff_needed`, `budget`, `environment`, ...
     */
    reason: string;
    steps: number;
    advice: number;
    handoffs: string[];
};
export type ShiftOptions = {
    run: import("./run.mjs").Run;
    job: Job;
    actions: import("./browser.mjs").Actions;
    chat: Pick<import("./provider.mjs").Chat, "ask" | "advise">;
    tiles: import("./evidence.mjs").Tile[];
    /**
     * Experiment arm, e.g. `A` or `B`.
     */
    arm: string;
    /**
     * Tenant lineage the notebook belongs to.
     */
    tenant: string;
    maxSteps?: number;
    durationMs?: number;
    maxAdvice?: number;
    /**
     * Enables `{"action":"report_bug", ...}`.
     */
    reports?: ReturnType<typeof import("./reports.mjs").createReports> | null;
};
