// The trusted side of a confined worker: runs a worker's browser script in the sandbox (worker-sandbox.mjs) and
// carries out its named operations for that worker's OWN identity only. Your coordinator process (the "daemon")
// holds the authenticated pages and calls runConfined(); anything the coordinator runs for itself stays separate.
//
// What a worker can do: open its own signed-in page (the web app, or a second companion app such as a mobile PWA
// when its roster entry says so), move around the app's own origin, use locators (getByRole...), read accessibility snapshots, take screenshots into
// its own folder, read the JSON API with GET as itself, list and upload the documents the coordinator put in its
// upload folder and the files it downloaded itself, save downloads into its own exports folder. What it can't: read or write any other file (run
// folder, answer keys, other workers' shots, env files), sign in as someone else, evaluate JS in the page, reach
// any other origin (the board, the daemon, the internet), open popups, or POST through the API.
import { uiPermittedFinding } from './evidence.mjs';
import { looksSecret } from './live.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SANDBOX = path.join(HERE, 'worker-sandbox.mjs');
export const BROWSER_READS = `Search beyond a clipped snapshot with print(await snap(page, 'main', 1500, { find: 'distinctive words' })). Results are matching accessibility lines, not proof of persistence. Never repeat an uncertain write. Use locators, never evaluate/evaluateAll or DOM callbacks. Find a table's rows by role (getByRole('row'), or locator('[role=row]') inside the grid), never by tag: many apps draw tables without <tr> or <td>, and a locator that finds nothing only times out. A file you downloaded is listed by uploads() and can be uploaded by that name. For a list use await rows.allTextContents(), allInnerTexts() or count(). For one match use first() or nth(i), then textContent(), innerText(), ariaSnapshot(), boundingBox(), isVisible(), isHidden(), isEnabled(), isDisabled(), isChecked() or isEditable(). Use inputValue() only on input, textarea or select. Read labels and cells with innerText(). getAttribute(name) allows aria-*, role, title, href, disabled, value, placeholder, data-testid, data-id, name and type. Example: print(await page.locator('tbody tr').allInnerTexts()).`;
export const NAME_RE = /^[a-z0-9][\w-]{0,40}$/i;
export const FILE_RE = /^[\w][\w.-]{0,100}$/;
/** API paths a worker never reads, even as itself: raw message sources. */
export const API_DENY = /(^|\/)(raw|source|original)(\/|$|\?)|\.eml\b|mail-world\.jsonl/i;
function deniedPath(value) {
  try {
    const decoded = decodeURIComponent(value);
    return API_DENY.test(decoded) || /%[\da-f]{2}/i.test(decoded) || decoded.includes('..');
  } catch {
    return true;
  }
}
/** Server refusals that are not "the UI let me try" findings: a race (someone else saved first), auth, absence, throttling. */
export const UI_PERMITTED_EXCLUDED_CODES = new Set(['VERSION_CONFLICT']);
export const UI_PERMITTED_STATUSES = new Set([400, 403, 409, 422]);

/** A plain file name inside `dir`, never a path, a dotfile, a symlink or anything outside it. */
export function safeFileIn(dir, name) {
  if (typeof name !== 'string' || !FILE_RE.test(name) || deniedPath(name)) return null;
  const root = path.resolve(dir);
  const p = path.resolve(root, name);
  if (path.dirname(p) !== root) return null;
  return p;
}
const MIME = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  csv: 'text/csv',
  txt: 'text/plain',
  json: 'application/json',
  zip: 'application/zip',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
const mimeOf = (name) => MIME[String(name).split('.').pop().toLowerCase()] || 'application/octet-stream';
export function existingSafeFile(dir, name) {
  const p = safeFileIn(dir, name);
  if (!p) return null;
  try {
    const st = fs.lstatSync(p);
    if (!st.isFile() || st.isSymbolicLink()) return null;
    const real = fs.realpathSync(p);
    if (path.dirname(real) !== fs.realpathSync(path.resolve(dir))) return null;
    return real;
  } catch {
    return null;
  }
}

