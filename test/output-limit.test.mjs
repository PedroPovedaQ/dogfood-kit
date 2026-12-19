import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createRun, routing, runPersona, startStub, toolCall } from 'dogfood-kit';

const REPORT = '## Report\n' + 'Checked the queue and found nothing new. '.repeat(10);
const cut = { message: { content: '' }, finish_reason: 'length', usage: { completion_tokens: 8192 } };
const step = { message: { tool_calls: [toolCall('browser', { why: 'look at the queue', code: 'snap()' })] } };
const pause = { message: { content: 'Let me think.' } };

async function shift(t, script, options = {}) {
  const { dir: home } = createRun(tmpdir());
  t.after(() => rmSync(home, { force: true, recursive: true }));
  const stub = await startStub({ script: (_, n) => script[n - 1] || { status: 402 } });
  t.after(stub.close);
  const meta = await runPersona({
    persona: 'helen',
    home,
    wave: 'w1',
    session: 's1',
    budgetCalls: 20,
    hooks: {
      mode: 'persona',
      role: 'billing',
      extraTools: [],
      systemPrompt: () => 'You are Helen.',
      firstMessage: () => 'Start.',
      beforeTurn: () => ({ tools: true, push: [] }),
      localReport: () => '## Report\nstopped',
    },
    provider: routing.chatProvider({ name: 'gateway', key: 'stub-key', model: 'stub', baseUrl: 'http://127.0.0.1:' + stub.port + '/gw' }),
    daemon: async () => 'queue: empty',
    ...options,
  });
  const events = readFileSync(join(home, 'workers/helen.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  return { meta, events, bodies: stub.requests.map((r) => r.body) };
}

test('a reply cut at the output limit is asked again with twice the room, without a reminder', async (t) => {
  const { meta, events, bodies } = await shift(t, [cut, step, cut, { message: { content: REPORT } }]);
  assert.deepEqual(bodies.map((b) => b.max_tokens), [8192, 16384, 8192, 16384], 'the default is 8192; only the retry is doubled');
  assert.equal(meta.output_limit_hits, 2);
  assert.notEqual(meta.stop_reason, 'turns');
  assert.notEqual(meta.stop_reason, 'output_limit');
  assert.equal(meta.report_source, 'model');
  assert.equal(events.filter((e) => e.type === 'output_limit').length, 2);
  assert.ok(!events.some((e) => /nudge/.test(e.text || '')), 'running out of room is not the worker stopping');
  const retry = bodies[1].messages;
  assert.match(retry.at(-1).content, /ran out of room/);
  assert.ok(!retry.some((m) => m.role === 'assistant'), 'the empty reply is not kept in the conversation');
});

test('two cut replies in a row stop the shift as output_limit, not as the turn limit', async (t) => {
  const { meta, bodies } = await shift(t, [step, cut, cut], { maxTokens: 1000 });
  assert.deepEqual(bodies.map((b) => b.max_tokens), [1000, 1000, 2000]);
  assert.equal(meta.stop_reason, 'output_limit');
  assert.equal(meta.report_source, 'runner');
});

test('reminders count stops in a row: a turn with a tool call clears them', async (t) => {
  // Four pauses over one shift, never more than two in a row. Before, the third ended the shift with an empty report.
  const { meta, events, bodies } = await shift(t, [pause, pause, step, pause, pause, step, { message: { content: REPORT } }]);
  assert.equal(bodies.length, 7);
  assert.equal(events.filter((e) => /nudge/.test(e.text || '')).length, 4);
  assert.equal(meta.report_source, 'model');
});

test('an empty answer after the reminders is an empty_reply stop', async (t) => {
  const empty = { message: { content: '' } };
  const { meta } = await shift(t, [empty, empty, empty]);
  assert.equal(meta.stop_reason, 'empty_reply');
});
