/**
 * @typedef {object} Control One entry on the worker's action menu.
 * @property {'read'|'claim'|'fill'|'act'|'handoff'} kind
 * @property {string} testId The `data-testid` of the trusted element.
 * @property {string} [record] Record handle. Required for every kind but `read`.
 * @property {{ method: string, path: string }} [response] The request this control must trigger (claim, act, handoff).
 * @property {(page: any, record: string, identity: string) => Promise<boolean>|boolean} [confirm] Durable confirmation after an act or handoff.
 * @property {boolean} [forbidden] A policy probe: if enabled, record a finding and never click.
 * @property {string} [navigation] Test id of disposable navigation text to return with a read.
 *
 * @typedef {object} Observation
 * @property {string} [error]
 * @property {boolean} [uncertain] The write may or may not have happened; the shift stops.
 * @property {string} [kind]
 * @property {string} [record]
 * @property {number} [status]
 * @property {string} [evidence]
 * @property {string} [navigation]
 *
 * @typedef {object} Actions
 * @property {string} identity
 * @property {{ name: string, kind: string, record?: string }[]} menu
 * @property {(decision: { action: string, value?: string }) => Promise<Observation>} execute
 * @property {() => Promise<void>} close
 *
 * @typedef {object} BrowserActionsOptions
 * @property {any} browser A Playwright `Browser`.
 * @property {string} identity
 * @property {string} origin Loopback origin of the app under test, e.g. `http://127.0.0.1:3000`.
 * @property {any} [storageState] A fresh Playwright storage state for this identity.
 * @property {Record<string, Control>} controls
 * @property {(finding: import('./evidence.mjs').Finding) => void} finding Usually `run.finding`.
 * @property {(page: any) => Promise<string>|string} signedIn Reads the current identity from the UI.
 * @property {(page: any, record: string, identity: string) => Promise<string|null>|string|null} ownership Returns a revision string when this identity owns the record, else null.
 * @property {string} [path]
 * @property {number} [timeout]
 * @property {any} [coverage] A tracker from `createCoverage().for(...)`: records the pages, controls and API calls used.
 */
/**
 * Open an isolated, same-origin browser session that exposes only a named menu of controls.
 * @param {BrowserActionsOptions} options
 * @returns {Promise<Actions>}
 */
export function browserActions({ browser, identity, origin, storageState, controls, finding, signedIn, ownership, path, timeout, coverage, }: BrowserActionsOptions): Promise<Actions>;
/**
 * One entry on the worker's action menu.
 */
export type Control = {
    kind: "read" | "claim" | "fill" | "act" | "handoff";
    /**
     * The `data-testid` of the trusted element.
     */
    testId: string;
    /**
     * Record handle. Required for every kind but `read`.
     */
    record?: string;
    /**
     * The request this control must trigger (claim, act, handoff).
     */
    response?: {
        method: string;
        path: string;
    };
    /**
     * Durable confirmation after an act or handoff.
     */
    confirm?: (page: any, record: string, identity: string) => Promise<boolean> | boolean;
    /**
     * A policy probe: if enabled, record a finding and never click.
     */
    forbidden?: boolean;
    /**
     * Test id of disposable navigation text to return with a read.
     */
    navigation?: string;
};
export type Observation = {
    error?: string;
    /**
     * The write may or may not have happened; the shift stops.
     */
    uncertain?: boolean;
    kind?: string;
    record?: string;
    status?: number;
    evidence?: string;
    navigation?: string;
};
export type Actions = {
    identity: string;
    menu: {
        name: string;
        kind: string;
        record?: string;
    }[];
    execute: (decision: {
        action: string;
        value?: string;
    }) => Promise<Observation>;
    close: () => Promise<void>;
};
export type BrowserActionsOptions = {
    /**
     * A Playwright `Browser`.
     */
    browser: any;
    identity: string;
    /**
     * Loopback origin of the app under test, e.g. `http://127.0.0.1:3000`.
     */
    origin: string;
    /**
     * A fresh Playwright storage state for this identity.
     */
    storageState?: any;
    controls: Record<string, Control>;
    /**
     * Usually `run.finding`.
     */
    finding: (finding: import("./evidence.mjs").Finding) => void;
    /**
     * Reads the current identity from the UI.
     */
    signedIn: (page: any) => Promise<string> | string;
    /**
     * Returns a revision string when this identity owns the record, else null.
     */
    ownership: (page: any, record: string, identity: string) => Promise<string | null> | string | null;
    path?: string;
    timeout?: number;
    /**
     * A tracker from `createCoverage().for(...)`: records the pages, controls and API calls used.
     */
    coverage?: any;
};
