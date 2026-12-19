import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  allowedUrl,
  createRun,
  createEmployeeHooks,
  makeOps,
  notebook,
  routing,
  runPersona,
  startStub,
  toolCall,
  validateFinding,
  verifyWave,
  verifyHandoffs,
} from 'dogfood-kit';

function fresh(t) {
  const { dir } = createRun(tmpdir());
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  return dir;
}

test('a portable role pack, permitted standup and own report work through a stubbed shift', async (t) => {
  const home = fresh(t);
  const key = 'stub-only-canary';
  const stub = await startStub({
    script: (_, n) =>
      n === 1
        ? {
            message: {
              tool_calls: [
                ...['ticket 4', 'ticket 5'].map((record) =>
                  toolCall('shift', {
                    action: 'handoff',
                    record,
                    owner: 'Sam',
                    next: 'recheck',
                    acknowledged: true,
                  })
                ),
              ],
            },
          }
        : { status: 402 },
  });
  t.after(stub.close);
  const hooks = createEmployeeHooks({
    persona: 'lee',
    home,
    tenant: 'trial',
    wave: 'w1',
    arm: 'B',
    role: 'clerk',
    introduction: 'You are Lee.',
    adapter: { checkHandoff: async (h) => (h.record === 'ticket 4' ? 'receipt-4' : null) },
    toolsText: 'Use shift.',
    company: 'Demo',
    pack: {
      policy: 'Read only',
      pack: 'Check new tickets',
      shift: 'Open',
      handoff: 'Notify',
    },
    standup: () => ({
      available: true,
      company: { count: 4 },
      mine: {},
      private: 'hidden-canary',
    }),
    budgetCalls: 20,
  });
  const meta = await runPersona({
    persona: 'lee',
    home,
    wave: 'w1',
    hooks,
    session: 's1',
    budgetCalls: 20,
    provider: routing.chatProvider({
      name: 'gateway',
      key,
      model: 'stub',
      baseUrl: 'http://127.0.0.1:' + stub.port + '/gw',
    }),
    redact: String,
    daemon: async () => assert.fail('no browser turn'),
  });
  assert.equal(meta.stop_reason, 'credit');
  assert.equal(meta.report_source, 'runner');
  assert.deepEqual(meta.handoffs, { delivered: 1, notDelivered: 1 });
  const report = readFileSync(join(home, 'reports/lee.md'), 'utf8');
  assert.match(report, /ticket 4 -> Sam — delivered/);
  assert.match(report, /ticket 5 -> Sam — not delivered/);
  const wave = { wave: 'w1' };
  const audit = (checkHandoff) => verifyWave(wave, { home, until: '2099-01-01', checkHandoff });
  const checked = await audit(async (h, ctx) => {
    assert.equal(ctx.worker, 'lee');
    return 'receipt-4';
  });
  assert.equal(checked.handoffs.delivered, 1);
  assert.equal(checked.handoffs.notDelivered, 1);
  assert.equal((await audit(() => null)).handoffs.delivered, 0);
  assert.equal((await audit(() => 'new-id')).handoffs.delivered, 0);
  assert.equal((await verifyWave({ wave: 'w2' }, { home })).handoffs.items.length, 0);
  const prompt = JSON.stringify(stub.requests[0].body);
  assert.match(prompt, /Check new tickets/);
  assert.doesNotMatch(prompt, /hidden-canary|stub-only-canary/);
  assert.deepEqual(stub.requests[0].body.messages, stub.requests[1].body.messages.slice(0, 2));
  for (const path of [
    'workers/lee.jsonl',
    'workers/lee.json',
    'notebooks/trial/lee.json',
    'reports/lee.md',
  ]) {
    const file = join(home, path);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.ok(!readFileSync(file, 'utf8').includes(key));
  }
  assert.throws(() => notebook.notebookPath(home, '..', 'lee'));
});

test('raw mail is excluded even if misplaced in a worker upload directory', async (t) => {
  const home = fresh(t);
  const WEB = 'http://localhost:8080';
  const ops = makeOps({
    home,
    WEB,
    worker: 'lee',
    identity: { email: 'lee@example.test' },
  });
  mkdirSync(ops.uploadsDir, { recursive: true });
  for (const name of ['mail-world.jsonl', 'original.EML', 'receipt.pdf'])
    writeFileSync(join(ops.uploadsDir, name), 'stub');
  assert.deepEqual((await ops.uploads()).value, ['receipt.pdf']);
  for (const path of ['mail-world.jsonl', 'mail/%72aw', 'mail/1%2eeml', 'mail/%2572aw']) {
    assert.equal(allowedUrl(path, { WEB }), null);
    await assert.rejects(ops.api({ path }), /not available/);
  }
});

test('worker refusals fit the shared finding schema and preserve verification evidence', async (t) => {
  let listener, finding;
  const page = {
    on: (_, f) => (listener = f),
    off() {},
    url: () => 'http://localhost/edit',
    waitForTimeout: async () => {},
    getByText: () => ({
      click: async () =>
        listener({
          status: () => 403,
          request: () => ({ method: () => 'POST' }),
          url: () => 'http://localhost/api/order/123?private',
          json: async () => ({ code: 'DENIED', message: 'canary' }),
        }),
    }),
  };
  const ops = makeOps({
    worker: 'lee',
    home: fresh(t),
    identity: { email: 'lee@example.test' },
    pageFor: async () => page,
    record: (r) => (finding = validateFinding(r)),
  });
  const { h } = await ops.open({});
  await ops.loc({
    h,
    chain: [{ m: 'getByText', a: ['Submit'] }],
    act: 'click',
  });
  assert.equal(finding.worker, 'lee');
  assert.equal(finding.replay, 'pending');
  assert.equal(finding.status, 403);
  assert.doesNotMatch(JSON.stringify(finding), /canary|private/);
});

test('environment notes expire with the current shift, including legacy records', () => {
  const old = "Roster gap, can't log in";
  const product = 'Confirm the receipt in the posted tab';
  const nb = notebook.startShift({
    ...notebook.empty(),
    summary: old,
    practices: [{ text: old }, { text: product }],
    open: [{ record: 'A-1', text: 'No identity for lee', state: 'open' }],
  });
  assert.equal(notebook.promptText(nb), 'Learned: ' + product);
  for (const [kind, text] of [
    ['practice', old],
    ['summary', old],
    ['environment', 'Worker setup unavailable'],
  ]) {
    const r = notebook.propose(nb, { kind, text });
    assert.ok(r.transient);
    assert.equal(r.nb, nb);
  }
  assert.equal(notebook.propose(nb, { kind: 'environment', text: 'password here' }).ok, false);
});

test('evaluation callbacks stay unavailable and suggest safe locator reads', async () => {
  const { runConfined } = await import('dogfood-kit');
  for (const method of ['evaluate', 'evaluateAll']) {
    const { error } = await runConfined({
      code: `const p=await P(); await p.locator("div").${method}(() => 42)`,
      ops: { open: async () => ({ ok: true, value: 'own' }) },
    });
    assert.match(error, /allInnerTexts/);
  }
});

test('handoff receipts must be unique and available', async () => {
  const claims = ['a', 'b', 'c'].map((worker) => ({
    worker,
    handoff: { record: 'ticket 5', acknowledged: true },
  }));
  const result = await verifyHandoffs(claims, async (_, ctx) => {
    if (ctx.worker === 'c') throw Error('unavailable');
    return 'one';
  });
  assert.equal(result.delivered, 1);
  assert.equal(result.notDelivered, 2);
  assert.equal((await verifyHandoffs(claims)).delivered, 0);
});
