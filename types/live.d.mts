/**
 * Is this field one whose typed value must never be shown? Judged from its attributes and label.
 * @param {{ type?: string|null, autocomplete?: string|null, name?: string|null, id?: string|null, label?: string|null, placeholder?: string|null }} field
 * @returns {boolean}
 */
export function looksSecret(field?: {
    type?: string | null;
    autocomplete?: string | null;
    name?: string | null;
    id?: string | null;
    label?: string | null;
    placeholder?: string | null;
}): boolean;
/**
 * What a viewer may see of typed text: dots for a secret field, otherwise the redacted text, shortened.
 * @param {unknown} text
 * @param {{ secret?: boolean, redact?: (text: string) => string, max?: number }} [options]
 * @returns {string}
 */
export function maskTyped(text: unknown, { secret, redact, max }?: {
    secret?: boolean;
    redact?: (text: string) => string;
    max?: number;
}): string;
/**
 * A hub for live views of worker pages.
 *
 * @param {object} [options]
 * @param {number} [options.fps] Frames per second for a worker being watched closely (default 4).
 * @param {number} [options.totalFps] Frames per second shared by all workers in a grid (default 12).
 * @param {number} [options.quality] JPEG quality, 1 to 100 (default 45).
 * @param {number} [options.maxWidth]
 * @param {number} [options.maxHeight]
 * @param {(text: string) => string} [options.redact] Applied to every label, caption and typed text.
 * @param {() => number} [options.now]
 */
export function liveHub({ fps, totalFps, quality, maxWidth, maxHeight, redact, now, }?: {
    fps?: number;
    totalFps?: number;
    quality?: number;
    maxWidth?: number;
    maxHeight?: number;
    redact?: (text: string) => string;
    now?: () => number;
}): {
    /** How many viewers are connected. Emitters can skip their work when nobody is watching. */
    readonly watching: number;
    /** Names of the workers that have a page attached. */
    workers: () => string[];
    /**
     * Attach (or replace) a worker's page. Screencasting only runs while somebody is watching.
     * @param {string} worker
     * @param {any} page A Playwright Page.
     */
    attach(worker: string, page: any): Promise<void>;
    detach(worker: any): Promise<void>;
    /** The pointer moved to, or clicked, a point in the page (CSS pixels of the viewport). */
    pointer(worker: any, { x, y, kind, label, w, h }: {
        x: any;
        y: any;
        kind?: string;
        label?: string;
        w?: number;
        h?: number;
    }): void;
    /** Text went into a field, or a key was pressed. Secret fields show dots. */
    key(worker: any, { field, text, secret }: {
        field?: string;
        text?: string;
        secret?: boolean;
    }): void;
    /** Why the worker is doing its current step. Kept, so a viewer who joins later sees it. */
    caption(worker: any, why: any): void;
    /**
     * Subscribe to events. Returns the function that unsubscribes.
     * @param {(event: LiveEvent) => void} send
     * @param {{ focus?: string|null }} [options]
     */
    subscribe(send: (event: LiveEvent) => void, { focus }?: {
        focus?: string | null;
    }): () => void;
    /**
     * Serve the stream as server-sent events. Mount it on a GET route of a loopback server.
     * @param {import('node:http').IncomingMessage} req
     * @param {import('node:http').ServerResponse} res
     */
    sse(req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse): any;
    /** An emitter bound to one worker, for the browser bridge (`makeOps({ live })`). */
    for(worker: any): {
        readonly watching: boolean;
        attach: (page: any) => Promise<void>;
        pointer: (p: any) => void;
        key: (k: any) => void;
        caption: (why: any) => void;
    };
    close(): Promise<void>;
};
/**
 * Relay another process's live stream (for a board that runs apart from the process holding the pages).
 * GET only; the upstream URL and headers are fixed by you, never by the viewer.
 * @param {string} url The upstream `hub.sse` endpoint, on loopback.
 * @param {{ headers?: Record<string, string>, fetchImpl?: typeof fetch }} [options]
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => Promise<void>}
 */
export function relayLive(url: string, { headers, fetchImpl }?: {
    headers?: Record<string, string>;
    fetchImpl?: typeof fetch;
}): (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => Promise<void>;
export type LiveEvent = {
    type: "frame" | "pointer" | "key" | "caption" | "gone" | "unavailable" | "hello";
    worker?: string;
    /**
     * Base64 JPEG (frame).
     */
    data?: string;
    /**
     * Viewport width in CSS pixels.
     */
    w?: number;
    /**
     * Viewport height in CSS pixels.
     */
    h?: number;
    /**
     * Pointer position in CSS pixels.
     */
    x?: number;
    y?: number;
    kind?: "move" | "click";
    /**
     * What the pointer is on.
     */
    label?: string;
    /**
     * The field being typed into.
     */
    field?: string;
    /**
     * What was typed, masked when the field is secret.
     */
    text?: string;
    secret?: boolean;
    /**
     * The current step's reason.
     */
    why?: string;
    at?: number;
};
