/** ~4 characters a token: good enough to decide when to compact and to reserve worst-case spend. */
export function estimateTokens(messages: any): number;
/** The same bytes every call: sections in a fixed order, no timestamps, no per-call values. */
export function stablePrefix(sections: any): any;
/** Exchanges: an assistant message with tool calls plus every tool answer (and the screenshot message) after it. */
export function exchanges(messages: any, from?: number): {
    start: number;
    end: number;
    messages: any[];
    complete: boolean;
}[];
export function shouldCompact({ turn, lastCompactTurn, tokens }: {
    turn: any;
    lastCompactTurn?: number;
    tokens: any;
}): boolean;
export function extractFacts(text: any, patterns?: RegExp[]): {
    ids: any[];
    amounts: string[];
    errors: string[];
    toasts: any[];
};
/**
 * Rebuild the message list: the prefix messages (system + the first task message), one ledger message, then the
 * last KEEP_EXCHANGES complete exchanges, untouched (a tool call never loses its answers).
 */
export function compactMessages(messages: any, ledger: any, { prefixCount, keep, extra }?: {
    prefixCount?: number;
    keep?: number;
    extra?: any[];
}): any[];
/**
 * The page now vs the worker's last look at the same route: added and removed lines, with the open dialog, toasts and
 * alerts always shown. A new route, no earlier look, or a change too big to read as a diff gives the full snapshot.
 */
export function snapDiff(prev: any, next: any, { max }?: {
    max?: number;
}): string;
/** A stable hash of what a result showed, ignoring the toast line and timings: "did the screen change?". */
export function fingerprint(text: any): string;
export const COMPACT_EVERY_TURNS: number;
export const COMPACT_AT_TOKENS: number;
export const KEEP_EXCHANGES: 4;
export class Ledger {
    constructor(max: number, patterns: any);
    patterns: any;
    max: number;
    lines: any[];
    pinned: any[];
    observedIds: Set<any>;
    /** One worker step: what it tried and what came back (exact errors, toasts, ids and amounts). */
    step(turn: any, why: any, result: any, { consequential }?: {
        consequential?: boolean;
    }): void;
    /** Facts that must survive every compaction: ownership, commitments, handoffs, uncertain saves. */
    pin(line: any): void;
    text(): string;
}
