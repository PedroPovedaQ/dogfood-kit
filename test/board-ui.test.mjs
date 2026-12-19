// The board in a real browser: stable sortable tables, the timeline, findings triage and live workers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rmSync } from 'node:fs';
import { chromium } from 'playwright';
import { board, createReports, createRun, liveHub, looksSecret, makeOps, maskTyped, relayLive, timeline } from 'dogfood-kit';

const browser = await chromium.launch();
test.after(() => browser.close());

async function open(t, snapshot, options) {
  const server = await board(snapshot, options);
  const url = 'http://127.0.0.1:' + server.address().port;
  const context = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  const page = await context.newPage();
  t.after(async () => {
    await context.close();
    server.closeAllConnections();
    server.close();
  });
  await page.goto(url);
  return { page, url, refresh: () => page.evaluate(() => refresh()) };
}
const names = (page) => page.locator('#workers tbody tr td:first-child').allInnerTexts();

test('the worker list keeps its order, sorts on request and remembers the choice', async (t) => {
  let workers = [
    { identity: 'bo', role: 'billing', status: 'working', calls: 5, cost: 0.02, findings: 1, private: 'canary' },
    { identity: 'al', role: 'support', status: 'working', calls: 9, cost: 0.01, findings: 0 },
    { identity: 'cy', role: 'billing', status: 'done', calls: 1, cost: 0.5, findings: 3 },
  ];
  const { page, refresh } = await open(t, () => ({ phase: 'wave', workers, narrative: 'one sale' }));
  await page.locator('#workers tbody tr').nth(2).waitFor();
  assert.deepEqual(await names(page), ['bo', 'al', 'cy'], 'the order they arrived in');
  assert.ok(!(await page.content()).includes('canary'));

  // New values, and the server lists them in another order: cells change in place, rows stay put.
  await page.evaluate(() => (document.querySelector('#workers tr[data-key=bo]').__mark = 'same node'));
  workers = [{ ...workers[2], calls: 2 }, { ...workers[1], calls: 40, status: 'waiting' }, { ...workers[0], calls: 6 }];
  await refresh();
  assert.deepEqual(await names(page), ['bo', 'al', 'cy']);
  assert.equal(await page.locator('#workers tr[data-key=al] td[data-col=calls]').innerText(), '40');
  assert.equal(await page.evaluate(() => document.querySelector('#workers tr[data-key=bo]').__mark), 'same node');

  const calls = page.getByRole('button', { name: 'Calls' });
  await calls.click();
  assert.deepEqual(await names(page), ['cy', 'bo', 'al']);
  assert.equal(await page.locator('#workers th[data-key=calls]').getAttribute('aria-sort'), 'ascending');
  await calls.click();
  assert.deepEqual(await names(page), ['al', 'bo', 'cy']);
  assert.equal(await page.locator('#workers th[data-key=calls]').getAttribute('aria-sort'), 'descending');

  // The chosen sort depends on calls, so a change in calls may move a row. Nothing else does.
  workers = workers.map((w) => (w.identity === 'al' ? { ...w, calls: 0, cost: 9 } : w));
  await refresh();
  assert.deepEqual(await names(page), ['bo', 'cy', 'al']);

  await page.reload();
  await page.locator('#workers tbody tr').nth(2).waitFor();
  assert.deepEqual(await names(page), ['bo', 'cy', 'al'], 'the sort survives a reload');
  for (const column of ['Name', 'Role', 'Status', 'Cost', 'Last activity', 'Findings'])
    assert.ok(await page.locator('#workers').getByRole('button', { name: column, exact: true }).isVisible(), column + ' is sortable');
  await page.locator('#workers').getByRole('button', { name: 'Cost' }).click();
  assert.deepEqual(await names(page), ['bo', 'cy', 'al']);
  await page.getByRole('button', { name: 'Default order' }).click();
  assert.deepEqual(await names(page), ['cy', 'al', 'bo'], 'back to the order rows arrived in on this page');
  await page.getByRole('combobox', { name: 'Filter by Role' }).selectOption('support');
  assert.deepEqual(await names(page), ['al']);
});

