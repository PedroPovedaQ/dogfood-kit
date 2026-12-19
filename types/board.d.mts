/**
 * Host a trusted renderer on loopback. Only explicitly opted-in adapters can handle POST requests.
 * @param {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => unknown} handle
 * @param {{ port?: number, localhost?: boolean, post?: boolean }} [options]
 * @returns {Promise<import('node:http').Server>}
 */
export function serveBoard(handle: (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => unknown, { port, localhost, post }?: {
    port?: number;
    localhost?: boolean;
    post?: boolean;
}): Promise<import("node:http").Server>;
/** Workers, reduced to the scalars the board shows. */
export function cleanWorkers(workers: any): {
    identity: any;
    role: any;
    status: any;
    action: any;
    why: any;
    steps: any;
    calls: any;
    cost: any;
    lastActivity: any;
    findings: any;
    screenshot: string;
}[];
/** Findings and bug reports, reduced to what the findings table and its evidence dialog show. */
export function cleanFindings(rows: any): {
    id: string;
    title: string;
    page: string;
    severity: string;
    status: string;
    ref: string;
    note: string;
    reporter: string;
    reporters: string[];
    reports: any;
    at: string;
    updated: string;
    triage: boolean;
    shotHref: string;
    fields: {
        [k: string]: any;
    };
    evidence: any;
}[];
/**
 * Serve the built-in live board: the phase, a stable sortable worker list, a timeline of what happened and the
 * findings table. Only whitelisted fields reach the browser.
 *
 * @param {() => any} snapshot Returns `{ phase, workers, narrative?, timeline?, findings? }`, e.g. `run.snapshot(text)`.
 *   `timeline` comes from `timeline()`; `findings` defaults to the bug reports when `reports` is given.
 * @param {number | { port?: number, title?: string, shot?: ((identity: string) => any) | null, live?: ReturnType<typeof import('./live.mjs').liveHub> | null, reports?: ReturnType<typeof import('./reports.mjs').createReports> | null, coverage?: any }} [options]
 *   A port (0 picks a free one), or options. `live` adds the live view of every worker; `reports` lets the
 *   coordinator triage bug reports from the board; `shot(identity)` returns a worker's latest screenshot (PNG or
 *   JPEG bytes, or null), shown when a page cannot be streamed. `coverage` is a `createCoverage()` recorder or a
 *   function returning a coverage report: it adds the App coverage panel.
 * @returns {Promise<import('node:http').Server>}
 */
export function board(snapshot: () => any, options?: number | {
    port?: number;
    title?: string;
    shot?: ((identity: string) => any) | null;
    live?: ReturnType<typeof import("./live.mjs").liveHub> | null;
    reports?: ReturnType<typeof import("./reports.mjs").createReports> | null;
    coverage?: any;
}): Promise<import("node:http").Server>;
/**
 * The browser side of the board (`window.DogfoodBoard`: `table`, `findings`, `timeline`, `live`, `coverage`) and its
 * stylesheet, as strings to inline into a page served by `serveBoard`.
 */
export const BOARD_KIT: Readonly<{
    js: string;
    css: string;
}>;
export function boardKitTags(): string;
