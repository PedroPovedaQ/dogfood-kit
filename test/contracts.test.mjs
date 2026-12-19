import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { statSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRun } from '../src/run.mjs';
import { validateFinding, scorecard, render } from '../src/evidence.mjs';
import { matched, panel, survival } from '../src/evaluation.mjs';
import { withWorld } from '../src/world.mjs';

test('private run, ordered phases and evidence-backed replay', (t) => {
  const run = createRun(tmpdir());
  t.after(() => rmSync(run.dir, { recursive: true }));
  mkdirSync(run.dir + '/.git');
  assert.throws(() => createRun(run.dir));
  run.secret('client', 'synthetic');
  const book = run.notebook(['tenant', 'A', 'role', 'clerk']);
  assert.throws(() => book.save(['../file.eml']));
  assert.throws(() => book.save([{ record: 'ticket', extra: 'hidden' }]));
  assert.throws(() => book.save(Array(7).fill('ticket')));
  assert.equal(statSync(run.dir).mode & 0o777, 0o700);
  assert.equal(statSync(run.dir + '/private/client').mode & 0o777, 0o600);
  assert.throws(() => run.secret('../escape', ''));
  assert.throws(() => run.advance('closed'));
  for (const phase of ['wave', 'triage', 'fix', 'redeploy', 'verify', 'audit', 'closed']) run.advance(phase);
  const row = {
    id: 'F1',
    identity: 'agent',
    type: 'problem',
    cause: 'fixture',
    mast: 'design',
    evidence: ['missing row'],
    symptom: 'empty',
    replay: 'reproduced',
  };
  run.finding(row);
  for (const bad of [
    { cause: 'user' },
    { mast: 'bad' },
    { evidence: [] },
    { replay: 'verified' },
    { replay: 'done' },
  ])
    assert.throws(() => validateFinding({ ...row, ...bad }));
});

test('KPI contract keeps unknowns and denominators separate and strips private columns', async () => {
  const tile = { id: 'late', label: 'Late', value: 0, unit: '%', target: 5, private: 'hidden' };
  const rows = await scorecard(() => [tile, { ...tile, id: 'other', denominator: 0 }]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].value, 0);
  assert.equal(rows[1].value, null);
  assert.match(render(rows), /UNKNOWN/);
  assert.doesNotMatch(JSON.stringify(rows), /hidden/);
  assert.match(
    render(
      await scorecard(() => {
        throw Error('hidden');
      })
    ),
    /unavailable/
  );
  for (const value of [NaN, null, 'green']) await assert.rejects(scorecard(() => [{ ...tile, value }]));
});

test('matched starts, all attempts and survival', () => {
  assert.deepEqual(
    matched([3, 4]).map((x) => x.arm + x.seed),
    ['A3', 'B3', 'B4', 'A4']
  );
  assert.deepEqual(
    panel(
      [
        [true, false],
        [true, true],
      ],
      2
    ),
    { k: 2, cases: 2, success: 0.75, passAll: 0.5 }
  );
  assert.throws(() => panel([[true]], 2));
  const result = survival(
    [
      { reached: 1, reason: 'stall' },
      { reached: 2, reason: 'done' },
    ],
    ['open', 'close']
  );
  assert.deepEqual(
    result.checkpoints.map((c) => c.survived),
    [2, 1]
  );
  assert.equal(result.reasons.stall, 1);
});

test('world hides keys, drains before audit and stops on failure', async () => {
  const order = [];
  const world = {
    start: (seed) => order.push(seed),
    stop: () => order.push('stop'),
    audit: () => order.push('audit'),
  };
  await withWorld(world, 5, (...args) => assert.deepEqual(args, []));
  await assert.rejects(
    withWorld(world, 6, async () => {
      throw Error();
    })
  );
  assert.deepEqual(order, [5, 'stop', 'audit', 6, 'stop']);
});

test('verification excludes late observations and cannot verify absent transaction evidence', async () => {
  const { matches, observed } = await import('dogfood-kit');
  assert.equal(matches({ n: null }, { n: 0 }).ok, false);
  assert.equal(matches({}, { n: { ne: 1 } }).ok, false);
  const o = observed(
    { url: '/edit' },
    {
      until: '2026-01-01T00:00:00Z',
      activity: [{ t: '2026-01-02T00:00:00Z', worker: 'lee', pages: [{ url: '/edit' }] }],
    }
  );
  assert.equal(o.ok, false);
});

test('wave verification ignores triggers from an ineligible role', async (t) => {
  const { verifyWave } = await import('dogfood-kit');
  const { dir: home } = createRun(tmpdir());
  t.after(() => rmSync(home, { recursive: true }));
  writeFileSync(home + '/roster.json', JSON.stringify({ employees: { lee: { role: 'reader' } } }));
  writeFileSync(
    home + '/activity.jsonl',
    JSON.stringify({ t: '2026-01-01T00:00:00Z', worker: 'lee', pages: [{ url: '/edit' }] })
  );
  const check = { exercised: { url: '/edit' }, outcome: { sql: 'select 1 as n', expect: { n: 1 } } };
  const wave = await verifyWave(
    {
      experiments: [
        { id: 'a', eligible_roles: ['admin'], ...check },
        { id: 'b', eligible_roles: ['reader'], ...check },
      ],
    },
    { home, until: '2026-01-02T00:00:00Z', run: async () => '{"n":1}' }
  );
  assert.deepEqual(
    wave.results.map((r) => r.state),
    ['unexercised', 'verified']
  );
});
