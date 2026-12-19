// App coverage: how much of the possible UI the workers really used. Collected by the browser layer while workers
// work (pages visited, controls seen and used, API calls and their outcomes), compared with a "universe" the
// adapter supplies or a read-only crawl discovers. Coverage is its own panel: it never mixes with the scorecard.
//
// Nothing here records what a worker typed or read: only route patterns, control names and status codes.
import fs from 'node:fs';
import path from 'node:path';

const WAVE_RE = /^[\w.-]{1,80}$/;
/** A path segment that is a record id: digits, a UUID, a long hex string or a ULID. */
const ID_SEGMENT =
  /^(\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{16,}|[0-9A-HJKMNP-TV-Z]{26})$/i;
const MAX_CONTROLS = 5000;

const segments = (p) => String(p).split('/').filter(Boolean);
const literals = (pattern) => segments(pattern).filter((s) => !s.startsWith(':') && s !== '*').length;
function matchesPattern(pattern, parts) {
  const want = segments(pattern);
  for (let i = 0; i < want.length; i++) {
    if (want[i] === '*') return true;
    if (i >= parts.length) return false;
    if (!want[i].startsWith(':') && want[i].toLowerCase() !== parts[i].toLowerCase()) return false;
  }
  return want.length === parts.length;
}
const patternOf = (r) => (typeof r === 'string' ? r : r?.path);

/**
 * A URL or path as a route pattern: `/loads/123?tab=2` becomes `/loads/:id`. `patterns` (strings or `{ path }`,
 * with `:name` for one segment and a trailing `*` for the rest) win, most specific first; otherwise record ids
 * (digits, UUIDs, long hex, ULIDs) become `:id`. A hash router's `#/path` is read as the path.
 *
 * @param {string} input
 * @param {(string | { path: string })[]} [patterns]
 * @param {{ hash?: boolean }} [options] `hash: false` ignores `#/…` (API paths).
 */
