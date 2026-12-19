/**
 * Turn a summary (a model's paragraph, or a list) into at most three short bullets. Never paragraphs.
 * @param {string | string[] | null | undefined} input
 * @param {{ max?: number, length?: number }} [options]
 * @returns {string[]}
 */
export function summaryBullets(input: string | string[] | null | undefined, { max, length }?: {
    max?: number;
    length?: number;
}): string[];
/**
 * Group events into a timeline.
 *
 * @param {TimelineEvent[]} events
 * @param {object} [options]
 * @param {'hour'|'day'} [options.period]
 * @param {string} [options.timeZone] IANA zone the groups and clock times use (default UTC).
 * @param {string} [options.locale]
 * @param {{ id: string, label: string, value: string|number }[]} [options.counters] Headline numbers, at most eight.
 * @param {string | string[]} [options.summary] Reduced to at most three bullets.
 * @param {number} [options.maxEntries] Newest entries kept (default 2000).
 * @returns {Timeline}
 */
export function timeline(events: TimelineEvent[], { period, timeZone, locale, counters, summary, maxEntries }?: {
    period?: "hour" | "day";
    timeZone?: string;
    locale?: string;
    counters?: {
        id: string;
        label: string;
        value: string | number;
    }[];
    summary?: string | string[];
    maxEntries?: number;
}): Timeline;
/**
 * Rebuild a timeline from untrusted data, keeping only the fields of the contract. Used by the board before it
 * serves a snapshot, so nothing else an adapter left on the object can reach a browser.
 * @param {any} input
 * @returns {Timeline|null}
 */
export function cleanTimeline(input: any): Timeline | null;
export type TimelineEvent = {
    /**
     * When it happened.
     */
    at: Date | string | number;
    /**
     * Who did it: a person, "Simulator", "Background jobs".
     */
    actor: string;
    role?: string;
    /**
     * A short verb phrase: "booked", "invoiced", "replied to".
     */
    verb: string;
    /**
     * The record it happened to, as a link when possible.
     */
    record?: string | {
        label: string;
        href?: string;
    };
    /**
     * The one number that matters: "$1,250", 3.
     */
    number?: string | number;
    /**
     * A category to filter by: "billing", "mail", "safety".
     */
    kind?: string;
    /**
     * Longer text, shown collapsed.
     */
    detail?: string;
};
export type TimelineEntry = {
    /**
     * ISO time.
     */
    at: string;
    /**
     * Clock time in the chosen zone.
     */
    time: string;
    actor: string;
    initial: string;
    role: string;
    verb: string;
    record: {
        label: string;
        href: string | null;
    } | null;
    number: string;
    kind: string;
    detail: string;
};
export type Timeline = {
    period: "hour" | "day";
    /**
     * At most three short bullets.
     */
    summary: string[];
    counters: {
        id: string;
        label: string;
        value: string;
    }[];
    actors: {
        name: string;
        role: string;
        count: number;
    }[];
    roles: {
        id: string;
        count: number;
    }[];
    kinds: {
        id: string;
        count: number;
    }[];
    /**
     * Newest first.
     */
    groups: {
        id: string;
        label: string;
        count: number;
        entries: TimelineEntry[];
    }[];
    total: number;
    /**
     * Events left out because of `maxEntries`.
     */
    dropped: number;
};
