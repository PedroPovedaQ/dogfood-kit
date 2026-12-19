import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import {
  applyCrawl,
  board,
  cleanCoverage,
  controlKey,
  coverageHint,
  coverageReport,
  crawlCoverage,
  createCoverage,
  diffUniverse,
  makeOps,
  mergeCoverage,
  normalizeRoute,
  scoreCoverage,
} from 'dogfood-kit';

const temp = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'coverage-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

test('routes are normalized by pattern first, then by record ids', () => {
  assert.equal(normalizeRoute('/loads/123'), '/loads/:id');
  assert.equal(normalizeRoute('http://127.0.0.1:3000/loads/123/stops/9?tab=2#top'), '/loads/:id/stops/:id');
  assert.equal(normalizeRoute('/files/3f2b8c1e-9a4d-4e1f-8b7a-0c1d2e3f4a5b/'), '/files/:id');
  assert.equal(normalizeRoute('/track/9f86d081884c7d659a2feaa0c55ad015'), '/track/:id');
  assert.equal(normalizeRoute('/accounting/settlements'), '/accounting/settlements');
  assert.equal(normalizeRoute('/'), '/');
  // A hash router's route is its hash.
  assert.equal(normalizeRoute('http://127.0.0.1:5180/#/loads/44?x=1'), '/loads/:id');
  assert.equal(normalizeRoute('/api/loads/44#/nope', [], { hash: false }), '/api/loads/:id');
  // The adapter's patterns win, the most specific one first, and ids that are not numbers are covered.
  const patterns = ['/loads/:loadId', '/loads/new', { path: '/customers/:slug/contacts' }, '/docs/*'];
  assert.equal(normalizeRoute('/loads/new', patterns), '/loads/new');
  assert.equal(normalizeRoute('/loads/77', patterns), '/loads/:loadId');
  assert.equal(normalizeRoute('/customers/acme-corp/contacts', patterns), '/customers/:slug/contacts');
  assert.equal(normalizeRoute('/docs/a/b/c', patterns), '/docs/*');
  assert.equal(normalizeRoute('/customers/acme-corp', patterns), '/customers/acme-corp');
});

test('a control is its test id, else role + accessible name + route', () => {
  assert.equal(controlKey({ testid: 'save-load', role: 'button', name: 'Save', route: '/loads/:id' }), 'testid:save-load');
  assert.equal(controlKey({ testid: 'pay-101' }), controlKey({ testid: 'pay-204' }), 'rows of one list are one control');
  assert.equal(controlKey({ role: 'button', name: '  Save\n load ', route: '/loads/:id' }), 'button:save load@/loads/:id');
  assert.notEqual(controlKey({ role: 'button', name: 'Save', route: '/loads/:id' }), controlKey({ role: 'button', name: 'Save', route: '/trucks/:id' }));
  assert.notEqual(controlKey({ role: 'button', name: 'Save', route: '/a' }), controlKey({ role: 'link', name: 'Save', route: '/a' }));
  assert.equal(controlKey({ role: 'button', name: '', route: '/a' }), 'button:(unnamed)@/a');
});

const UNIVERSE = {
  routes: [
    { path: '/dispatch', roles: ['dispatch', 'manager'] },
    { path: '/loads/:id', section: 'Dispatch', roles: ['dispatch', 'manager'] },
    { path: '/accounting/settlements', roles: ['accounting', 'manager'] },
    { path: '/accounting/billing', roles: ['accounting', 'manager'] },
    { path: '/safety' },
    { path: '/loads', app: 'driver', roles: ['driver'] },
  ],
  api: ['GET /api/loads', { method: 'PATCH', path: '/api/loads/:id', roles: ['dispatch', 'manager'] }, 'POST /api/invoices'],
  controls: [{ role: 'button', name: 'Generate settlements', route: '/accounting/settlements', roles: ['accounting'] }],
};

function recordWave(dir, wave, at) {
  const cov = createCoverage({ dir, wave, routes: UNIVERSE.routes, apiRoutes: UNIVERSE.api, bases: { driver: '/driver' }, now: () => new Date(at) });
  return cov;
}