export function normalizeRoute(input, patterns = [], { hash = true } = {}) {
  let p = String(input ?? '');
  try {
    const u = new URL(p, 'http://app.invalid');
    p = hash && u.hash.startsWith('#/') ? u.hash.slice(1).split('?')[0] : u.pathname;
  } catch {
    p = p.split(/[?#]/)[0];
  }
  try {
    p = decodeURIComponent(p);
  } catch {
    /* keep */
  }
  const parts = segments(p);
  const known = patterns
    .map(patternOf)
    .filter((x) => typeof x === 'string' && matchesPattern(x, parts))
    .sort((a, b) => literals(b) - literals(a) || segments(b).length - segments(a).length)[0];
  if (known) return known.length > 1 ? known.replace(/\/+$/, '') : known;
  return '/' + parts.map((s) => (ID_SEGMENT.test(s) ? ':id' : s)).join('/');
}

/** An app served under a path (`/driver`) has its routes read without it, unless the address is a `#/` route. */
function withoutBase(url, base) {
  if (!base) return url;
  try {
    const u = new URL(String(url), 'http://app.invalid');
    if (!u.hash.startsWith('#/') && (u.pathname === base || u.pathname.startsWith(base + '/'))) return u.pathname.slice(base.length) || '/';
  } catch {
    /* not an address */
  }
  return url;
}
/** Routes of a second app carry its name: `driver:/loads/:id`. */
export const routeKey = (app, route) => (app && app !== 'web' ? `${app}:${route}` : route);
const stable = (s, n = 80) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\d+/g, '#')
    .slice(0, n);

/**
 * The stable identity of a control: its `data-testid` when it has one, else role + accessible name + route.
 * Digits are folded (`row-12` and `row-40` are one control) so a list does not become a thousand controls.
 *
 * @param {{ testid?: string | null, role?: string | null, name?: string | null, route?: string | null }} control
 */
export function controlKey({ testid, role, name, route }) {
  if (testid) return 'testid:' + stable(testid, 120);
  return `${stable(role || 'control', 30).toLowerCase()}:${stable(name).toLowerCase() || '(unnamed)'}@${route || '/'}`;
}

/** What counts as a control on a page. Options and table rows are left out: they are data, not UI. */
export const INTERACTIVE =
  'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio],[role=checkbox],[role=radio],[role=switch],[role=combobox],[role=textbox],[role=slider]';

/**
 * Runs in the page (trusted side only). Describes the rendered controls under `root`, or with `self` the control
 * `root` belongs to. Reads names and roles, never values.
 */
/* c8 ignore start */
function collectControls(root, { selector, max, self }) {
  const text = (s) => (s || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const own = (el) =>
    text(
      [...el.childNodes]
        .filter((n) => n.nodeType === 3)
        .map((n) => n.textContent)
        .join(' ')
    ) || text(el.textContent);
  const nameOf = (el) => {
    const aria = text(el.getAttribute('aria-label'));
    if (aria) return aria;
    const by = el.getAttribute('aria-labelledby');
    if (by) {
      const t = text(
        by
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent || '')
          .join(' ')
      );
      if (t) return t;
    }
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) {
      const label = (el.id && document.querySelector('label[for="' + CSS.escape(el.id) + '"]')) || el.closest('label');
      if (label && own(label)) return own(label);
      if (el.tagName === 'INPUT' && /^(submit|button|reset)$/.test(el.type) && el.value) return text(el.value);
      return text(el.getAttribute('placeholder') || el.getAttribute('title') || el.getAttribute('name'));
    }
    return text(el.textContent) || text(el.getAttribute('title')) || text(el.querySelector('img[alt]')?.getAttribute('alt'));
  };
  const INPUT_ROLES = { checkbox: 'checkbox', radio: 'radio', submit: 'button', button: 'button', reset: 'button', file: 'file', range: 'slider' };
  const TAG_ROLES = { a: 'link', button: 'button', select: 'combobox', textarea: 'textbox', summary: 'button' };
  const describe = (el) => {
    const tag = el.tagName.toLowerCase();
    let href = null;
    if (tag === 'a') {
      try {
        const u = new URL(el.href, location.href);
        if (u.origin === location.origin) href = u.pathname + (u.hash.startsWith('#/') ? u.hash : '');
      } catch {
        /* not a link we can follow */
      }
    }
    return {
      testid: el.getAttribute('data-testid') || null,
      role: el.getAttribute('role') || TAG_ROLES[tag] || (tag === 'input' ? INPUT_ROLES[el.type] || 'textbox' : tag),
      name: nameOf(el),
      href,
      disabled: el.disabled === true || el.getAttribute('aria-disabled') === 'true',
    };
  };
  if (self) return [describe(root.closest(selector) || root)];
  const out = [];
  for (const el of root.querySelectorAll(selector)) {
    if (out.length >= max) break;
    if (!el.getClientRects().length || el.closest('[aria-hidden=true]')) continue;
    out.push(describe(el));
  }
  return out;
}
/* c8 ignore stop */

const emptyRole = () => ({ workers: [], pages: {}, controls: {}, api: {} });
/** A fresh coverage state for one wave. */
export const emptyCoverage = (wave = 'wave', at = new Date().toISOString()) => ({ v: 1, wave, started: at, updated: at, roles: {} });

/**
 * Add coverage states together: counts are summed, sets are joined. Used for "cumulative across waves".
 * @param {...any} states
 */
export function mergeCoverage(...states) {
  const all = states.filter((s) => s && typeof s === 'object' && s.roles);
  const out = emptyCoverage('cumulative', all.map((s) => s.started).sort()[0] || new Date().toISOString());
  out.updated = all.map((s) => s.updated).sort().at(-1) || out.started;
  out.waves = [...new Set(all.flatMap((s) => s.waves || [s.wave]))];
  for (const s of all) {
    for (const [role, from] of Object.entries(s.roles)) {
      const to = (out.roles[role] ??= emptyRole());
      to.workers = [...new Set([...to.workers, ...(from.workers || [])])];
      for (const [k, n] of Object.entries(from.pages || {})) to.pages[k] = (to.pages[k] || 0) + n;
      for (const [k, a] of Object.entries(from.api || {})) {
        const t = (to.api[k] ??= { n: 0, ok: 0, client: 0, server: 0 });
        for (const f of ['n', 'ok', 'client', 'server']) t[f] += a[f] || 0;
      }
      for (const [k, c] of Object.entries(from.controls || {})) {
        const t = (to.controls[k] ??= { name: c.name, role: c.role, route: c.route, seen: 0, used: 0, failed: 0, uiPermitted: 0, last: null });
        for (const f of ['seen', 'used', 'failed', 'uiPermitted']) t[f] += c[f] || 0;
        if (c.last) t.last = c.last;
      }
    }
  }
  return out;
}

