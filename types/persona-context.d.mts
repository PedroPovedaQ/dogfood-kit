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
export function compactMessages(messages: any, ledger: any, { prefixCount, keep, extra, note }?: {
    prefixCount?: number;
    keep?: any;
    extra?: any[];
    note?: string;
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
export const COMPACT_EVERY_TURNS: any;
export const COMPACT_AT_TOKENS: any;
export const KEEP_EXCHANGES: any;
export namespace CARRY {
    let know: number;
    let decided: number;
    let chars: number;
}
export class Ledger {
    constructor(max: number, patterns: any);
    patterns: any;
    max: number;
    lines: any[];
    pinned: any[];
    known: any[];
    decided: any[];
    observedIds: Set<any>;
    /**
     * The worker's own conclusion ("thread 177 fits T-108: 14 mi deadhead"). Carried word for word across every
     * compaction; one about the same subject replaces the earlier one, and the oldest go first when the block is full.
     */
    know(text: any, subject?: any): boolean;
    /** A decision the worker made, with its reason. Carried like `know`. */
    decide(text: any, subject?: any): boolean;
    /** The "what I know / what I decided" block, or '' when the worker has recorded neither. */
    carried(): string;
    /** One worker step: what it tried and what came back (exact errors, toasts, ids and amounts). */
    step(turn: any, why: any, result: any, { consequential }?: {
        consequential?: boolean;
    }): void;
    /** Facts that must survive every compaction: ownership, commitments, handoffs, uncertain saves. */
    pin(line: any): void;
    text(): string;
}
