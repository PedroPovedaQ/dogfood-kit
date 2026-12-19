// A disposable local app and scripted decisions exercise the same boundary as a paid shift.
import { createServer } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { rmSync } from 'node:fs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createRun, scorecard, browserActions, shift, withWorld } from 'dogfood-kit';

const run = createRun(tmpdir());
const browser = await chromium.launch();
let owner = '',
  receipts = 0;
const server = createServer((req, res) => {
  if (req.method === 'POST') {
    if (req.url === '/claim') owner = 'clerk';
    if (req.url === '/post' && owner === 'clerk') receipts++;
    return res.end();
  }
  res.setHeader('content-type', 'text/html');
  res.end(`<p data-testid="user">clerk</p><p data-testid="owner">${owner}</p>
    <p data-testid="count">${receipts}</p>
    <button data-testid="claim" onclick="fetch('/claim',{method:'POST'})">Claim</button>
    <button data-testid="post" onclick="fetch('/post',{method:'POST'})">Post receipt</button>`);
}).listen(0, '127.0.0.1');
try {
  await once(server, 'listening');
  const job = {
    identity: 'clerk',
    role: 'billing',
    goals: ['Post one supported receipt'],
    kpis: ['remaining'],
  };
  const world = {
    async start() {
      receipts = 0;
    },
    async stop() {},
    async audit() {
      return receipts === 1;
    },
  };
  const tiles = await scorecard(() => [
    { id: 'remaining', label: 'Open receipts', value: 1 - receipts, unit: 'items' },
  ]);
  run.advance('wave');
  const outcome = await withWorld(world, 1, async () => {
    const actions = await browserActions({
      browser,
      identity: job.identity,
      origin: 'http://127.0.0.1:' + server.address().port,
      finding: run.finding,
      signedIn: (page) => page.getByTestId('user').innerText(),
      ownership: async (page, record, identity) => {
        await page.reload();
        return (await page.getByTestId('owner').innerText()) === identity ? 'v1' : null;
      },
      controls: {
        claim: {
          kind: 'claim',
          testId: 'claim',
          record: 'invoice',
          response: { method: 'POST', path: '/claim' },
        },
        post: {
          kind: 'act',
          testId: 'post',
          record: 'invoice',
          response: { method: 'POST', path: '/post' },
          confirm: async (page) => {
            await page.reload();
            return (await page.getByTestId('count').innerText()) === '1';
          },
        },
      },
    });
    const script = ['claim', 'post', 'done'];
    const chat = { ask: async () => JSON.stringify({ action: script.shift() }) };
    return shift({ run, job, actions, tiles, chat, arm: 'A', tenant: 'demo', maxSteps: 3 });
  });
  run.advance('triage');
  run.advance('audit');
  assert.equal(outcome.result.reason, 'done');
  assert.equal(outcome.audit, true);
  run.advance('closed');
  console.log('Verified one receipt after reload and independent audit.');
} finally {
  server.close();
  await browser.close();
  rmSync(run.dir, { recursive: true });
}