const title = (s) => s.replace(/[-_]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
function placeOf(key) {
  const [app, route] = /^[\w-]+:\//.test(key) ? [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)] : [null, key];
  const words = segments(route).filter((s) => !s.startsWith(':') && s !== '*').map(title);
  const section = app ? `${title(app)} app` : words[0] || 'Home';
  return { section, area: [app ? section : null, ...words].filter(Boolean).join(' > ') || 'Home' };
}
const rolesOf = (x) => (Array.isArray(x?.roles) && x.roles.length ? x.roles.map(String) : null);
const reaches = (entry, role) => !role || !entry.roles || entry.roles.includes(role);

/**
 * The universe in one shape. Routes are strings or `{ path, app?, section?, area?, roles?, example? }`; API routes
 * `"GET /api/loads/:id"` or `{ method, path, roles? }`; controls `{ key | (testid, role, name, route), roles? }`.
 * No `roles` means every role.
 */
export function normalizeUniverse(universe = {}) {
  const routes = new Map();
  for (const r of universe?.routes || []) {
    const p = patternOf(r);
    if (typeof p !== 'string' || !p.startsWith('/')) continue;
    const key = routeKey(r.app, p.length > 1 ? p.replace(/\/+$/, '') : p);
    const place = placeOf(key);
    const prior = routes.get(key);
    const roles = rolesOf(r);
    routes.set(key, {
      route: key,
      path: p,
      app: r.app || 'web',
      section: r.section || prior?.section || place.section,
      area: r.area || prior?.area || place.area,
      roles: prior ? (prior.roles && roles ? [...new Set([...prior.roles, ...roles])] : null) : roles,
      example: r.example || prior?.example || null,
    });
  }
  const api = new Map();
  for (const a of universe?.api || []) {
    const [method, p] = typeof (a?.key ?? a) === 'string' ? (a.key ?? a).trim().split(/\s+/) : [a?.method, a?.path];
    if (!method || typeof p !== 'string' || !p.startsWith('/')) continue;
    const key = `${String(method).toUpperCase()} ${p.length > 1 ? p.replace(/\/+$/, '') : p}`;
    const prior = api.get(key);
    const roles = rolesOf(a);
    api.set(key, { key, roles: prior ? (prior.roles && roles ? [...new Set([...prior.roles, ...roles])] : null) : roles });
  }
  const controls = new Map();
  for (const c of universe?.controls || []) {
    const key = c?.key || (c && controlKey(c));
    if (!key) continue;
    const prior = controls.get(key);
    const roles = rolesOf(c);
    controls.set(key, {
      key,
      name: c.name || prior?.name || '',
      role: c.role || prior?.role || '',
      route: c.route || prior?.route || '',
      roles: prior ? (prior.roles && roles ? [...new Set([...prior.roles, ...roles])] : null) : roles,
    });
  }
  return { routes: [...routes.values()], api: [...api.values()], controls: [...controls.values()] };
}

/**
 * What the universe has that the workers never touched, and what they touched that the universe does not list.
 * `role` narrows both sides to one role.
 */
export function diffUniverse(state, universe, { role = null } = {}) {
  const u = normalizeUniverse(universe);
  const buckets = Object.entries(state?.roles || {}).filter(([r]) => !role || r === role).map(([, b]) => b);
  const visited = new Set(buckets.flatMap((b) => Object.keys(b.pages || {})));
  const called = new Set(buckets.flatMap((b) => Object.keys(b.api || {})));
  const controls = new Map();
  for (const b of buckets)
    for (const [key, c] of Object.entries(b.controls || {})) {
      const t = controls.get(key) || { key, name: c.name, role: c.role, route: c.route, seen: 0, used: 0, failed: 0, uiPermitted: 0, last: null };
      for (const f of ['seen', 'used', 'failed', 'uiPermitted']) t[f] += c[f] || 0;
      if (c.last) t.last = c.last;
      controls.set(key, t);
    }
  const routes = u.routes.filter((r) => reaches(r, role));
  const api = u.api.filter((a) => reaches(a, role));
  const listed = new Set(routes.map((r) => r.route));
  const listedApi = new Set(api.map((a) => a.key));
  const inventory = new Map(u.controls.filter((c) => reaches(c, role)).map((c) => [c.key, { ...c, seen: 0, used: 0, failed: 0, uiPermitted: 0, last: null }]));
  for (const [key, c] of controls) inventory.set(key, { ...inventory.get(key), ...c });
  return {
    routes,
    api,
    controls: [...inventory.values()],
    visited,
    called,
    neverVisited: routes.filter((r) => !visited.has(r.route)),
    neverCalled: api.filter((a) => !called.has(a.key)),
    neverUsed: [...inventory.values()].filter((c) => !c.used),
    unlistedRoutes: [...visited].filter((r) => !listed.has(r)).sort(),
    unlistedApi: [...called].filter((k) => !listedApi.has(k)).sort(),
  };
}

const ratio = (covered, total) => ({ covered, total, pct: total ? Math.round((100 * covered) / total) : null });
function scoreOne(state, universe, role) {
  const d = diffUniverse(state, universe, { role });
  const sectionOf = new Map(d.routes.map((r) => [r.route, r]));
  const place = (route) => sectionOf.get(route) || placeOf(route || '/');
  const sections = new Map();
  const at = (name) => sections.get(name) || sections.set(name, { section: name, pages: [0, 0], controls: [0, 0] }).get(name);
  for (const r of d.routes) {
    const s = at(r.section);
    s.pages[1]++;
    if (d.visited.has(r.route)) s.pages[0]++;
  }
  for (const c of d.controls) {
    const s = at(place(c.route).section);
    s.controls[1]++;
    if (c.used) s.controls[0]++;
  }
  const okCalls = Object.entries(state?.roles || {})
    .filter(([r]) => !role || r === role)
    .flatMap(([, b]) => Object.entries(b.api || {}))
    .filter(([, a]) => a.ok > 0);
  const listedApi = new Set(d.api.map((a) => a.key));
  return {
    pages: { ...ratio(d.routes.length - d.neverVisited.length, d.routes.length), visited: d.visited.size },
    controls: ratio(d.controls.length - d.neverUsed.length, d.controls.length),
    api: {
      ...ratio(d.api.length - d.neverCalled.length, d.api.length),
      called: d.called.size,
      ok: new Set(okCalls.map(([k]) => k).filter((k) => !listedApi.size || listedApi.has(k))).size,
    },
    sections: [...sections.values()]
      .map((s) => ({
        section: s.section,
        pages: ratio(...s.pages),
        controls: ratio(...s.controls),
        untouched: s.pages[0] === 0 && s.controls[0] === 0 && s.pages[1] + s.controls[1] > 0,
      }))
      .sort((a, b) => a.section.localeCompare(b.section)),
    neverUsed: {
      routes: d.neverVisited.map((r) => ({ route: r.route, section: r.section, area: r.area, roles: r.roles })),
      controls: d.neverUsed.map((c) => ({ key: c.key, name: c.name, role: c.role, route: c.route, section: place(c.route).section })),
      api: d.neverCalled.map((a) => a.key),
    },
    failing: d.controls
      .filter((c) => c.failed)
      .map((c) => ({ key: c.key, name: c.name, role: c.role, route: c.route, section: place(c.route).section, used: c.used, failed: c.failed, uiPermitted: c.uiPermitted, last: c.last }))
      .sort((a, b) => b.failed - a.failed),
    unlisted: { routes: d.unlistedRoutes, api: d.unlistedApi },
  };
}

/**
 * Coverage at three levels (pages, controls used, API endpoints), overall and per role. A level without a known
 * denominator has `pct: null`: unknown is never shown as 0% or 100%. Controls always have one: everything the
 * crawl listed plus everything the workers saw rendered.
 */
export function scoreCoverage(state, universe = {}) {
  const u = normalizeUniverse(universe);
  const roles = new Set([...Object.keys(state?.roles || {}), ...[...u.routes, ...u.api, ...u.controls].flatMap((x) => x.roles || [])]);
  return {
    overall: scoreOne(state, u, null),
    roles: Object.fromEntries([...roles].sort().map((r) => [r, scoreOne(state, u, r)])),
  };
}

const headline = (s) => ({ pages: s.pages.pct, controls: s.controls.pct, api: s.api.pct });

/** Every wave's stored state in the folder, oldest first. */
export function readWaves(dir) {
  let names = [];
  try {
    names = fs.readdirSync(path.join(dir, 'waves')).filter((f) => f.endsWith('.json'));
  } catch {
    return [];
  }
  const waves = [];
  for (const f of names) {
    try {
      const s = JSON.parse(fs.readFileSync(path.join(dir, 'waves', f), 'utf8'));
      if (s && s.roles && WAVE_RE.test(s.wave)) waves.push(s);
    } catch {
      /* a torn or foreign file is not coverage */
    }
  }
  return waves.sort((a, b) => String(a.started).localeCompare(String(b.started)) || a.wave.localeCompare(b.wave));
}

/**
 * "This wave" and "cumulative across waves" with a trend, from the wave files in the run folder.
 * @param {{ dir: string, universe?: any, wave?: string | null }} options `wave` defaults to the newest.
 */
export function coverageReport({ dir, universe = {}, wave = null }) {
  const waves = readWaves(dir);
  const u = normalizeUniverse(universe);
  const current = waves.find((w) => w.wave === wave) || (wave ? emptyCoverage(wave) : waves.at(-1)) || emptyCoverage('wave');
  const trend = waves.map((w, i) => ({
    wave: w.wave,
    at: w.started,
    ...headline(scoreOne(w, u, null)),
    cumulative: headline(scoreOne(mergeCoverage(...waves.slice(0, i + 1)), u, null)),
  }));
  return {
    wave: { name: current.wave, started: current.started, updated: current.updated, ...scoreCoverage(current, u) },
    cumulative: { waves: waves.length, ...scoreCoverage(mergeCoverage(...waves), u) },
    trend,
  };
}

/**
 * One or two places this role can reach and nobody has used, as short sentences for a standup. Rotates with
 * `seed` so the same two are not named to everyone. Returns '' when there is nothing to say.
 *
 * @param {ReturnType<typeof scoreCoverage>} score Usually the cumulative score.
 * @param {string} role
 * @param {{ max?: number, seed?: number, scope?: string }} [options]
 */
export function coverageHint(score, role, { max = 2, seed = 0, scope = 'yet' } = {}) {
  const mine = score?.roles?.[role];
  if (!mine || max < 1) return '';
  const everyone = new Set((score.overall?.neverUsed?.routes || []).map((r) => r.route));
  const open = mine.neverUsed.routes.filter((r) => everyone.has(r.route) && !/[:*]/.test(r.route.replace(/^[\w-]+:/, '')));
  const areas = [...new Map(open.map((r) => [r.area, r])).values()];
  if (!areas.length) return '';
  const start = Math.abs(Math.trunc(seed)) % areas.length;
  return [...areas.slice(start), ...areas.slice(0, start)]
    .slice(0, Math.min(max, 2))
    .map((r) => `Nobody has used ${r.area} ${scope}.`)
    .join('\n');
}

/**
 * Record coverage for one wave in `<dir>/waves/<wave>.json`. `for({ worker, role, app })` gives the browser layer
 * a tracker: pass it to `makeOps({ coverage })` or `browserActions({ coverage })` and it fills in by itself.
 *
 * @param {object} options
 * @param {string} options.dir The run's coverage folder.
 * @param {string} [options.wave]
 * @param {any[]} [options.routes] Route patterns (the universe's routes).
 * @param {any[]} [options.apiRoutes] API route patterns (the universe's API routes).
 * @param {RegExp} [options.api] Which request paths are the app's API. Default `/api/…`.
 * @param {Record<string, string>} [options.bases] Path an app is served under, by app name: `{ driver: '/driver' }`.
 * @param {number} [options.maxScan] Controls read per page look.
 * @param {number} [options.saveMs] How long changes wait before they are written.
 * @param {() => Date} [options.now]
 */
export function createCoverage({ dir, wave = 'wave', routes = [], apiRoutes = [], api = /^\/api\//, bases = {}, maxScan = 400, saveMs = 1500, now = () => new Date() }) {
  if (!WAVE_RE.test(wave)) throw Error('invalid wave name');
  const file = path.join(dir, 'waves', `${wave}.json`);
  let state = emptyCoverage(wave, now().toISOString());
  try {
    const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (stored?.roles && stored.wave === wave) state = stored;
  } catch {
    /* first use this wave */
  }
  const byApp = new Map();
  for (const r of routes) {
    const p = patternOf(r);
    if (typeof p === 'string') byApp.set(r.app || 'web', [...(byApp.get(r.app || 'web') || []), p]);
  }
  const apiPatterns = apiRoutes.map((a) => (typeof a === 'string' ? a.trim().split(/\s+/).at(-1) : a?.path)).filter(Boolean);
  let timer = null;
  const save = () => {
    clearTimeout(timer);
    timer = null;
    state.updated = now().toISOString();
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state), { mode: 0o600 });
    fs.renameSync(tmp, file);
  };
  const dirty = () => {
    if (timer) return;
    timer = setTimeout(() => {
      try {
        save();
      } catch {
        /* the run folder went away: keep counting in memory */
      }
    }, saveMs);
    timer.unref?.();
  };

  function tracker({ worker = 'worker', role = null, app = 'web' } = {}) {
    const name = role || 'unknown';
    const bucket = () => {
      const b = (state.roles[name] ??= emptyRole());
      if (!b.workers.includes(worker) && b.workers.length < 200) b.workers.push(worker);
      return b;
    };
    const patterns = byApp.get(app || 'web') || [];
    const routeOf = (url) => routeKey(app, normalizeRoute(withoutBase(url, bases[app || 'web']), patterns));
    const attached = new WeakSet();
    const counted = new Set();
    let last = null;
    const entry = (route, c) => {
      const viaLink = c.role === 'link' && c.href && !c.testid;
      const key = controlKey({ ...c, name: viaLink ? '>' + normalizeRoute(c.href, patterns) : c.name, route });
      const controls = bucket().controls;
      if (!controls[key] && Object.keys(controls).length >= MAX_CONTROLS) return [key, null];
      const e = (controls[key] ??= { name: String(c.name || (viaLink ? c.href : '') || c.testid || '').slice(0, 80), role: c.role || '', route, seen: 0, used: 0, failed: 0, uiPermitted: 0, last: null });
      return [key, e];
    };
    const self = {
      worker,
      role: name,
      /** A page the worker is on. */
      visit(url) {
        if (!/^https?:/i.test(String(url))) return null;
        const route = routeOf(url);
        const pages = bucket().pages;
        if (route !== last || !pages[route]) pages[route] = (pages[route] || 0) + 1;
        last = route;
        dirty();
        return route;
      },
      /** Controls rendered on a page the worker looked at. */
      seen(route, controls) {
        for (const c of controls || []) {
          const [key, e] = entry(route, c);
          if (!e || counted.has(key)) continue;
          counted.add(key);
          e.seen++;
          dirty();
        }
      },
      /** A control the worker clicked, filled, selected or submitted. Returns its key. */
      used(route, control) {
        const [key, e] = entry(route, control);
        if (!e) return key;
        if (!counted.has(key)) (counted.add(key), e.seen++);
        e.used++;
        dirty();
        return key;
      },
      /**
       * A use that the app refused or failed.
       * @param {string | null} key
       * @param {{ status?: number, method?: string, route?: string, uiPermitted?: boolean }} [failure]
       */
      outcome(key, { status, method = '', route = '', uiPermitted = false } = {}) {
        const e = key && state.roles[name]?.controls[key];
        if (!e || !(Number(status) >= 400)) return;
        e.failed++;
        if (uiPermitted) e.uiPermitted++;
        e.last = `HTTP ${status} ${method} ${route}`.trim().slice(0, 160);
        dirty();
      },
      /** One API call the app made. */
      api(method, url, status) {
        let p;
        try {
          p = new URL(String(url), 'http://app.invalid').pathname;
        } catch {
          return;
        }
        if (!api.test(p)) return;
        const key = `${String(method).toUpperCase()} ${normalizeRoute(p, apiPatterns, { hash: false })}`;
        const calls = bucket().api;
        if (!calls[key] && Object.keys(calls).length >= MAX_CONTROLS) return;
        const a = (calls[key] ??= { n: 0, ok: 0, client: 0, server: 0 });
        a.n++;
        const s = Number(status);
        if (s >= 500) a.server++;
        else if (s >= 400) a.client++;
        else if (s >= 200 && s < 400) a.ok++;
        dirty();
      },
      /** Follow a Playwright page: its navigations and the API calls it makes. Safe to call again. */
      attach(page) {
        if (!page || attached.has(page)) return;
        attached.add(page);
        self.visit(page.url());
        page.on('framenavigated', (frame) => {
          if (frame === page.mainFrame()) self.visit(frame.url());
        });
        page.on('response', (r) => {
          try {
            if (['xhr', 'fetch'].includes(r.request().resourceType())) self.api(r.request().method(), r.url(), r.status());
          } catch {
            /* a closed page */
          }
        });
      },
      /** Read the rendered controls of a page. Never throws, never clicks. */
      async scan(page) {
        try {
          const route = self.visit(page.url());
          if (!route) return;
          self.seen(route, await page.locator('body').evaluate(collectControls, { selector: INTERACTIVE, max: maxScan, self: false }, { timeout: 2000 }));
        } catch {
          /* coverage never fails an action */
        }
      },
      /** Note that the worker is about to use `target` (a locator). Returns the control's key, or null. */
      async use(page, target) {
        try {
          const route = routeOf(page.url());
          const [control] = await target.first().evaluate(collectControls, { selector: INTERACTIVE, max: 1, self: true }, { timeout: 800 });
          return control ? self.used(route, control) : null;
        } catch {
          return null;
        }
      },
    };
    return self;
  }

  return {
    file,
    wave,
    for: tracker,
    /** The wave's state so far (live object: do not change it). */
    state: () => state,
    save,
    /** This wave and all waves, scored against `universe`. Writes pending changes first. */
    report(universe = { routes, api: apiRoutes }) {
      save();
      return coverageReport({ dir, universe, wave });
    },
  };
}

