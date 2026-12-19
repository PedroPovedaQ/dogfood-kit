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
/**
 * Serve the built-in live board: phase, one row per worker, and your narrative. Scalars only.
 * @param {() => any} snapshot Returns `{ phase, workers, narrative }`, e.g. `run.snapshot(text)`.
 * @param {number} [port] 0 picks a free port.
 * @returns {Promise<import('node:http').Server>}
 */
export function board(snapshot: () => any, port?: number): Promise<import("node:http").Server>;