/** Same origin as the web app (`WEB`) or the optional second app (`ALT`), or a path on it. Everything else is refused. */
export function allowedUrl(url, { WEB, ALT }, base) {
  let u;
  try {
    u = new URL(String(url), base || WEB);
  } catch {
    return null;
  }
  const origins = new Set([new URL(WEB).origin, new URL(ALT || WEB).origin]);
  if (!['http:', 'https:'].includes(u.protocol) || !origins.has(u.origin)) return null;
  if (deniedPath(u.pathname)) return null;
  return u.toString();
}

/** 'web', or the name of the second app a roster entry uses. */
const appName = (app) => (typeof app === 'string' && NAME_RE.test(app) ? app : 'web');
const json = (v) => JSON.parse(JSON.stringify(v ?? null));
const reOf = (v) =>
  v && typeof v === 'object' && typeof v.__re === 'string'
    ? new RegExp(v.__re.slice(0, 500), String(v.flags || '').replace(/[^gimsuy]/g, ''))
    : v;
/** Locator options: plain values only (RegExp for name / hasText, a nested chain for has / hasNot). */
const TEXT_OPTIONS = new Set(['name', 'hasText', 'hasNotText']);
const isText = (v) => typeof v === 'string' || v instanceof RegExp;
function opts(o, page, m) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return o;
  const out = {};
  for (const [k, v] of Object.entries(o)) {
    if (['has', 'hasNot'].includes(k) && v && v.__chain) out[k] = buildLocator(page, v.__chain);
    else out[k] = reOf(v);
    // A null / undefined name reaches Playwright's selector escaping and fails with "reading 'unicode'" (FleetSuite
    // F476): say which option was empty instead.
    if (TEXT_OPTIONS.has(k) && !isText(out[k])) {
      throw new Error(`${m}(...) option ${k} must be a string or a RegExp, got ${out[k] === null ? 'null' : typeof out[k]}`);
    }
  }
  return out;
}
/** The first argument of these is the text / role / test id they match. */
const TEXT_FIRST = new Set(['getByRole', 'getByLabel', 'getByText', 'getByTestId', 'getByPlaceholder', 'getByAltText', 'getByTitle']);
const BUILD = new Set([
  'getByRole',
  'getByLabel',
  'getByText',
  'getByTestId',
  'getByPlaceholder',
  'getByAltText',
  'getByTitle',
  'locator',
  'first',
  'last',
  'nth',
  'filter',
  'and',
  'or',
]);
export function buildLocator(page, chain) {
  if (!Array.isArray(chain) || !chain.length || chain.length > 20) throw new Error('bad locator');
  let l = page;
  for (const step of chain) {
    if (!step || !BUILD.has(step.m)) throw new Error(`locator step ${step?.m} is not available`);
    const a = (Array.isArray(step.a) ? step.a : []).map((x) =>
      x && x.__chain
        ? buildLocator(page, x.__chain)
        : x && typeof x === 'object' && !x.__re
        ? opts(x, page, step.m)
        : reOf(x)
    );
    if (TEXT_FIRST.has(step.m) && !isText(a[0])) {
      throw new Error(`${step.m}() needs a string or a RegExp first, got ${a[0] === null ? 'null' : typeof a[0]}`);
    }
    if (step.m === 'locator' && typeof a[0] === 'string' && /^(xpath=|javascript:|_react=|_vue=)/i.test(a[0]))
      throw new Error('that selector engine is not available');
    l = l[step.m](...a);
  }
  return l;
}
const ACTIONS = new Set([
  'click',
  'dblclick',
  'fill',
  'type',
  'pressSequentially',
  'press',
  'check',
  'uncheck',
  'setChecked',
  'selectOption',
  'hover',
  'focus',
  'blur',
  'clear',
  'scrollIntoViewIfNeeded',
  'setInputFiles',
  'waitFor',
  'count',
  'textContent',
  'innerText',
  'inputValue',
  'isVisible',
  'isHidden',
  'isEnabled',
  'isDisabled',
  'isChecked',
  'isEditable',
  'getAttribute',
  'allTextContents',
  'allInnerTexts',
  'ariaSnapshot',
  'boundingBox',
]);
const CLICKS = new Set(['click', 'dblclick', 'press', 'check', 'uncheck', 'setChecked', 'selectOption']);
/** Locator actions that count as using a control (coverage). Reads and waits do not. */
const USES = new Set([
  'click',
  'dblclick',
  'fill',
  'type',
  'pressSequentially',
  'press',
  'check',
  'uncheck',
  'setChecked',
  'selectOption',
  'clear',
  'setInputFiles',
]);
const PAGE_ACTS = new Set([
  'goto',
  'reload',
  'goBack',
  'goForward',
  'waitForTimeout',
  'waitForLoadState',
  'waitForURL',
  'setViewportSize',
  'title',
  'waitForSelector',
  'keyboard.press',
  'keyboard.type',
  'keyboard.down',
  'keyboard.up',
  'keyboard.insertText',
  'mouse.wheel',
  'waitForDownload',
]);