/**
 * Discover the denominator: sign in as each role, open every known route and list the controls it renders.
 * Nothing is clicked or typed, and by default every request that is not a read is refused, so a page cannot
 * write while it loads. A route with a parameter needs an `example` to be opened.
 *
 * @param {object} options
 * @param {{ role: string, app?: string, base?: string, open: () => Promise<any>, close?: (page: any) => Promise<void> | void }[]} options.roles
 *   `open()` returns that role's signed-in Playwright page.
 * @param {any[]} options.routes The universe's routes.
 * @param {string} [options.base] Origin to open routes on, when a role has none.
 * @param {Record<string, string>} [options.bases] Path an app is served under, by app name.
 * @param {number} [options.settleMs]
 * @param {number} [options.timeout]
 * @param {boolean} [options.readOnly] Refuse non-GET requests while crawling. Default true.
 * @param {number} [options.maxScan] Controls read per page.
 * @param {(event: { role: string, route: string, status: string }) => void} [options.onProgress]
 */
export async function crawlCoverage({ roles, routes, base, bases = {}, settleMs = 400, timeout = 20000, readOnly = true, maxScan = 600, onProgress = () => {} }) {
  const universe = normalizeUniverse({ routes });
  const found = new Map();
  const reached = {};
  const unreachable = [];
  const skipped = [];
  for (const who of roles) {
    const app = who.app || 'web';
    const mine = universe.routes.filter((r) => r.app === app && reaches(r, who.role));
    const patterns = universe.routes.filter((r) => r.app === app).map((r) => r.path);
    const origin = who.base || base;
    reached[who.role] = [];
    const page = await who.open();
    const guard = (route) => (['GET', 'HEAD', 'OPTIONS'].includes(route.request().method()) ? route.continue() : route.abort());
    if (readOnly) await page.route('**/*', guard);
    try {
      for (const r of mine) {
        const href = r.example || (/[:*]/.test(r.path) ? null : r.path);
        if (!href) {
          skipped.push({ role: who.role, route: r.route, reason: 'needs an example' });
          onProgress({ role: who.role, route: r.route, status: 'skipped' });
          continue;
        }
        try {
          await page.goto(new URL(href, origin).href, { waitUntil: 'load', timeout });
          await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
          await page.waitForTimeout(settleMs);
          const landed = routeKey(app, normalizeRoute(withoutBase(page.url(), bases[app]), patterns));
          if (landed !== r.route) {
            unreachable.push({ role: who.role, route: r.route, landed });
            onProgress({ role: who.role, route: r.route, status: 'redirected' });
            continue;
          }
          reached[who.role].push(r.route);
          const controls = await page.locator('body').evaluate(collectControls, { selector: INTERACTIVE, max: maxScan, self: false });
          for (const c of controls) {
            const viaLink = c.role === 'link' && c.href && !c.testid;
            const key = controlKey({ ...c, name: viaLink ? '>' + normalizeRoute(c.href, patterns) : c.name, route: r.route });
            const e = found.get(key) || { key, name: String(c.name || c.href || c.testid || '').slice(0, 80), role: c.role, route: r.route, roles: [] };
            if (!e.roles.includes(who.role)) e.roles.push(who.role);
            found.set(key, e);
          }
          onProgress({ role: who.role, route: r.route, status: `${controls.length} controls` });
        } catch (e) {
          unreachable.push({ role: who.role, route: r.route, landed: null, error: String(e?.message || e).split('\n')[0].slice(0, 200) });
          onProgress({ role: who.role, route: r.route, status: 'failed' });
        }
      }
    } finally {
      if (readOnly) await page.unroute('**/*', guard).catch(() => {});
      await who.close?.(page);
    }
  }
  return { controls: [...found.values()], reached, unreachable, skipped, at: new Date().toISOString() };
}

