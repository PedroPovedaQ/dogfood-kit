import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { rmSync } from 'node:fs';
import { createRun } from '../src/run.mjs';
import { shift } from '../src/worker.mjs';
import { Stop } from '../src/provider.mjs';

test('budget leaves scoped notes, advice cannot act, handoff clears only witnessed work', async (t) => {
  const run = createRun(tmpdir());
  t.after(() => rmSync(run.dir, { recursive: true }));
  run.advance('wave');
  run.secret('answer', 'hidden-canary');
  const job = { identity: 'lee', role: 'staff', goals: ['finish'], kpis: [], answer: 'hidden-canary' };
  const prompts = [];
  let inputs = ['claim'],
    closed = 0;
  const chat = {
    ask: (system, messages) => {
      prompts.push([system, messages]);
      if (!inputs.length) throw new Stop('budget');
      return JSON.stringify({ action: inputs.shift() });
    },
    advise: () => 'hold',
  };
  const actions = {
    identity: 'lee',
    menu: ['claim', 'handoff', 'fail', 'save'].map((name) => ({ name })),
    execute: ({ action }) =>
      action === 'fail'
        ? { error: 'denied' }
        : action === 'save'
        ? { uncertain: true }
        : { record: 'item', kind: action },
    close: () => closed++,
  };
  const options = { run, job, actions, chat, tiles: [], arm: 'A', tenant: 'local' };
  assert.equal((await shift(options)).reason, 'budget');
  const book = (arm) => run.notebook(['local', arm, 'staff', 'lee']).read();
  assert.deepEqual(book('A'), ['item']);
  assert.deepEqual(book('B'), []);
  inputs = ['fail', 'fail', 'handoff', 'done'];
  const report = await shift(options);
  assert.equal(report.advice, 1);
  assert.deepEqual(report.handoffs, ['item']);
  assert.deepEqual(book('A'), []);
  assert.ok(!JSON.stringify(prompts).includes('hidden-canary'));
  inputs = ['save', 'done'];
  assert.equal((await shift(options)).reason, 'uncertain');
  assert.equal(closed, 3);
  assert.equal((await shift({ ...options, job: { ...job, identity: 'other' } })).reason, 'environment');
});
