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

test('a worker is told each page error once, however often the runner rebuilds its operations', async () => {
  // A daemon builds makeOps anew for every request while the page lives on: an old 404 must not come back each time.
  const page = { issues: ['http 404 GET /loads/11'], url: () => 'http://localhost:8080/loads', waitForTimeout: async () => {} };
  const ops = () => makeOps({ home: tmpdir(), WEB: 'http://localhost:8080', worker: 'lee', identity: { email: 'lee@example.test' }, pageFor: async () => page });
  const told = async (o) => (await o.page({ h: (await o.open({})).h, act: 'waitForTimeout', args: [0] })).issues;
  assert.deepEqual(await told(ops()), ['http 404 GET /loads/11']);
  assert.deepEqual(await told(ops()), [], 'a second set of operations on the same page');
  page.issues.push('console: boom');
  const again = ops();
  assert.deepEqual(await told(again), ['console: boom']);
  assert.deepEqual(await told(again), []);
  // A list the runner emptied or replaced starts over; nothing is lost and nothing repeats.
  page.issues.length = 0;
  page.issues.push('http 500 GET /api/x');
  assert.deepEqual(await told(ops()), ['http 500 GET /api/x']);
  page.issues = ['pageerror: new list'];
  assert.deepEqual(await told(ops()), ['pageerror: new list']);
});

test('the adapter can check a handoff when it is recorded and close notebook items the app shows as finished', async (t) => {
  const home = fresh(t);
  const file = notebook.notebookPath(home, 'trial', 'lee');
  const open = (record, text) => ({ record, text, due: null, owner: null, verified: '2026-01-01', wave: 0, state: 'open' });
  notebook.save(file, { ...notebook.empty({ role: 'clerk', arm: 'B', tenant: 'trial' }), open: [open('ticket 4', 'refund waits for a receipt'), open('ticket 5', 'customer to call back'), open('ticket 6', 'label to print')] });
  const asked = [];
  const make = (adapter) => createEmployeeHooks({
    persona: 'lee', home, tenant: 'trial', wave: 'w2', arm: 'B', role: 'clerk', introduction: 'You are Lee.', toolsText: 'Use shift.', company: 'Demo',
    pack: { policy: 'p', pack: 'j', shift: 's', handoff: 'h' }, standup: () => ({ available: false, reason: 'none' }), adapter,
  });
  const hooks = make({
    // The adapter's own rule: what a handoff must look like, and whether its note can be found.
    validateHandoff: async (h, who) => {
      asked.push([h.record, who.persona, who.role]);
      if (h.record === 'ticket 9') throw new Error('database down');
      return /^ticket \d+$/.test(h.record || '') ? null : 'record must be "ticket <number>".';
    },
    // The adapter's own evidence that an open item is finished: a fact, or nothing.
    verifyOpenItem: async (item) => (item.record === 'ticket 4' ? 'refunded 12.50' : item.record === 'ticket 6' ? (() => { throw new Error('unreadable'); })() : null),
  });
  const ctx = { calls: 0, turn: 0, signals: {}, ledger: { pin() {}, observedIds: new Set() } };
  // Before the first message the runner closes what the app shows as finished, and says so once.
  assert.deepEqual(await hooks.prepare(), { resolved: ['ticket 4 (refunded 12.50)'] });
  const first = hooks.firstMessage(ctx);
  assert.match(first, /Finished since your last shift \(the runner checked the app; do not reopen or verify again\): ticket 4 \(refunded 12\.50\)/);
  assert.doesNotMatch(first, /Open: ticket 4/);
  assert.match(first, /Open: ticket 5: customer to call back.* look once to see where it stands/);
  assert.match(first, /Open: ticket 6/, 'an unreadable source proves nothing');
  assert.doesNotMatch(first, /recheck before trusting/);

  // A handoff the adapter does not accept is recorded, and the worker hears why while it can still fix it.
  const refused = await hooks.onShift({ action: 'handoff', record: 'the refund', owner: 'Sam', next: 'call back' }, ctx);
  assert.match(refused, /not accepted as written: record must be "ticket <number>"\. Fix it in the app if needed and record it again/);
  assert.equal(hooks.stateForReport().handoffs[0].problem, 'record must be "ticket <number>".');
  const fixed = await hooks.onShift({ action: 'handoff', record: 'ticket 5', owner: 'Sam', next: 'call back' }, ctx);
  assert.doesNotMatch(fixed, /not accepted/);
  // A checker that fails never blocks a handoff.
  assert.doesNotMatch(await hooks.onShift({ action: 'handoff', record: 'ticket 9', owner: 'Sam', next: 'x' }, ctx), /not accepted/);
  assert.deepEqual(hooks.stateForReport().handoffs.map((h) => [h.record, !!h.problem]), [['the refund', true], ['ticket 5', false], ['ticket 9', false]]);
  // The corrected handoff for the same record replaces the refused one.
  await hooks.onShift({ action: 'handoff', record: 'the refund', owner: 'Sam', next: 'call back today' }, ctx);
  assert.equal(hooks.stateForReport().handoffs.filter((h) => h.record === 'the refund').length, 1);
  assert.deepEqual(asked[0], ['the refund', 'lee', 'clerk']);

  // At the end the runner checks again and saves; resolved items are gone at the next shift.
  const end = await hooks.finish({ report: '## Outcomes\n- ticket 5 called' });
  assert.deepEqual(end.resolved, []);
  const saved = JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual(saved.open.map((o) => [o.record, o.state, o.resolved_by || null]), [['ticket 4', 'resolved', 'runner'], ['ticket 5', 'open', null], ['ticket 6', 'open', null]]);
  assert.doesNotMatch(make({}).firstMessage(ctx), /ticket 4/);

  // Without the hooks nothing changes: the shift tool answers at once and finish is synchronous.
  const plain = make({});
  assert.equal(typeof plain.onShift({ action: 'handoff', record: 'ticket 7', owner: 'Sam', next: 'x' }, ctx), 'string');
  assert.equal(typeof plain.finish({ report: '' }).notebook, 'string');
  assert.match(plain.beforeTurn(1, { ...ctx, calls: 9999 }).push.map((m) => m.content).join('\n') + 'hand off each open record', /hand off each open record/);
});
