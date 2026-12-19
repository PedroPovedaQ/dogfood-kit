import { identifier, uiPermittedFinding } from './evidence.mjs';

const kinds = ['read', 'claim', 'fill', 'act', 'handoff'];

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
// Only the project defines test IDs, request matchers and ownership checks.
// The model supplies a symbolic control name and (only for fill) plain text.
export async function browserActions({
  browser,
  identity,
  origin,
  storageState,
  controls,
  finding,
  signedIn,
  ownership,
  path = '/',
  timeout = 5000,
  coverage = null,
}) {
  identifier(identity);
  const base = new URL(origin);
  const local = (url) => new URL(url).origin === origin;
  if (
    !['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname) ||
    !['http:', 'https:'].includes(base.protocol) ||
    !local(new URL(path, base))
  )
    throw Error('invalid app origin');
  const menu = Object.entries(controls).map(([name, c]) => {
    identifier(name);
    if (name === 'done' || !kinds.includes(c.kind) || !c.testId) throw Error('invalid control');
    if (c.kind !== 'read') identifier(c.record);
    if (c.kind === 'read' && c.forbidden) throw Error('forbidden read control');
    if (['claim', 'act', 'handoff'].includes(c.kind) && !c.response && !c.forbidden)
      throw Error('missing response matcher');
    return { name, kind: c.kind, record: c.record };
  });
  const context = await browser.newContext({
    storageState,
    acceptDownloads: false,
    serviceWorkers: 'block',
  });
  const claims = new Map();
  let busy = false;
  try {
    context.setDefaultTimeout(timeout);
    const page = await context.newPage();
    context.on('page', (popup) => {
      if (popup !== page) void popup.close().catch(() => {});
    });
    await context.routeWebSocket('**/*', (socket) => socket.close());
    await context.route('**/*', async (route) => {
      const req = route.request();
      // Playwright routes normally see only the first hop of redirects.
      try {
        if (!local(req.url()) || req.frame() !== page.mainFrame()) return route.abort();
        const response = await route.fetch({ maxRedirects: 0, timeout });
        try {
          if (response.headers().location && response.status() >= 300 && response.status() < 400)
            return await route.abort();
          await route.fulfill({ response });
        } finally {
          await response.dispose();
        }
      } catch {
        await route.abort().catch(() => {});
      }
    });
    const check = async () => {
      if (!local(page.url()) || (await signedIn(page)) !== identity) throw Error('wrong session');
    };
    coverage?.attach(page);
    await page.goto(new URL(path, base).href);
    await check();
    await coverage?.scan(page);

    async function perform(decision) {
      const { action, value } = decision;
      if (typeof action !== 'string' || !Object.hasOwn(controls, action)) return { error: 'denied' };
      const c = controls[action];
      const fill = c.kind === 'fill';
      if (
        Object.keys(decision).length !== (fill ? 2 : 1) ||
        (fill && (typeof value !== 'string' || value.length > 1024))
      )
        return { error: 'denied' };
      await check();
      const target = page.getByTestId(c.testId);
      if (c.kind === 'read') {
        const evidence = await target.innerText();
        return {
          evidence,
          ...(c.navigation ? { navigation: await page.getByTestId(c.navigation).innerText() } : {}),
        };
      }
      const { record, kind } = c;
      if (!(await target.isEnabled())) return { error: 'disabled' };
      const report = (symptom) => finding(uiPermittedFinding(identity, symptom, [action, record, symptom]));
      if (c.forbidden) {
        report('enabled outside role policy');
        return { error: 'role policy' };
      }
      if (kind !== 'claim') {
        const revision = claims.get(record);
        if (!revision || (await ownership(page, record, identity)) !== revision) {
          claims.delete(record);
          return { error: 'claim required' };
        }
        await check();
      }
      const used = coverage ? await coverage.use(page, target) : null;
      if (fill) {
        await target.fill(value);
        return { record, kind };
      }
      if (kind === 'claim' && !claims.has(record) && claims.size >= 6) return { error: 'handoff required' };
      claims.delete(record);
      // Match a request started during this action, never an older in-flight response.
      const [request] = await Promise.all([
        page.waitForRequest(
          (r) =>
            r.method() === c.response.method &&
            local(r.url()) &&
            new URL(r.url()).pathname === c.response.path
        ),
        target.click(),
      ]);
      const response = await request.response();
      if (!response) return { error: 'missing response', uncertain: true };
      const status = response.status();
      if (status >= 400 && status < 500) report('HTTP ' + status);
      if (status >= 400)
        coverage?.outcome(used, { status, method: c.response.method, route: c.response.path, uiPermitted: status < 500 });
      if (!response.ok()) return { error: 'HTTP ' + status, uncertain: status >= 500 };
      await check();
      if (kind === 'claim') {
        const revision = await ownership(page, record, identity);
        if (typeof revision !== 'string' || !revision) return { error: 'claim not confirmed' };
        claims.set(record, revision);
      } else if (!c.confirm || (await c.confirm(page, record, identity)) !== true) {
        return { error: 'unconfirmed write', uncertain: true };
      }
      return { record, kind, status };
    }

    return {
      identity,
      menu,
      close: () => context.close(),
      async execute(decision) {
        if (busy) return { error: 'busy' };
        busy = true;
        try {
          const result = await perform(decision);
          await coverage?.scan(page);
          return result;
        } catch {
          return { error: 'session or action failed', uncertain: true };
        } finally {
          busy = false;
        }
      },
    };
  } catch {
    await context.close();
    throw Error('session setup failed');
  }
}
