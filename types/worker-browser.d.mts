/** A plain file name inside `dir`, never a path, a dotfile, a symlink or anything outside it. */
export function safeFileIn(dir: any, name: any): string;
export function existingSafeFile(dir: any, name: any): string;
/** Same origin as the web app (`WEB`) or the optional second app (`ALT`), or a path on it. Everything else is refused. */
export function allowedUrl(url: any, { WEB, ALT }: {
    WEB: any;
    ALT: any;
}, base: any): string;
export function buildLocator(page: any, chain: any): any;
/**
 * The operations for one worker. `identity` = { email, app, tz?, role? } from the run roster, where `app` is 'web'
 * or the name you give your second app; `pageFor(opts)` returns that identity's signed-in page; `api(method, path)`
 * is your restricted GET helper, already bound to the identity. `coverage` is a tracker from
 * `createCoverage().for({ worker, role, app })`: pages, controls and API calls are then recorded by themselves.
 */
export function makeOps({ worker, identity, pageFor, api, snap, text, home, WEB, ALT, nowOffsetMs, onTouch, onStatus, onLog, onPrint, record, live, coverage, }: {
    worker: any;
    identity: any;
    pageFor: any;
    api: any;
    snap: any;
    text: any;
    home: any;
    WEB: any;
    ALT: any;
    nowOffsetMs?: number;
    onTouch?: () => void;
    onStatus?: () => void;
    onLog?: () => void;
    onPrint?: () => void;
    record?: () => void;
    live?: any;
    coverage?: any;
}): {
    open({ email, opts: o }: {
        email: any;
        opts?: {};
    }): Promise<{
        ok: boolean;
        h: any;
        url: any;
        value: any;
    }>;
    page({ h, act, args }: {
        h: any;
        act: any;
        args?: any[];
    }): Promise<{
        ok: boolean;
        h: any;
        url: any;
        issues: any;
        value: any;
    }>;
    loc({ h, chain, act, args }: {
        h: any;
        chain: any;
        act: any;
        args?: any[];
    }): Promise<{
        ok: boolean;
        h: any;
        url: any;
        issues: any;
        value: any;
    }>;
    snap({ h, sel, max, o }: {
        h: any;
        sel?: string;
        max?: number;
        o?: {};
    }): Promise<{
        ok: boolean;
        h: any;
        url: any;
        issues: any;
        value: any;
    }>;
    text({ h, sel }: {
        h: any;
        sel?: string;
    }): Promise<{
        ok: boolean;
        h: any;
        url: any;
        issues: any;
        value: any;
    }>;
    shot({ h, name }: {
        h: any;
        name: any;
    }): Promise<{
        ok: boolean;
        h: any;
        url: any;
        issues: any;
        value: any;
    }>;
    api({ method, path: p }: {
        method?: string;
        path: any;
    }): Promise<{
        ok: boolean;
        value: any;
    }>;
    uploads(): Promise<{
        ok: boolean;
        value: any[];
    }>;
    sync(op: any, payload: any): void;
    uploadable: (name: any) => string | {
        name: any;
        mimeType: any;
        buffer: NonSharedBuffer;
    };
    shotsDir: string;
    exportsDir: string;
    uploadsDir: string;
};
/**
 * Run one worker script in a fresh confined process. Resolves { output, error }. The child gets an empty environment
 * (no password, token or key exists in it), may read only its own file, and is killed at the timeout.
 */
export function runConfined({ code, ops, init, timeoutMs, nodeArgs }: {
    code: any;
    ops: any;
    init?: {};
    timeoutMs?: number;
    nodeArgs?: any[];
}): Promise<any>;
/** The worker's identity: the run's roster.json ({ "<worker>": { "email", "app", "tz", "role" } }), never a header. */
export function identityFor(worker: any, home: any): {
    email: any;
    app: string;
    tz: any;
    role: any;
};
export const BROWSER_READS: "Search beyond a clipped snapshot with print(await snap(page, 'main', 1500, { find: 'distinctive words' })). Results are matching accessibility lines, not proof of persistence. Never repeat an uncertain write. Use locators, never evaluate/evaluateAll or DOM callbacks. Find a table's rows by role (getByRole('row'), or locator('[role=row]') inside the grid), never by tag: many apps draw tables without <tr> or <td>, and a locator that finds nothing only times out. A file you downloaded is listed by uploads() and can be uploaded by that name. For a list use await rows.allTextContents(), allInnerTexts() or count(). For one match use first() or nth(i), then textContent(), innerText(), ariaSnapshot(), boundingBox(), isVisible(), isHidden(), isEnabled(), isDisabled(), isChecked() or isEditable(). Use inputValue() only on input, textarea or select. Read labels and cells with innerText(). getAttribute(name) allows aria-*, role, title, href, disabled, value, placeholder, data-testid, data-id, name and type. Example: print(await page.locator('tbody tr').allInnerTexts()).";
export const NAME_RE: RegExp;
export const FILE_RE: RegExp;
/** API paths a worker never reads, even as itself: raw message sources. */
export const API_DENY: RegExp;
/** Server refusals that are not "the UI let me try" findings: a race (someone else saved first), auth, absence, throttling. */
export const UI_PERMITTED_EXCLUDED_CODES: Set<string>;
export const UI_PERMITTED_STATUSES: Set<number>;