test('what happened is a filterable timeline with counters and at most three bullets', async (t) => {
  const data = timeline(
    [
      { at: '2026-03-02T15:05:00Z', actor: 'Dana', role: 'billing', verb: 'invoiced', record: { label: 'INV-7', href: '/invoices/7' }, number: '$1,250', kind: 'billing', detail: 'Net 30, sent by email.' },
      { at: '2026-03-02T15:40:00Z', actor: 'Lee', role: 'support', verb: 'replied to', record: 'thread 4', kind: 'mail' },
      { at: '2026-03-02T16:10:00Z', actor: 'Dana', role: 'billing', verb: 'recorded a payment on', record: 'INV-7', number: '$1,250', kind: 'billing' },
    ],
    { counters: [{ id: 'inv', label: 'Invoiced', value: '$1,250' }, { id: 'mail', label: 'Mail handled', value: 1 }], summary: 'One. Two. Three. Four.' }
  );
  const { page } = await open(t, () => ({ phase: 'audit', workers: [], timeline: data, narrative: 'a blob of text' }));
  const root = page.locator('#timeline');
  await root.locator('.dfk-group').nth(1).waitFor();
  assert.deepEqual(await root.locator('.dfk-counter b').allInnerTexts(), ['$1,250', '1']);
  assert.deepEqual(await root.locator('.dfk-summary li').allInnerTexts(), ['One.', 'Two.', 'Three.']);
  assert.equal(await page.locator('#narrative').innerText(), '', 'no paragraph next to a timeline');
  assert.deepEqual(await root.locator('.dfk-group').evaluateAll((groups) => groups.map((g) => g.open)), [true, false]);
  const entry = root.locator('.dfk-group').nth(1).locator('.dfk-entry').first();
  await root.locator('.dfk-group').nth(1).locator('summary').first().click();
  assert.match(await entry.innerText(), /3:05 PM\s+D\s+Dana\s*BILLING invoiced INV-7[\s\S]*\$1,250/);
  assert.equal(await entry.getByRole('link', { name: 'INV-7' }).getAttribute('href'), '/invoices/7');
  assert.equal(await entry.locator('details').evaluate((d) => d.open), false, 'long details start collapsed');

  await page.getByRole('combobox', { name: 'Everyone' }).selectOption('Lee');
  assert.deepEqual(await root.locator('.dfk-entry .dfk-who').allInnerTexts(), ['Lee'], 'a filter opens the groups it matches');
  await page.getByRole('combobox', { name: 'Everyone' }).selectOption('');
  await root.getByRole('button', { name: 'billing' }).click();
  assert.equal(await root.locator('.dfk-entry').count(), 2);
  await page.reload();
  await root.locator('.dfk-group').first().waitFor();
  assert.equal(await root.getByRole('button', { name: 'billing' }).getAttribute('aria-pressed'), 'true', 'filters are remembered');
});