test('the universe is diffed per role: never used, used but failing, and what it does not list', (t) => {
  const dir = temp(t);
  const cov = recordWave(dir, 'wave-1', '2030-01-01T10:00:00Z');
  const dana = cov.for({ worker: 'dana', role: 'dispatch' });
  dana.visit('http://app/dispatch');
  dana.visit('http://app/loads/12');
  dana.visit('http://app/loads/13');
  dana.visit('http://app/settings/profile');
  dana.seen('/loads/:id', [
    { role: 'button', name: 'Save' },
    { role: 'button', name: 'Cancel load' },
    { role: 'link', name: 'BB-2101 Acme', href: '/loads/55' },
    { role: 'link', name: 'BB-2102 Initech', href: '/loads/56' },
  ]);
  const save = dana.used('/loads/:id', { role: 'button', name: 'Save' });
  dana.outcome(save, { status: 409, method: 'PATCH', route: '/api/loads/:id', uiPermitted: true });
  dana.api('PATCH', 'http://app/api/loads/12', 409);
  dana.api('GET', 'http://app/api/loads?page=2', 200);
  dana.api('GET', 'http://app/api/me', 200);
  dana.api('GET', 'http://app/assets/app.js', 200);
  const omar = cov.for({ worker: 'omar', role: 'driver', app: 'driver' });
  omar.visit('http://pwa/driver/#/loads');
  omar.visit('http://pwa/driver/');

  const state = cov.state();
  assert.deepEqual(Object.keys(state.roles.dispatch.pages).sort(), ['/dispatch', '/loads/:id', '/settings/profile']);
  assert.equal(Object.keys(state.roles.dispatch.controls).length, 3, 'two links to the same kind of record are one control');
  assert.deepEqual(Object.keys(state.roles.driver.pages), ['driver:/loads', 'driver:/']);

  const d = diffUniverse(state, UNIVERSE, { role: 'dispatch' });
  assert.deepEqual(d.routes.map((r) => r.route), ['/dispatch', '/loads/:id', '/safety']);
  assert.deepEqual(d.neverVisited.map((r) => r.route), ['/safety']);
  assert.deepEqual(d.unlistedRoutes, ['/settings/profile']);
  assert.deepEqual(d.neverCalled.map((a) => a.key), ['POST /api/invoices']);
  assert.deepEqual(d.unlistedApi, ['GET /api/me']);
  assert.deepEqual(d.neverUsed.map((c) => c.name).sort(), ['BB-2101 Acme', 'Cancel load']);

  const score = scoreCoverage(state, UNIVERSE);
  assert.deepEqual(score.roles.dispatch.pages, { covered: 2, total: 3, pct: 67, visited: 3 });
  assert.deepEqual(score.roles.dispatch.controls, { covered: 1, total: 3, pct: 33 });
  assert.equal(score.roles.dispatch.api.pct, 67);
  assert.equal(score.roles.dispatch.api.ok, 1, 'a refused call is covered, but it is not a success');
  assert.equal(score.roles.dispatch.failing[0].last, 'HTTP 409 PATCH /api/loads/:id');
  assert.equal(score.roles.dispatch.failing[0].uiPermitted, 1);
  // Accounting never worked: its inventory comes from the universe alone.
  assert.deepEqual(score.roles.accounting.pages, { covered: 0, total: 3, pct: 0, visited: 0 });
  assert.deepEqual(score.roles.accounting.controls, { covered: 0, total: 1, pct: 0 });
  assert.deepEqual(score.overall.pages, { covered: 3, total: 6, pct: 50, visited: 5 });
  const sections = Object.fromEntries(score.overall.sections.map((s) => [s.section, s]));
  assert.equal(sections.Accounting.untouched, true);
  assert.equal(sections.Dispatch.untouched, false);
  assert.equal(sections['Driver app'].pages.pct, 100);

  // Without a universe the page and API denominators are unknown, never 0% or 100%.
  const blind = scoreCoverage(state, {});
  assert.equal(blind.overall.pages.pct, null);
  assert.equal(blind.overall.pages.visited, 5);
  assert.equal(blind.overall.api.pct, null);
  assert.equal(blind.overall.controls.pct, 33);
});

