import { makeOps, runConfined } from '../src/worker-browser.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { browserActions } from '../src/browser.mjs';
import { validateFinding } from '../src/evidence.mjs';

test('real browser binds identity, checks claims and captures refused clicks without response bodies', async (t) => {
  const posted = [];
  const server = createServer((req, res) => {
    if (req.method === 'POST') {
      posted.push(req.url);
      res.writeHead(req.url === '/send' ? 403 : 200).end('private-canary');
    } else {
      res.setHeader('content-type', 'text/html');
      res.end(`<p data-testid="who">clerk</p>
        <button data-testid="claim" onclick="fetch('/claim',{method:'POST'})">Claim</button>
        <button data-testid="send" onclick="fetch('/send',{method:'POST'})">Send</button>
        <input data-testid="note">`);
    }
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  let version = 'v1';
  const findings = [];
  const button = (kind, path) => ({
    kind,
    record: 'ticket',
    testId: path,
    response: { method: 'POST', path: '/' + path },
  });
  const config = {
    browser,
    identity: 'clerk',
    origin: 'http://127.0.0.1:' + server.address().port,
    signedIn: (page) => page.getByTestId('who').innerText(),
    ownership: () => version,
    controls: {
      claim: button('claim', 'claim'),
      send: button('act', 'send'),
      note: { kind: 'fill', record: 'ticket', testId: 'note' },
      admin: { ...button('act', 'send'), forbidden: true },
    },
    finding: (f) => findings.push(validateFinding(f)),
  };
  await assert.rejects(browserActions({ ...config, identity: 'other' }));
  await assert.rejects(
    browserActions({ ...config, controls: { hidden: { kind: 'read', testId: 'who', forbidden: true } } })
  );
  await assert.rejects(browserActions({ ...config, path: '//other.invalid/' }));
  const a = await browserActions(config);
  t.after(a.close);
  for (const decision of [
    { action: 'evaluate' },
    { action: '__proto__' },
    { action: 'claim', identity: 'owner' },
    { action: 'claim', file: '../mail-world.jsonl' },
    { action: 'send', url: 'file:///a.eml' },
  ])
    assert.equal((await a.execute(decision)).error, 'denied');
  const send = () => a.execute({ action: 'send' });
  assert.equal((await send()).error, 'claim required');
  await a.execute({ action: 'claim' });
  version = 'v2';
  assert.equal((await send()).error, 'claim required');
  await a.execute({ action: 'claim' });
  assert.equal((await a.execute({ action: 'note', value: 'hello' })).kind, 'fill');
  assert.equal((await a.execute({ action: 'admin' })).error, 'role policy');
  assert.deepEqual(await send(), { error: 'HTTP 403', uncertain: false });
  assert.deepEqual(posted, ['/claim', '/claim', '/send']);
  assert.equal(findings.length, 2);
  assert.equal(findings[1].type, 'ui_permitted');
  assert.ok(!JSON.stringify(findings).includes('private-canary'));
});

test('confined snap finds comments beyond both clip limits without consuming the ordinary diff', async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(`<aside>Saved [42] outside</aside><main>
    <p>${'long page '.repeat(7000)}</p>
    <p>Sam: Saved [42] here</p><p>Sam: saved [42] again</p></main>`);
  let calls = 0;
  const ops = makeOps({
    home: import.meta.dirname,
    worker: 'sam',
    identity: { email: 'sam@example.test' },
    pageFor: async () => page,
    snap: async (_, selector, max, options) => {
      calls++;
      assert.equal(options.full, true);
      return 'ordinary snapshot';
    },
  });
  const result = await runConfined({
    ops,
    code: `
    const page = await P();
    print(await snap(page,'main',500,{find:'sAVED [42]'}));
    print(await snap(page,'main',6000,'full'));`,
  });
  assert.equal(result.error, null);
  assert.match(result.output, /2 matching lines/);
  assert.match(result.output, /Line \d+: .*Saved \[42\] here/);
  assert.match(result.output, /saved \[42\] again/);
  assert.doesNotMatch(result.output, /outside|long page/);
  assert.equal(calls, 1);
  const { h } = await ops.open({});
  await assert.rejects(ops.snap({ h, o: { find: '' } }), /snap find/);
  assert.match((await ops.snap({ h, o: { find: 'no such phrase' } })).value, /0 matching/);
  assert.equal((await ops.snap({ h, max: 60, o: { find: 'Sam' } })).value.length, 60);
});
