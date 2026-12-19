import { test } from 'node:test';
import assert from 'node:assert/strict';
import { board } from 'dogfood-kit';

test('board only serves curated live values to loopback', async (t) => {
  let phase = 'plan';
  const server = await board(() => ({
    phase,
    narrative: 'one sale',
    workers: [{ identity: 'lee', private: 'canary' }],
    key: 'canary',
  }));
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port;
  assert.equal((await fetch(url)).status, 200);
  const state = async () => (await fetch(url + '/state')).json();
  assert.equal((await state()).phase, 'plan');
  phase = 'wave';
  const live = await state();
  assert.equal(live.phase, 'wave');
  assert.ok(!JSON.stringify(live).includes('canary'));
  assert.equal((await fetch(url + '/state', { headers: { Origin: 'https://other.invalid' } })).status, 403);
  assert.equal((await fetch(url + '/mail-world.jsonl')).status, 404);
});