// Search before clipping or diffing. Leave the normal snapshot baseline and toast queue untouched.
async function findSnapshot(page, selector, find, max) {
  if (typeof find !== 'string' || !find.trim() || find.length > 200 || /[\r\n]/.test(find))
    throw new Error('snap find needs 1–200 characters on one line');
  const needle = find.trim().toLowerCase();
  const scope = page.locator(selector).first();
  if (!(await scope.count())) return '[snapshot scope missing; verify saves independently]';
  const tree = await scope.ariaSnapshot({ timeout: 15000 });
  const lines = tree.split('\n');
  let count = 0;
  let excerpts = '';
  for (const [i, line] of lines.entries()) {
    const at = line.toLowerCase().indexOf(needle);
    if (at < 0) continue;
    count++;
    if (excerpts.length >= max) continue;
    const start = Math.max(0, at - 80);
    const end = at + needle.length + 100;
    excerpts += `\nLine ${i + 1}: ${start ? '…' : ''}${line.slice(start, end).trim()}${
      end < line.length ? '…' : ''
    }`;
  }
  const result = `[${count} matching lines of ${lines.length} in accessibility snapshot]${excerpts}`;
  return result.length <= max ? result : result.slice(0, max - 1) + '…';
}

const ISSUES_TOLD = Symbol('dogfood-kit.issuesTold');

/**
 * The operations for one worker. `identity` = { email, app, tz?, role? } from the run roster, where `app` is 'web'
 * or the name you give your second app; `pageFor(opts)` returns that identity's signed-in page; `api(method, path)`
 * is your restricted GET helper, already bound to the identity. `coverage` is a tracker from
 * `createCoverage().for({ worker, role, app })`: pages, controls and API calls are then recorded by themselves.
 */
