/**
 * @typedef {object} Finding
 * @property {string} id
 * @property {string} identity The worker who hit it.
 * @property {'ui_permitted'|'problem'|'audit'|'friction'} type
 * @property {'design'|'misalignment'|'verification'|'unknown'} mast First evidenced MAST failure category.
 * @property {'product'|'worker'|'fixture'|'environment'|'unknown'} cause Independent cause attribution.
 * @property {'pending'|'unexercised'|'blocked'|'reproduced'|'verified'|'failed'} replay
 * @property {string} symptom
 * @property {string[]} evidence Non-empty quoted evidence strings.
 * @property {string} [build] Required when `replay` is `verified`.
 * @property {string} [recheck] Required when `replay` is `verified`.
 *
 * @typedef {object} Tile One number on a scorecard.
 * @property {string} id
 * @property {string} label
 * @property {string} unit
 * @property {number|null} value `null` means unknown; `reason` then says why.
 * @property {number|string} [target]
 * @property {number|null} [denominator]
 * @property {string} [reason]
 */
/**
 * @param {unknown} value
 * @returns {string} The same value, if it is a safe identifier (letters, digits, `_`, `-`, up to 64).
 */
export function identifier(value: unknown): string;
/**
 * Validate a finding before it is appended. Throws an AssertionError on a bad row.
 * @param {Finding} row
 * @returns {Finding}
 */
export function validateFinding(row: Finding): Finding;
/**
 * Build a pending `ui_permitted` finding: the UI offered an action the server refused.
 * @param {string} identity
 * @param {string} symptom
 * @param {string[]} evidence
 * @returns {Finding}
 */
export function uiPermittedFinding(identity: string, symptom: string, evidence: string[]): Finding;
/**
 * Read a scorecard through your own authorized query, keeping only the contract fields.
 * A failing query yields one `unknown` tile instead of throwing.
 * @param {() => Tile[] | Promise<Tile[]>} query
 * @returns {Promise<Tile[]>}
 */
export function scorecard(query: () => Tile[] | Promise<Tile[]>): Promise<Tile[]>;
/**
 * Render tiles as plain text for a worker prompt.
 * @param {Tile[]} tiles
 * @returns {string}
 */
export function render(tiles: Tile[]): string;
export type Finding = {
    id: string;
    /**
     * The worker who hit it.
     */
    identity: string;
    type: "ui_permitted" | "problem" | "audit" | "friction";
    /**
     * First evidenced MAST failure category.
     */
    mast: "design" | "misalignment" | "verification" | "unknown";
    /**
     * Independent cause attribution.
     */
    cause: "product" | "worker" | "fixture" | "environment" | "unknown";
    replay: "pending" | "unexercised" | "blocked" | "reproduced" | "verified" | "failed";
    symptom: string;
    /**
     * Non-empty quoted evidence strings.
     */
    evidence: string[];
    /**
     * Required when `replay` is `verified`.
     */
    build?: string;
    /**
     * Required when `replay` is `verified`.
     */
    recheck?: string;
};
/**
 * One number on a scorecard.
 */
export type Tile = {
    id: string;
    label: string;
    unit: string;
    /**
     * `null` means unknown; `reason` then says why.
     */
    value: number | null;
    target?: number | string;
    denominator?: number | null;
    reason?: string;
};
