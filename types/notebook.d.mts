export function notebookPath(home: any, tenant: any, employee: any): string;
export function environmentNote(text: any): boolean;
export function rejectReason(text: any): "empty" | "too long" | "mentions test material" | "reads like an instruction" | "sensitive detail" | "speculation, not a witnessed fact";
export function load(file: any, meta?: {}): any;
export function save(file: any, nb: any): void;
/**
 * A proposal from the worker. `observed` = record ids seen in the worker's own tool results this shift (the ledger);
 * returns { ok, reason?, nb }.
 * @param {any} nb
 * @param {any} p
 * @param {{ observed?: Set<string>, today?: string, image?: string }} [options]
 */
export function propose(nb: any, p: any, { observed, today, image }?: {
    observed?: Set<string>;
    today?: string;
    image?: string;
}): {
    ok: boolean;
    reason: string;
    nb: any;
    transient?: undefined;
} | {
    ok: boolean;
    transient: boolean;
    nb: any;
    reason?: undefined;
} | {
    ok: boolean;
    nb: any;
    reason?: undefined;
    transient?: undefined;
};
export function fits(nb: any): boolean;
/**
 * At the start of a shift: drop resolved items (one shift old), quirks from another image, notes unverified for 3 waves.
 * @param {any} nb
 * @param {{ image?: string, wave?: string|number }} [options]
 */
export function startShift(nb: any, { image, wave }?: {
    image?: string;
    wave?: string | number;
}): any;
export namespace LIMITS {
    let bytes: number;
    let tokens: number;
    let open: number;
    let teammates: number;
    let practices: number;
    let summary: number;
    let text: number;
}
export function empty(meta?: {}): {
    v: number;
    role: any;
    arm: any;
    tenant: any;
    image: any;
    shifts: number;
    wave: number;
    open: any[];
    teammates: any[];
    practices: any[];
    summary: any;
};
export function promptText(nb: any): string;
