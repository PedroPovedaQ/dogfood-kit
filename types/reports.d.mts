/**
 * The `report_bug` tool, in OpenAI function-calling form. Pass extra JSON-schema properties for project fields.
 * @param {Record<string, object>} [extraProperties]
 */
export function reportBugTool(extraProperties?: Record<string, object>): {
    type: string;
    function: {
        name: string;
        description: string;
        parameters: {
            type: string;
            properties: {
                title: {
                    type: string;
                    description: string;
                };
                page: {
                    type: string;
                    description: string;
                };
                steps: {
                    type: string;
                    items: {
                        type: string;
                    };
                    description: string;
                };
                expected: {
                    type: string;
                };
                actual: {
                    type: string;
                };
                error: {
                    type: string;
                    description: string;
                };
                severity: {
                    type: string;
                    enum: string[];
                    description: string;
                };
                screenshot: {
                    type: string;
                    description: string;
                };
            };
            required: string[];
        };
    };
};
/**
 * How alike two reports are, from 0 to 1. Two reports are the same bug when they are about the same page AND
 * describe the same symptom: shared words alone never join them (a "review dialog will not open" report is not
 * a "review notification has a typo" report). So the words of the page itself are left out of the comparison,
 * and without a shared page the word score stays under 0.4. The same exact error text is near certainty on the
 * same page and still strong elsewhere.
 * @param {Partial<BugReportInput>} a
 * @param {Partial<BugReportInput>} b
 * @returns {number}
 */
export function similarity(a: Partial<BugReportInput>, b: Partial<BugReportInput>): number;
/**
 * A bug-report ledger in one append-only JSONL file. Safe to share between the workers' runner processes and
 * the coordinator's board.
 *
 * @param {object} options
 * @param {string} options.file The ledger file. Keep it in the private run folder.
 * @param {string} [options.prefix] Id prefix (default `F`, so ids read F1, F2, ...).
 * @param {number} [options.startAt] First number, to continue an existing findings list.
 * @param {number} [options.threshold] Similarity at which a report joins an open one (default 0.55): the same page and the same symptom, or the same exact error text.
 * @param {number} [options.lastActions] How many recent actions to keep as evidence (default 5).
 * @param {(input: any, context: { worker: string, evidence: ReportEvidence }) => Record<string, any> | void} [options.fields]
 *   Adapter hook: return project-specific fields to store with the report (scalars only).
 * @param {(finding: import('./evidence.mjs').Finding, report: BugReport) => void} [options.onFinding]
 *   Called for every new report with a finding candidate, e.g. `run.finding`.
 * @param {(text: string) => string} [options.redact]
 * @param {() => Date} [options.now]
 */
export function createReports({ file, prefix, startAt, threshold, lastActions, fields, onFinding, redact, now, }: {
    file: string;
    prefix?: string;
    startAt?: number;
    threshold?: number;
    lastActions?: number;
    fields?: (input: any, context: {
        worker: string;
        evidence: ReportEvidence;
    }) => Record<string, any> | void;
    onFinding?: (finding: import("./evidence.mjs").Finding, report: BugReport) => void;
    redact?: (text: string) => string;
    now?: () => Date;
}): {
    file: string;
    toFinding: (r: BugReport) => import("./evidence.mjs").Finding;
    /**
     * File a report for a worker. Returns the id of the new report, or of the open report it matches.
     * @param {string} worker
     * @param {BugReportInput} input
     * @param {ReportEvidence} [evidence]
     * @returns {{ id: string, duplicate: boolean, related: string|null, message: string }}
     */
    report(worker: string, input: BugReportInput, evidence?: ReportEvidence): {
        id: string;
        duplicate: boolean;
        related: string | null;
        message: string;
    };
    /**
     * The coordinator's verdict on a report.
     * @param {string} id
     * @param {{ status: ReportStatus, ref?: string, note?: string, by?: string, title?: string }} verdict
     *   `title`: what the report turned out to be, when the reporter's own title claims something that did not
     *   happen. It replaces the title everywhere (the board, the worker's "your reports" list); the reporter's words
     *   stay in `reported_title`.
     * @returns {BugReport}
     */
    triage(id: string, { status, ref, note, by, title }: {
        status: ReportStatus;
        ref?: string;
        note?: string;
        by?: string;
        title?: string;
    }): BugReport;
    /** Every report, oldest first. */
    list(): BugReport[];
    /** @param {string} id */
    get(id: string): BugReport;
    /**
     * The "your reports" list for one worker.
     * @param {string} worker
     * @param {{ unseenOnly?: boolean, mark?: boolean, max?: number }} [options]
     *   `unseenOnly`: only reports whose status changed since the worker was last told. `mark`: remember that it was told.
     * @returns {{ lines: string[], text: string }}
     */
    statusFor(worker: string, { unseenOnly, mark, max }?: {
        unseenOnly?: boolean;
        mark?: boolean;
        max?: number;
    }): {
        lines: string[];
        text: string;
    };
};
/**
 * @typedef {'open'|'confirmed'|'not_a_bug'|'env'|'tooling'|'fixed'} ReportStatus
 *
 * @typedef {object} BugReportInput What a worker sends.
 * @property {string} title
 * @property {string} [page] Page or URL.
 * @property {string|string[]} [steps]
 * @property {string} [expected]
 * @property {string} [actual]
 * @property {string} [error] The exact error text.
 * @property {'low'|'medium'|'high'|'critical'} [severity]
 * @property {string} [screenshot] A screenshot reference.
 *
 * @typedef {object} ReportEvidence What the runner attaches.
 * @property {string[]} [actions] The worker's last actions.
 * @property {string[]} [errors] Refusals, console errors and failed calls it saw.
 * @property {string|null} [screenshot]
 * @property {string} [role]
 *
 * @typedef {object} BugReport
 * @property {string} id
 * @property {string} title
 * @property {string} [reported_title] The reporter's own title, once triage corrected it.
 * @property {string} page
 * @property {string} severity
 * @property {ReportStatus} status
 * @property {string} ref What fixed it, e.g. a pull request.
 * @property {string} note The coordinator's note.
 * @property {string} reporter The first reporter.
 * @property {string[]} reporters Everyone who reported it.
 * @property {number} reports How many times it was reported.
 * @property {string} at
 * @property {string} updated
 * @property {Record<string, string|number|boolean>} fields Project-specific fields from the adapter.
 * @property {object[]} evidence One entry per report.
 */