test('waves merge into a cumulative score with a trend, stored in the run folder', (t) => {
  const dir = temp(t);
  const one = recordWave(dir, 'wave-1', '2030-01-01T10:00:00Z');
  const a = one.for({ worker: 'dana', role: 'dispatch' });
  a.visit('http://app/dispatch');
  a.used('/dispatch', { role: 'button', name: 'New load' });
  a.seen('/dispatch', [{ role: 'button', name: 'Filters' }]);
  one.save();
  const two = recordWave(dir, 'wave-2', '2030-01-02T10:00:00Z');
  const b = two.for({ worker: 'dana', role: 'dispatch' });
  b.visit('http://app/loads/4');
  b.used('/dispatch', { role: 'button', name: 'Filters' });
  b.used('/dispatch', { role: 'button', name: 'New load' });
  const c = two.for({ worker: 'ines', role: 'accounting' });
  c.visit('http://app/accounting/billing');
  two.save();

  const merged = mergeCoverage(one.state(), two.state());
  assert.deepEqual(merged.waves, ['wave-1', 'wave-2']);
  assert.equal(merged.roles.dispatch.controls['button:new load@/dispatch'].used, 2);
  assert.deepEqual(Object.keys(merged.roles.dispatch.pages).sort(), ['/dispatch', '/loads/:id']);
  assert.deepEqual(merged.roles.dispatch.workers, ['dana']);

  // A restarted recorder continues its wave's file.
  const again = recordWave(dir, 'wave-2', '2030-01-02T11:00:00Z');
  assert.equal(again.state().roles.accounting.pages['/accounting/billing'], 1);

  const report = coverageReport({ dir, universe: UNIVERSE });
  assert.equal(report.wave.name, 'wave-2');
  assert.equal(report.cumulative.waves, 2);
  assert.equal(report.wave.overall.pages.covered, 2);
  assert.equal(report.cumulative.overall.pages.covered, 3);
  assert.deepEqual(report.trend.map((x) => [x.wave, x.pages, x.cumulative.pages]), [['wave-1', 17, 17], ['wave-2', 33, 50]]);
  assert.equal(report.trend[0].cumulative.controls, 33);
  assert.equal(report.trend[1].cumulative.controls, 67);

  // The standup hint names at most two places this role can reach that nobody has used.
  const hint = coverageHint(report.cumulative, 'accounting');
  assert.equal(hint, 'Nobody has used Accounting > Settlements yet.\nNobody has used Safety yet.');
  assert.equal(coverageHint(report.cumulative, 'accounting', { max: 1, seed: 1, scope: 'this month' }), 'Nobody has used Safety this month.');
  assert.equal(coverageHint(report.cumulative, 'driver'), 'Nobody has used Safety yet.\nNobody has used Driver app > Loads yet.');
  assert.equal(coverageHint(report.cumulative, 'dispatch'), 'Nobody has used Safety yet.', 'only what nobody at all has used');
  assert.equal(coverageHint(report.cumulative, 'nobody'), '');

  const clean = cleanCoverage({ ...report, secret: 'x' });
  assert.equal(clean.secret, undefined);
  assert.equal(clean.cumulative.overall.neverUsed.some((r) => r.kind === 'page' && r.route === '/accounting/settlements'), true);
  assert.equal(cleanCoverage(null), null);

  const cli = fileURLToPath(new URL('../bin/dogfood-kit.mjs', import.meta.url));
  const universeFile = join(dir, 'universe.json');
  writeFileSync(universeFile, JSON.stringify(UNIVERSE));
  const out = execFileSync(process.execPath, [cli, 'coverage', 'report', '--dir', dir, '--universe', universeFile], { encoding: 'utf8' });
  assert.match(out, /All waves \(2\)\s+pages\s+50%\s+controls\s+67%/);
  assert.match(out, /Untouched: .*Safety/);
});

const APP = (role) => `<!doctype html><meta charset="utf-8"><title>App</title><body>
<nav><a href="/">Home</a> <a href="/invoices">Invoices</a> ${role === 'admin' ? '<a href="/admin">Admin</a>' : ''}</nav><main>`;