/**
 * Fold a crawl into the universe: its controls become the inventory, and a route that listed no roles is
 * narrowed to the roles that really reached it.
 */
export function applyCrawl(universe, crawl) {
  const u = normalizeUniverse(universe);
  const tried = new Map();
  for (const [role, list] of Object.entries(crawl?.reached || {})) for (const r of list) tried.set(r, [...(tried.get(r) || []), role]);
  return {
    routes: u.routes.map((r) => ({ path: r.path, app: r.app, section: r.section, area: r.area, example: r.example || undefined, roles: r.roles || tried.get(r.route) || undefined })),
    api: u.api.map((a) => ({ method: a.key.split(' ')[0], path: a.key.split(' ')[1], roles: a.roles || undefined })),
    controls: normalizeUniverse({ controls: [...u.controls, ...(crawl?.controls || [])] }).controls,
    crawled: crawl?.at || null,
  };
}

const num = (v) => (Number.isFinite(v) ? v : null);
const short = (v, n = 160) => (typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, n) : '');
const cleanRatio = (r) => ({ covered: num(r?.covered) ?? 0, total: num(r?.total) ?? 0, pct: num(r?.pct) });
function cleanScore(s, limit) {
  const list = (rows, map) => (Array.isArray(rows) ? rows.slice(0, limit).map(map) : []);
  const count = (rows) => (Array.isArray(rows) ? rows.length : 0);
  return {
    pages: cleanRatio(s?.pages),
    controls: cleanRatio(s?.controls),
    api: cleanRatio(s?.api),
    sections: list(s?.sections, (x) => ({ section: short(x.section, 60), pages: cleanRatio(x.pages), controls: cleanRatio(x.controls), untouched: x.untouched === true })),
    neverUsed: [
      ...list(s?.neverUsed?.routes, (r) => ({ kind: 'page', name: short(r.area), section: short(r.section, 60), route: short(r.route), id: 'page ' + short(r.route) })),
      ...list(s?.neverUsed?.controls, (c) => ({ kind: 'control', name: short(c.name) || short(c.key), role: short(c.role, 30), section: short(c.section, 60), route: short(c.route), id: short(c.key, 300) })),
    ],
    neverUsedTotal: count(s?.neverUsed?.routes) + count(s?.neverUsed?.controls),
    failing: list(s?.failing, (c) => ({ id: short(c.key, 300), name: short(c.name) || short(c.key), role: short(c.role, 30), section: short(c.section, 60), route: short(c.route), used: num(c.used), failed: num(c.failed), uiPermitted: num(c.uiPermitted), last: short(c.last) })),
  };
}
/** A coverage report reduced to what the board shows: numbers and short labels, long lists capped. */
export function cleanCoverage(report, { limit = 300 } = {}) {
  if (!report || typeof report !== 'object' || !report.cumulative) return null;
  const scope = (s) => ({
    overall: cleanScore(s?.overall, limit),
    roles: Object.fromEntries(
      Object.entries(s?.roles || {})
        .filter(([k]) => /^[\w .-]{1,40}$/.test(k))
        .slice(0, 40)
        .map(([k, v]) => [k, cleanScore(v, limit)])
    ),
  });
  return {
    wave: { name: short(report.wave?.name, 80), ...scope(report.wave) },
    cumulative: { waves: num(report.cumulative?.waves), ...scope(report.cumulative) },
    trend: (Array.isArray(report.trend) ? report.trend : []).slice(-30).map((t) => ({
      wave: short(t.wave, 80),
      pages: num(t.pages),
      controls: num(t.controls),
      api: num(t.api),
      cumulative: { pages: num(t.cumulative?.pages), controls: num(t.cumulative?.controls), api: num(t.cumulative?.api) },
    })),
  };
}
