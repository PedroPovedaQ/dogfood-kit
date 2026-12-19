/**
 * @typedef {'plan'|'wave'|'triage'|'fix'|'redeploy'|'verify'|'audit'|'closed'} Phase
 * @typedef {{ identity: string, steps: number, status?: string, action?: string }} WorkerStatus
 * @typedef {object} Run
 * @property {string} dir Absolute path of the private run folder (mode 0700).
 * @property {Phase} phase The current phase.
 * @property {(next: Phase) => void} advance Move to the next phase. Throws on an invalid transition.
 * @property {(type: string, data: Record<string, any>) => void} event Append a row to `events.jsonl`.
 * @property {(row: import('./evidence.mjs').Finding) => void} finding Validate and append a finding revision.
 * @property {(name: string, value: string) => void} secret Write a new private 0600 file. Never overwrites.
 * @property {(narrative: string) => { phase: Phase, workers: WorkerStatus[], narrative: string }} snapshot A curated view for the board.
 * @property {(scope: string[]) => { read(): string[], save(items: string[]): void }} notebook Up to six pending record handles per scope.
 */
/**
 * Create a private run folder under an existing directory that is outside every git checkout.
 * @param {string} parent An existing directory, e.g. `os.homedir()` or `os.tmpdir()`.
 * @returns {Run}
 */
export function createRun(parent: string): Run;
export type Phase = "plan" | "wave" | "triage" | "fix" | "redeploy" | "verify" | "audit" | "closed";
export type WorkerStatus = {
    identity: string;
    steps: number;
    status?: string;
    action?: string;
};
export type Run = {
    /**
     * Absolute path of the private run folder (mode 0700).
     */
    dir: string;
    /**
     * The current phase.
     */
    phase: Phase;
    /**
     * Move to the next phase. Throws on an invalid transition.
     */
    advance: (next: Phase) => void;
    /**
     * Append a row to `events.jsonl`.
     */
    event: (type: string, data: Record<string, any>) => void;
    /**
     * Validate and append a finding revision.
     */
    finding: (row: import("./evidence.mjs").Finding) => void;
    /**
     * Write a new private 0600 file. Never overwrites.
     */
    secret: (name: string, value: string) => void;
    /**
     * A curated view for the board.
     */
    snapshot: (narrative: string) => {
        phase: Phase;
        workers: WorkerStatus[];
        narrative: string;
    };
    /**
     * Up to six pending record handles per scope.
     */
    notebook: (scope: string[]) => {
        read(): string[];
        save(items: string[]): void;
    };
};