export function makeOps({
  worker,
  identity,
  pageFor,
  api,
  snap,
  text,
  home,
  WEB,
  ALT,
  nowOffsetMs = 0,
  onTouch = () => {},
  onStatus = () => {},
  onLog = () => {},
  onPrint = () => {},
  record = () => {},
  live = null,
  coverage = null,
}) {
  if (!NAME_RE.test(worker)) throw new Error('bad worker name');
  // Tell live viewers where the pointer goes and what is typed. Costs nothing when nobody is watching, never
  // fails an action, and a field whose kind cannot be read is treated as secret.
  const POINT_CLICK = new Set(['click', 'dblclick', 'check', 'uncheck', 'setChecked', 'selectOption', 'press']);
  const POINT_MOVE = new Set(['hover', 'focus', 'fill', 'type', 'pressSequentially', 'clear', 'setInputFiles']);
  const TYPED = new Set(['fill', 'type', 'pressSequentially', 'press', 'selectOption']);
  const fieldOf = async (target) => {
    const names = ['type', 'autocomplete', 'name', 'id', 'placeholder', 'aria-label'];
    const values = await Promise.all(names.map((n) => target.getAttribute(n, { timeout: 400 })));
    return Object.fromEntries(names.map((n, i) => [n === 'aria-label' ? 'label' : n, values[i]]));
  };
  const typedText = (act, value) =>
    act === 'press' ? `[${value}]` : Array.isArray(value) ? value.join(', ') : typeof value === 'object' ? '' : value;
  async function announce(page, target, act, a, label) {
    if (!live?.watching || !(POINT_CLICK.has(act) || POINT_MOVE.has(act))) return;
    try {
      const box = await target.first().boundingBox({ timeout: 600 });
      const view = page.viewportSize() || {};
      if (box)
        live.pointer({
          x: box.x + box.width / 2,
          y: box.y + box.height / 2,
          kind: POINT_CLICK.has(act) ? 'click' : 'move',
          label,
          w: view.width,
          h: view.height,
        });
      if (!TYPED.has(act)) return;
      let secret = act !== 'press';
      let field = label;
      try {
        const known = await fieldOf(target.first());
        field = known.label || known.placeholder || label;
        secret = act !== 'press' && looksSecret({ ...known, label: `${known.label || ''} ${label}` });
      } catch {
        /* unknown field: typed text stays masked */
      }
      live.key({ field, text: typedText(act, a[0]), secret });
    } catch {
      /* watching is best effort */
    }
  }
  const shotsDir = path.join(home, 'shots', worker);
  const exportsDir = path.join(home, 'exports', worker);
  const uploadsDir = path.join(home, 'uploads', worker);
  const listSafe = (dir) => {
    try {
      return fs.readdirSync(dir).filter((f) => existingSafeFile(dir, f));
    } catch {
      return [];
    }
  };
  /** A saved download is `<ms>-<name>`: the name the app suggested, which is what a person would upload. */
  const downloadName = (f) => f.replace(/^\d{10,}-/, '');
  /**
   * What `setInputFiles` may send: a document the coordinator gave this worker, or a file this worker downloaded
   * itself (the download-then-upload path a person would use). A download goes up under its own name, never the
   * daemon's time-stamped one. Still a plain name inside the worker's own two folders, never a path.
   */
  const uploadable = (name) => {
    const given = existingSafeFile(uploadsDir, name);
    if (given) return given;
    const saved = listSafe(exportsDir)
      .filter((f) => f === name || downloadName(f) === name)
      .sort()
      .pop();
    const file = saved && existingSafeFile(exportsDir, saved);
    if (!file) return null;
    const size = fs.statSync(file).size;
    if (size > 25 * 1024 * 1024) throw new Error('upload: that download is too large to send back (25 MB)');
    return { name: downloadName(saved), mimeType: mimeOf(saved), buffer: fs.readFileSync(file) };
  };
  const handles = new Map(); // h -> page
  // How many of a page's issues the worker has been told. Kept on the page itself, not in this object: a runner
  // that builds the operations anew for every call (one per request) would otherwise replay every old error with
  // each call. A list that was emptied or replaced since starts over.
  const freshIssues = (page) => {
    const all = page.issues || [];
    const seen = page[ISSUES_TOLD];
    const from = seen && seen.list === all && seen.count <= all.length ? seen.count : 0;
    page[ISSUES_TOLD] = { list: all, count: all.length };
    return all.slice(from).map((x) => String(x).slice(0, 170).replace(/\n\s*/g, ' '));
  };
  const pageOf = (h) => {
    const p = handles.get(h);
    if (!p) throw new Error('that page is not open: call P() first');
    return p;
  };
  const answer = (h, value) => {
    const page = handles.get(h);
    return {
      ok: true,
      h,
      url: page ? page.url() : undefined,
      issues: page ? freshIssues(page) : [],
      value: json(value),
    };
  };

  /** API responses a click provoked: a 4xx refusal after the UI let the worker try = a `ui_permitted` candidate. */
  async function watchRefusals(page, label, fn, onFail = null) {
    const refusals = [];
    const failures = [];
    const pending = [];
    const inspect = async (r) => {
      const st = r.status();
      if (st >= 400 && r.url().includes('/api/')) {
        let failed = r.url();
        try {
          failed = new URL(r.url()).pathname.replace(/\/\d+(?=\/|$)/g, '/:id');
        } catch {
          /* keep */
        }
        failures.push({ status: st, method: r.request().method(), route: failed });
      }
      if (!UI_PERMITTED_STATUSES.has(st) || !r.url().includes('/api/')) return;
      if (r.request().method() === 'GET') return;
      let code = null;
      try {
        const b = await r.json();
        code =
          typeof b?.code === 'string'
            ? b.code.slice(0, 60)
            : typeof b?.error?.code === 'string'
            ? b.error.code.slice(0, 60)
            : null;
      } catch {
        /* not JSON */
      }
      if (code && UI_PERMITTED_EXCLUDED_CODES.has(code)) return;
      let route = r.url();
      try {
        route = new URL(r.url()).pathname.replace(/\/\d+(?=\/|$)/g, '/:id');
      } catch {
        /* keep */
      }
      refusals.push({ status: st, code, method: r.request().method(), route });
    };
    const onResp = (r) => pending.push(inspect(r));
    page.on('response', onResp);
    try {
      return await fn();
    } finally {
      await page.waitForTimeout(300).catch(() => {});
      page.off('response', onResp);
      await Promise.allSettled(pending);
      let where = '';
      try {
        where = new URL(page.url()).pathname;
      } catch {
        /* closed */
      }
      const control = String(label || 'control').slice(0, 120);
      for (const f of failures)
        onFail?.({
          ...f,
          uiPermitted: refusals.some((x) => x.status === f.status && x.method === f.method && x.route === f.route),
        });
      for (const x of refusals) {
        const symptom = `HTTP ${x.status}${x.code ? ' ' + x.code : ''}`;
        const finding = uiPermittedFinding(worker, symptom, [control, `${x.method} ${x.route}`, symptom]);
        record({ ...finding, worker, role: identity.role || null, page: where, control, ...x });
      }
    }
  }
  const labelOf = (chain) => {
    const named = [...chain].reverse().find((s) => /^getBy/.test(s.m));
    if (!named) return chain.map((s) => s.m).join('.');
    const [a0, a1] = named.a || [];
    const name = a1?.name?.__re
      ? `/${a1.name.__re}/`
      : a1?.name || (typeof a0 === 'string' ? a0 : a0?.__re ? `/${a0.__re}/` : '');
    return `${named.m === 'getByRole' ? a0 : named.m.replace('getBy', '').toLowerCase()} "${String(
      name
    ).slice(0, 80)}"`;
  };

  return {
    async open({ email, opts: o = {} }) {
      if (email && String(email).toLowerCase() !== String(identity.email).toLowerCase())
        throw new Error(`you can only sign in as yourself (${identity.email})`);
      const app = appName(identity.app);
      if (o.app && o.app !== app) throw new Error(`your account uses the ${app} app`);
      const page = await pageFor({
        app,
        mobile: !!o.mobile,
        tz: typeof o.tz === 'string' && /^[A-Za-z_]+\/[A-Za-z_]+$/.test(o.tz) ? o.tz : identity.tz,
      });
      const h = `p${handles.size + 1}-${page.dfKey || 'page'}`.replace(/[^\w.@#-]/g, '_');
      for (const [k, v] of handles) if (v === page) return { ok: true, h: k, url: page.url(), value: k };
      handles.set(h, page);
      onTouch(page);
      await live?.attach?.(page)?.catch?.(() => {});
      coverage?.attach(page);
      return { ok: true, h, url: page.url(), value: h };
    },
    async page({ h, act, args = [] }) {
      if (!PAGE_ACTS.has(act)) throw new Error(`page.${act} is not available`);
      const page = pageOf(h);
      onTouch(page);
      if (act === 'goto') {
        const url = allowedUrl(args[0], { WEB, ALT }, page.url().startsWith('http') ? page.url() : WEB);
        if (!url) throw new Error('that address is outside the app: only pages of the tenant can be opened');
        await page.goto(url, {
          waitUntil: args[1]?.waitUntil || 'load',
          timeout: Math.min(Number(args[1]?.timeout) || 45000, 60000),
        });
        await coverage?.scan(page);
        return answer(h, null);
      }
      if (act === 'waitForTimeout') {
        await page.waitForTimeout(Math.max(0, Math.min(Number(args[0]) || 0, 30000)));
        return answer(h, null);
      }
      if (act === 'waitForURL') {
        await page.waitForURL(reOf(args[0]), { timeout: Math.min(Number(args[1]?.timeout) || 20000, 45000) });
        return answer(h, null);
      }
      if (act === 'waitForDownload') {
        fs.mkdirSync(exportsDir, { recursive: true, mode: 0o700 });
        const dl = await page.waitForEvent('download', {
          timeout: Math.min(Number(args[0]?.timeout) || 20000, 60000),
        });
        const suggested =
          dl
            .suggestedFilename()
            .replace(/[^\w.-]+/g, '_')
            .slice(-80) || 'download';
        const file = safeFileIn(exportsDir, `${Date.now()}-${suggested}`);
        if (!file) throw new Error('download unavailable');
        await dl.saveAs(file);
        const buf = fs.readFileSync(file);
        const head =
          buf.subarray(0, 4).toString('latin1') === '%PDF'
            ? null
            : buf.subarray(0, 600).toString('utf8').split('\n').slice(0, 3).join('\n');
        return answer(h, {
          suggested,
          file: path.basename(file),
          upload_as: suggested, // the name uploads() lists it under
          size: buf.length,
          pdf: buf.subarray(0, 4).toString('latin1') === '%PDF',
          head,
          lines: head == null ? null : buf.toString('utf8').split('\n').filter(Boolean).length,
        });
      }
      if (act.startsWith('keyboard.')) {
        const k = act.split('.')[1];
        if (live?.watching && ['press', 'type', 'insertText'].includes(k)) {
          // Typed without a locator: the focused element decides whether it may be shown.
          let secret = k !== 'press';
          let field = 'keyboard';
          try {
            const focused = await fieldOf(page.locator(':focus').first());
            field = focused.label || focused.placeholder || focused.name || field;
            secret = k !== 'press' && looksSecret(focused);
          } catch {
            /* unknown field: stays masked */
          }
          live.key({ field, text: typedText(k, args[0]), secret });
        }
        await (k === 'press'
          ? watchRefusals(page, `key ${args[0]}`, () => page.keyboard.press(String(args[0])))
          : page.keyboard[k](String(args[0] ?? '')));
        return answer(h, null);
      }
      if (act === 'mouse.wheel') {
        await page.mouse.wheel(Number(args[0]) || 0, Number(args[1]) || 0);
        return answer(h, null);
      }
      if (act === 'setViewportSize') {
        const { width, height } = args[0] || {};
        await page.setViewportSize({
          width: Math.min(Math.max(320, Number(width) || 1280), 2560),
          height: Math.min(Math.max(480, Number(height) || 900), 1600),
        });
        return answer(h, null);
      }
      if (act === 'waitForSelector') {
        await page
          .locator(String(args[0]))
          .first()
          .waitFor({ timeout: Math.min(Number(args[1]?.timeout) || 20000, 45000) });
        return answer(h, null);
      }
      return answer(h, await page[act](...args.map(json)));
    },
    async loc({ h, chain, act, args = [] }) {
      if (!ACTIONS.has(act)) throw new Error(`locator.${act} is not available`);
      const page = pageOf(h);
      onTouch(page);
      const l = buildLocator(page, chain);
      let a = args.map((x) => reOf(x));
      if (act === 'setInputFiles') {
        const names = (Array.isArray(a[0]) ? a[0] : [a[0]]).map((x) => String(x));
        const files = names.map((n) => uploadable(path.basename(n) === n ? n : '\0'));
        if (files.some((f) => !f))
          throw new Error(
            'upload: use a document name from uploads() (the documents you were given and the files you downloaded); paths are not available'
          );
        // Playwright takes paths or payloads, never both in one call.
        const asPayload = (f) =>
          typeof f === 'string' ? { name: path.basename(f), mimeType: mimeOf(f), buffer: fs.readFileSync(f) } : f;
        a = [files.some((f) => typeof f !== 'string') ? files.map(asPayload) : files];
      }
      if (
        act === 'getAttribute' &&
        !/^(aria-[\w-]+|role|title|href|disabled|value|placeholder|data-testid|data-id|name|type)$/.test(
          String(a[0])
        )
      )
        throw new Error('that attribute is not available');
      await announce(page, l, act, a, labelOf(chain));
      // Coverage: which control this is, read before the action (a click may remove it), and how the use ended.
      const used = coverage && USES.has(act) ? await coverage.use(page, l) : null;
      const value = CLICKS.has(act)
        ? await watchRefusals(
            page,
            labelOf(chain),
            () => l[act](...a),
            used ? (failure) => coverage.outcome(used, failure) : null
          )
        : await l[act](...a);
      if (used) await coverage.scan(page);
      return answer(h, act === 'boundingBox' ? value : value ?? null);
    },
    async snap({ h, sel = 'main', max = 6000, o = {} }) {
      const page = pageOf(h);
      onTouch(page);
      const selector = typeof sel === 'string' ? sel : 'main';
      const limit = Math.min(20000, Math.max(1, Math.trunc(Number(max)) || 6000));
      await coverage?.scan(page);
      if (o?.find !== undefined) return answer(h, await findSnapshot(page, selector, o.find, limit));
      return answer(h, await snap(page, selector, limit, { full: o === 'full' || o?.full === true }));
    },
    async text({ h, sel = 'main' }) {
      const page = pageOf(h);
      return answer(h, String(await text(page, typeof sel === 'string' ? sel : 'main')).slice(0, 20000));
    },
    async shot({ h, name }) {
      const page = pageOf(h);
      const n = String(name || '').replace(/\.png$/, '');
      const file = safeFileIn(shotsDir, `${n}.png`);
      if (!file) throw new Error('shot: the name must be letters, digits, dots, dashes or underscores');
      fs.mkdirSync(shotsDir, { recursive: true, mode: 0o700 });
      await page.screenshot({ path: file, fullPage: false });
      return answer(h, n);
    },
    async api({ method = 'GET', path: p }) {
      if (String(method).toUpperCase() !== 'GET')
        throw new Error('api() only reads (GET): do the task in the UI');
      const clean = String(p || '').replace(/^\/+/, '');
      if (!/^[\w./?=&%,:+-]{1,500}$/.test(clean) || deniedPath(clean))
        throw new Error('api(): that path is not available');
      const out = await api('GET', clean);
      const s = JSON.stringify(out);
      return {
        ok: true,
        value:
          s.length > 60000 ? JSON.parse(JSON.stringify({ truncated: true, head: s.slice(0, 60000) })) : out,
      };
    },
    async uploads() {
      const given = listSafe(uploadsDir);
      // A download is listed under the name the app gave it; the newest wins when a name repeats.
      const own = [...new Set(listSafe(exportsDir).map(downloadName))].filter((n) => !given.includes(n));
      return { ok: true, value: [...given, ...own].sort() };
    },
    sync(op, payload) {
      if (op === 'print') onPrint(String(payload));
      else if (op === 'status') onStatus(String(payload).slice(0, 300));
      else if (op === 'log') onLog(String(payload).slice(0, 500));
    },
    uploadable,
    shotsDir,
    exportsDir,
    uploadsDir,
  };
}

/**
 * Run one worker script in a fresh confined process. Resolves { output, error }. The child gets an empty environment
 * (no password, token or key exists in it), may read only its own file, and is killed at the timeout.
 */
export function runConfined({ code, ops, init = {}, timeoutMs = 300000, nodeArgs = [] }) {
  return new Promise((resolve) => {
    const out = [];
    let error = null;
    let settled = false;
    const child = spawn(
      process.execPath,
      [
        '--permission',
        `--allow-fs-read=${SANDBOX}`,
        '--disallow-code-generation-from-strings',
        ...nodeArgs,
        SANDBOX,
      ],
      { env: {}, stdio: ['ignore', 'ignore', 'pipe', 'ipc'], cwd: HERE }
    );
    let stderr = '';
    child.stderr.on('data', (d) => {
      if (stderr.length < 4000) stderr += d;
    });
    const finish = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) error = err;
      try {
        child.kill('SIGKILL');
      } catch {
        /* gone */
      }
      resolve({ output: out.join('\n'), error });
    };
    const timer = setTimeout(
      () => finish(`call took longer than ${Math.round(timeoutMs / 1000)} s`),
      timeoutMs
    );
    child.on('exit', (c) => {
      if (!settled)
        finish(
          `worker process exited (${c})${stderr ? ': ' + stderr.split('\n').find((l) => l.trim()) : ''}`
        );
    });
    child.on('message', async (m) => {
      if (!m || typeof m !== 'object') return;
      if (m.type === 'ready') {
        child.send({ type: 'run', code, init: JSON.stringify(init) });
        return;
      }
      if (m.type === 'sync') {
        let v = '';
        try {
          v = String(JSON.parse(m.payload));
        } catch {
          return;
        }
        if (m.op === 'print') {
          if (out.reduce((a, x) => a + x.length, 0) < 200000) out.push(v.slice(0, 20000));
        } else ops.sync(m.op, v);
        return;
      }
      if (m.type === 'done') {
        let r = {};
        try {
          r = JSON.parse(m.payload);
        } catch {
          /* keep */
        }
        finish(r.error ? String(r.error).split('\n').slice(0, 12).join('\n') : null);
        return;
      }
      if (m.type === 'op') {
        let reply;
        try {
          const args = JSON.parse(m.payload);
          if (!['open', 'page', 'loc', 'snap', 'text', 'shot', 'api', 'uploads'].includes(m.op))
            throw new Error(`unknown operation ${m.op}`);
          reply = await ops[m.op](args || {});
        } catch (e) {
          reply = {
            ok: false,
            error: String(e?.message || e)
              .split('\n')[0]
              .slice(0, 400),
          };
        }
        if (!settled && child.connected)
          child.send({ type: 'result', id: m.id, payload: JSON.stringify(reply) });
      }
    });
  });
}

/** The worker's identity: the run's roster.json ({ "<worker>": { "email", "app", "tz", "role" } }), never a header. */
export function identityFor(worker, home) {
  try {
    const r = JSON.parse(fs.readFileSync(path.join(home, 'roster.json'), 'utf8'));
    const e = (r.employees || r)[worker];
    if (e && typeof e.email === 'string')
      return {
        email: e.email,
        app: appName(e.app),
        tz: e.tz || null,
        role: e.role || null,
      };
  } catch {
    /* no roster */
  }
  return null;
}