async function startApp(t) {
  const writes = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://app');
    const role = /role=(\w+)/.exec(req.headers.cookie || '')?.[1] || 'clerk';
    if (url.pathname.startsWith('/api/')) {
      if (req.method !== 'GET') writes.push(`${req.method} ${url.pathname}`);
      if (url.pathname === '/api/invoices/7/void') return res.writeHead(409, { 'content-type': 'application/json' }).end('{"code":"ALREADY_PAID"}');
      return res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
    }
    res.setHeader('content-type', 'text/html');
    if (url.pathname === '/admin' && role !== 'admin') return res.writeHead(302, { location: '/' }).end();
    if (url.pathname === '/invoices')
      return res.end(`${APP(role)}<h1>Invoices</h1>
        <script>fetch('/api/invoices'); fetch('/api/beacon', { method: 'POST' }).catch(() => {});</script>
        <a href="/invoices/7">INV-7</a> <a href="/invoices/8">INV-8</a>
        <label>Search <input name="q"></label><label>Password <input type="password" name="pw"></label>
        <button data-testid="export-all">Export</button><button onclick="fetch('/api/invoices', { method: 'POST' })">New invoice</button>
        <button hidden>Hidden</button>`);
    if (/^\/invoices\/\d+$/.test(url.pathname))
      return res.end(`${APP(role)}<h1>Invoice</h1><button onclick="fetch('/api/invoices/7/void', { method: 'POST' })">Void</button>
        <button aria-label="Send invoice">✉</button><select aria-label="Terms"><option>Net 30</option><option>Net 60</option></select>`);
    if (url.pathname === '/admin') return res.end(`${APP(role)}<h1>Admin</h1><button>Delete everything</button>`);
    res.end(`${APP(role)}<h1>Home</h1>`);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  return { origin: 'http://127.0.0.1:' + server.address().port, writes };
}

test('a confined worker fills coverage in by working, and the board shows it', async (t) => {
  const dir = temp(t);
  const { origin } = await startApp(t);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const routes = ['/', '/invoices', '/invoices/:id', { path: '/admin', roles: ['admin'] }];
  const cov = createCoverage({ dir, wave: 'wave-1', routes, apiRoutes: ['GET /api/invoices', 'POST /api/invoices', 'POST /api/invoices/:id/void'] });
  const findings = [];
  const ops = makeOps({
    worker: 'dana',
    identity: { email: 'dana@example.test', app: 'web', role: 'clerk' },
    pageFor: async () => page,
    api: async () => ({}),
    snap: async () => '',
    text: async () => '',
    home: dir,
    WEB: origin,
    record: (f) => findings.push(f),
    coverage: cov.for({ worker: 'dana', role: 'clerk' }),
  });
  const { h } = await ops.open({});
  await ops.page({ h, act: 'goto', args: ['/invoices'] });
  await ops.loc({ h, chain: [{ m: 'getByLabel', a: ['Password'] }], act: 'fill', args: ['hunter2-secret'] });
  await ops.loc({ h, chain: [{ m: 'getByRole', a: ['button', { name: 'New invoice' }] }], act: 'click' });
  await ops.loc({ h, chain: [{ m: 'getByRole', a: ['link', { name: 'INV-7' }] }], act: 'click' });
  await page.waitForURL('**/invoices/7');
  await ops.loc({ h, chain: [{ m: 'getByRole', a: ['button', { name: 'Void' }] }], act: 'click' });
  await ops.loc({ h, chain: [{ m: 'getByLabel', a: ['Terms'] }], act: 'isVisible' });
  await ops.snap({ h, sel: 'body' });

  const clerk = cov.state().roles.clerk;
  assert.deepEqual(Object.keys(clerk.pages).sort(), ['/invoices', '/invoices/:id']);
  const by = (name) => Object.entries(clerk.controls).find(([, c]) => c.name === name);
  assert.equal(by('Export')[0], 'testid:export-all');
  assert.equal(by('Export')[1].used, 0);
  assert.equal(by('New invoice')[1].used, 1);
  assert.equal(by('Password')[1].used, 1);
  assert.equal(by('Terms')[1].used, 0, 'reading a control is not using it');
  assert.equal(by('Send invoice')[0], 'button:send invoice@/invoices/:id');
  assert.equal(by('Hidden'), undefined, 'only rendered controls are seen');
  const link = clerk.controls['link:>/invoices/:id@/invoices'];
  assert.equal(link.used, 1);
  const voided = by('Void')[1];
  assert.deepEqual([voided.used, voided.failed, voided.uiPermitted, voided.last], [1, 1, 1, 'HTTP 409 POST /api/invoices/:id/void']);
  assert.equal(findings.length, 1, 'the refusal is still a ui_permitted finding');
  assert.deepEqual(Object.keys(clerk.api).sort(), ['GET /api/invoices', 'POST /api/beacon', 'POST /api/invoices', 'POST /api/invoices/:id/void']);
  assert.equal(clerk.api['POST /api/invoices/:id/void'].client, 1);
  assert.doesNotMatch(JSON.stringify(cov.state()), /hunter2/, 'what was typed is never recorded');

  const report = cov.report({ routes, api: ['GET /api/invoices', 'POST /api/invoices', 'POST /api/invoices/:id/void'] });
  assert.deepEqual(report.wave.roles.clerk.pages, { covered: 2, total: 3, pct: 67, visited: 2 });
  assert.equal(report.wave.overall.api.pct, 100);

  const server = await board(() => ({ phase: 'working', workers: [] }), { coverage: cov });
  t.after(() => server.close());
  const view = await browser.newPage();
  await view.goto('http://127.0.0.1:' + server.address().port);
  const panel = view.locator('#coverage');
  await panel.locator('[data-level=pages] b').filter({ hasText: '50%' }).waitFor();
  assert.match(await panel.locator('[data-level="controls used"]').innerText(), /%/);
  assert.equal(await panel.locator('.dfk-cov-row[data-section=Admin][data-untouched]').count(), 1);
  assert.match(await panel.innerText(), /HTTP 409 POST \/api\/invoices\/:id\/void/);
  await panel.getByLabel('Coverage for role').selectOption('clerk');
  await panel.locator('[data-level=pages] b').filter({ hasText: '67%' }).waitFor();
  await panel.locator('th[data-key=name] button').first().click();
  assert.equal(await panel.locator('th[aria-sort=ascending]').count(), 1);
});