test('findings show reporter, status and evidence, and the coordinator triages from the board', async (t) => {
  const run = createRun(tmpdir());
  t.after(() => rmSync(run.dir, { recursive: true }));
  const reports = createReports({ file: join(run.dir, 'private', 'bugs.jsonl'), startAt: 171 });
  reports.report('dana', { title: 'Refund is refused', actual: 'Toast: not allowed', error: 'HTTP 403', page: '/orders/42', severity: 'high' }, { actions: ['click Refund -> ERROR'], errors: ['POST /refund 403'] });
  reports.report('lee', { title: 'Total ignores discount', actual: 'Shows 100, not 90', page: '/invoices/9' });
  const { page, url } = await open(t, () => ({ phase: 'triage', workers: [] }), { reports });
  const rows = page.locator('#findings tbody tr');
  await rows.nth(1).waitFor();
  assert.match(await rows.first().innerText(), /F171\s+Refund is refused\s+dana\s+high\s+Open/);

  await page.getByRole('button', { name: 'Finding', exact: true }).click();
  assert.deepEqual(await page.locator('#findings tbody tr td:first-child').allInnerTexts(), ['F171', 'F172']);
  await page.getByRole('combobox', { name: 'Filter by Reporter' }).selectOption('lee');
  assert.deepEqual(await page.locator('#findings tbody tr td:first-child').allInnerTexts(), ['F172']);
  await page.getByRole('combobox', { name: 'Filter by Reporter' }).selectOption('');

  await page.getByRole('link', { name: 'F171' }).click();
  const dialog = page.getByRole('dialog', { name: 'Finding' });
  assert.match(await dialog.innerText(), /Exact error\s+HTTP 403[\s\S]*Last actions \(attached by the runner\)\s+click Refund -> ERROR/i);
  await dialog.getByLabel('Verdict').selectOption('fixed');
  await dialog.getByLabel('Fixed in').fill('#294');
  await dialog.getByLabel('Note').fill('Permission added');
  await dialog.getByRole('button', { name: 'Save verdict' }).click();
  await dialog.getByText('Saved. The reporter is told on their next turn.').waitFor();
  assert.deepEqual([reports.get('F171').status, reports.get('F171').ref], ['fixed', '#294']);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.locator('#findings tr[data-key=F171]').getByText('Fixed in #294').waitFor();
  assert.match(reports.statusFor('dana').text, /fixed in #294, recheck it/);

  // Only the board's own page can triage: no header, a foreign origin or a bad verdict changes nothing.
  const post = (headers, body) => fetch(url + '/findings/F172/triage', { method: 'POST', headers, body: JSON.stringify(body) });
  assert.equal((await post({}, { status: 'fixed' })).status, 404);
  assert.equal((await post({ 'x-dogfood-board': '1', origin: 'https://other.invalid' }, { status: 'fixed' })).status, 403);
  assert.equal((await post({ 'x-dogfood-board': '1' }, { status: 'wontfix' })).status, 400);
  assert.equal(reports.get('F172').status, 'open');
});

test('secret fields are recognised and typed text is masked', () => {
  assert.ok(looksSecret({ type: 'password' }));
  assert.ok(looksSecret({ autocomplete: 'one-time-code' }));
  assert.ok(looksSecret({ name: 'api_key' }));
  assert.ok(looksSecret({ label: 'Card number' }));
  assert.ok(!looksSecret({ type: 'text', name: 'note', label: 'Note to customer' }));
  assert.equal(maskTyped('hunter2', { secret: true }), '•••••••');
  assert.equal(maskTyped('a'.repeat(40), { secret: true }).length, 8, 'the length is not revealed');
  assert.equal(maskTyped('pay  sk-live-123 now', { redact: (s) => s.replace(/sk-\S+/, '[key]') }), 'pay [key] now');
});

test('workers are watched live: frames, a moving pointer, masked typing and the step’s why', async (t) => {
  const app = createServer((req, res) => {
    res.setHeader('content-type', 'text/html');
    res.end(`<body style="font:20px system-ui;padding:40px"><h1>Sign in</h1>
      <p><label>Email <input data-testid="email" name="email"></label></p>
      <p><label>Password <input data-testid="pw" type="password"></label></p>
      <button data-testid="go" style="margin-left:300px" onclick="document.body.append('Signed in ' + Date.now())">Sign in</button>`);
  }).listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => app.close());
  const WEB = 'http://127.0.0.1:' + app.address().port;
  const run = createRun(tmpdir());
  t.after(() => rmSync(run.dir, { recursive: true }));

  const hub = liveHub({ redact: (s) => s.replaceAll('canary', '[redacted]') });
  t.after(() => hub.close());
  const events = [];
  const off = hub.subscribe((e) => events.push(e), { focus: 'lee' });
  const workerContext = await browser.newContext({ viewport: { width: 800, height: 500 } });
  t.after(() => workerContext.close());
  const workerPage = await workerContext.newPage();
  const ops = makeOps({ worker: 'lee', identity: { email: 'lee@example.test' }, home: run.dir, WEB, pageFor: async () => workerPage, live: hub.for('lee') });
  const { h } = await ops.open({});
  await ops.page({ h, act: 'goto', args: ['/'] });
  hub.caption('lee', 'Sign in to check the canary queue');
  const at = (testId) => [{ m: 'getByTestId', a: [testId] }];

  const { page, url } = await open(t, () => ({ phase: 'wave', workers: [{ identity: 'lee', status: 'working' }, { identity: 'sam', status: 'working' }] }), {
    live: hub,
    shot: async (identity) => (identity === 'sam' ? workerPage.screenshot() : null),
  });
  const tile = page.getByRole('button', { name: 'Watch lee live' });
  await tile.locator('.dfk-badge[data-mode=live]').waitFor();
  assert.match(await tile.locator('img').getAttribute('src'), /^data:image\/jpeg;base64,/);
  assert.equal(await tile.locator('.dfk-why').innerText(), 'Sign in to check the [redacted] queue');

  await ops.loc({ h, chain: at('email'), act: 'fill', args: ['lee@example.test'] });
  await tile.locator('.dfk-keys[data-on]').waitFor();
  assert.match(await tile.locator('.dfk-keys').innerText(), /testid "email": lee@example\.test/);
  await ops.loc({ h, chain: at('pw'), act: 'fill', args: ['hunter2-secret'] });
  await page.waitForFunction(() => document.querySelector('.dfk-keys').textContent.includes('•'));
  const box = await workerPage.getByTestId('go').boundingBox();
  await ops.loc({ h, chain: at('go'), act: 'click' });
  await tile.locator('.dfk-ripple').waitFor({ state: 'attached' });
  assert.ok(await tile.locator('.dfk-cursor[data-on]').isVisible());

  const typed = events.filter((e) => e.type === 'key');
  assert.deepEqual(typed.map((e) => [e.secret, e.text]), [[false, 'lee@example.test'], [true, '••••••••']]);
  assert.ok(!JSON.stringify(events.filter((e) => e.type !== 'frame')).includes('hunter2'));
  assert.ok(!(await page.content()).includes('hunter2'));
  const click = events.find((e) => e.type === 'pointer' && e.kind === 'click');
  assert.deepEqual([click.x, click.y, click.w, click.h], [Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2), 800, 500]);
  assert.ok(events.some((e) => e.type === 'frame' && e.w === 800), 'frames carry the viewport size');

  // A worker whose page cannot be streamed shows its latest screenshot instead, and says so.
  const sam = page.getByRole('button', { name: 'Watch sam live' });
  await sam.locator('.dfk-badge[data-mode=shot]').waitFor();
  assert.match(await sam.locator('img').getAttribute('src'), /^\/shot\/sam\?t=/);

  // The focus view for one worker, with the caption.
  await tile.click();
  const focus = page.getByRole('dialog', { name: 'Worker, live' });
  await focus.locator('.dfk-badge[data-mode=live]').waitFor();
  assert.equal(await focus.locator('.dfk-why').innerText(), 'Sign in to check the [redacted] queue');
  await focus.getByRole('button', { name: 'Back to all workers' }).click();

  // Viewers watch, they never drive: the stream is GET only and the board has no route that reaches a page.
  assert.equal((await fetch(url + '/live', { method: 'POST' })).status, 403);
  assert.equal((await fetch(url + '/live', { headers: { origin: 'https://other.invalid' } })).status, 403);
  assert.equal((await fetch(url + '/shot/..%2Fsecret')).status, 404);

  // A hidden tab stops listening; with no viewers left the page is no longer screencast.
  off();
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { get: () => true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await assert.doesNotReject(async () => {
    for (let i = 0; i < 50 && hub.watching; i++) await new Promise((r) => setTimeout(r, 100));
    assert.equal(hub.watching, 0);
  });

  // A board in another process relays the stream, read-only, from a loopback upstream only.
  assert.throws(() => relayLive('http://example.com/live'));
  const relay = relayLive(url + '/live');
  const relayed = createServer(relay).listen(0, '127.0.0.1');
  await once(relayed, 'listening');
  t.after(() => (relayed.closeAllConnections(), relayed.close()));
  const there = 'http://127.0.0.1:' + relayed.address().port;
  assert.equal((await fetch(there, { method: 'POST' })).status, 405);
  const stream = await fetch(there + '/?focus=lee');
  const first = new TextDecoder().decode((await stream.body.getReader().read()).value);
  assert.match(first, /^data: \{"type":"hello"/);
  await stream.body.cancel().catch(() => {});
});