export const REPORT_STATUSES: string[];
export namespace REPORT_BUG_TOOL {
    export let type: string;
    export namespace _function {
        let name: string;
        let description: string;
        namespace parameters {
            let type_1: string;
            export { type_1 as type };
            export namespace properties {
                namespace title {
                    let type_2: string;
                    export { type_2 as type };
                    let description_1: string;
                    export { description_1 as description };
                }
                namespace page {
                    let type_3: string;
                    export { type_3 as type };
                    let description_2: string;
                    export { description_2 as description };
                }
                namespace steps {
                    let type_4: string;
                    export { type_4 as type };
                    export namespace items {
                        let type_5: string;
                        export { type_5 as type };
                    }
                    let description_3: string;
                    export { description_3 as description };
                }
                namespace expected {
                    let type_6: string;
                    export { type_6 as type };
                }
                namespace actual {
                    let type_7: string;
                    export { type_7 as type };
                }
                namespace error {
                    let type_8: string;
                    export { type_8 as type };
                    let description_4: string;
                    export { description_4 as description };
                }
                namespace severity {
                    let type_9: string;
                    export { type_9 as type };
                    export { SEVERITIES as enum };
                    let description_5: string;
                    export { description_5 as description };
                }
                namespace screenshot {
                    let type_10: string;
                    export { type_10 as type };
                    let description_6: string;
                    export { description_6 as description };
                }
            }
            export let required: string[];
        }
    }
    export { _function as function };
}
export type ReportStatus = "open" | "confirmed" | "not_a_bug" | "env" | "tooling" | "fixed";
/**
 * What a worker sends.
 */
export type BugReportInput = {
    title: string;
    /**
     * Page or URL.
     */
    page?: string;
    steps?: string | string[];
    expected?: string;
    actual?: string;
    /**
     * The exact error text.
     */
    error?: string;
    severity?: "low" | "medium" | "high" | "critical";
    /**
     * A screenshot reference.
     */
    screenshot?: string;
};
/**
 * What the runner attaches.
 */
export type ReportEvidence = {
    /**
     * The worker's last actions.
     */
    actions?: string[];
    /**
     * Refusals, console errors and failed calls it saw.
     */
    errors?: string[];
    screenshot?: string | null;
    role?: string;
};
export type BugReport = {
    id: string;
    title: string;
    /**
     * The reporter's own title, once triage corrected it.
     */
    reported_title?: string;
    page: string;
    severity: string;
    status: ReportStatus;
    /**
     * What fixed it, e.g. a pull request.
     */
    ref: string;
    /**
     * The coordinator's note.
     */
    note: string;
    /**
     * The first reporter.
     */
    reporter: string;
    /**
     * Everyone who reported it.
     */
    reporters: string[];
    /**
     * How many times it was reported.
     */
    reports: number;
    at: string;
    updated: string;
    /**
     * Project-specific fields from the adapter.
     */
    fields: Record<string, string | number | boolean>;
    /**
     * One entry per report.
     */
    evidence: object[];
};
declare const SEVERITIES: string[];
export {};