test('the crawl lists every control per role, clicks nothing and lets no write through', async (t) => {
  const { origin, writes } = await startApp(t);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const routes = ['/', { path: '/invoices' }, { path: '/invoices/:id', example: '/invoices/7' }, '/admin', '/orders/:id'];
  const open = (role) => async () => {
    const context = await browser.newContext();
    await context.addCookies([{ name: 'role', value: role, url: origin }]);
    return context.newPage();
  };
  const crawl = await crawlCoverage({
    base: origin,
    routes,
    settleMs: 50,
    roles: [
      { role: 'clerk', open: open('clerk'), close: (p) => p.context().close() },
      { role: 'admin', open: open('admin'), close: (p) => p.context().close() },
    ],
  });
  assert.deepEqual(writes, [], 'the page-load POST was refused and no button was clicked');
  assert.deepEqual(crawl.reached.clerk, ['/', '/invoices', '/invoices/:id']);
  assert.deepEqual(crawl.reached.admin, ['/', '/invoices', '/invoices/:id', '/admin']);
  assert.deepEqual(crawl.unreachable.map((x) => [x.role, x.route, x.landed]), [['clerk', '/admin', '/']]);
  assert.deepEqual(crawl.skipped.map((x) => x.route), ['/orders/:id', '/orders/:id']);
  const danger = crawl.controls.find((c) => c.name === 'Delete everything');
  assert.deepEqual(danger.roles, ['admin']);
  assert.deepEqual(crawl.controls.find((c) => c.key === 'testid:export-all').roles, ['clerk', 'admin']);

  const universe = applyCrawl({ routes, api: ['GET /api/invoices'] }, crawl);
  assert.deepEqual(universe.routes.find((r) => r.path === '/admin').roles, ['admin']);
  const score = scoreCoverage({ roles: {} }, universe);
  assert.equal(score.roles.clerk.neverUsed.controls.some((c) => c.name === 'Delete everything'), false);
  assert.equal(score.roles.admin.neverUsed.controls.some((c) => c.name === 'Delete everything'), true);
  assert.equal(score.roles.clerk.pages.total, 4, '/, /invoices, /invoices/:id and the route nobody could open');
});
