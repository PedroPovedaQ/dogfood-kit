import { test } from 'node:test';
import assert from 'node:assert/strict';
import { conversation, budget, history } from '../src/provider.mjs';

const cheap = {
  provider: 'go',
  name: 'flash',
  key: 'synthetic-canary',
  allowed: (u) => u.left > 0,
  ceiling: 0.1,
};
const limits = () => budget({ calls: 5, usd: 1 });
const reply = () =>
  Response.json({
    choices: [{ message: { content: cheap.key } }],
    usage: {
      cost: 0.01,
      prompt_tokens: 20,
      completion_tokens: 2,
      prompt_tokens_details: { cached_tokens: 10 },
    },
  });

test('Go sessions are stable and distinct, allowance precedes dispatch and usage is content free', async () => {
  const calls = [],
    log = [];
  const meter = limits();
  const make = () =>
    conversation({
      cheap,
      meter,
      onUsage: (u) => log.push(u),
      request: async (url, opts) => {
        calls.push({ url, ...opts });
        return url.endsWith('/usage') ? Response.json({ left: 1 }) : reply();
      },
    });
  const first = make();
  for (const chat of [first, first, make()]) assert.equal(await chat.ask(cheap.key, []), '[redacted]');
  const session = (i) => calls[i].headers['x-opencode-session'];
  assert.ok(session(0));
  assert.equal(session(0), session(3));
  assert.notEqual(session(1), session(5));
  assert.equal(calls[0].url, 'https://opencode.ai/inference/go/v1/usage');
  assert.equal(calls[1].url, 'https://opencode.ai/inference/go/openai/v1/chat/completions');
  assert.match(calls[1].headers['user-agent'], /dogfood-kit/);
  assert.equal(calls[1].headers.authorization, 'Bearer ' + cheap.key);
  assert.ok(!calls[1].body.includes(cheap.key) && !JSON.stringify(log).includes(cheap.key));
  assert.equal(log[0].cached, 10);
  assert.equal(meter.usage.usd.toFixed(2), '0.03');
});

test('Vercel and native Anthropic advice share a budget and missing costs consume the reservation', async () => {
  const meter = budget({ calls: 3, usd: 0.2 });
  const chat = conversation({
    cheap: { ...cheap, provider: 'vercel' },
    strong: { ...cheap, provider: 'anthropic' },
    meter,
    request: async (url, { headers, body }) => {
      if (url.includes('vercel')) return reply();
      assert.equal(headers['x-api-key'], cheap.key);
      assert.equal(headers.authorization, undefined);
      assert.ok(JSON.parse(body).system);
      return Response.json({ content: [{ type: 'text', text: 'hold' }] });
    },
  });
  await chat.ask('system', []);
  assert.equal(await chat.advise({}), 'hold');
  await assert.rejects(chat.ask('', []), /budget/);
  assert.equal(meter.usage.calls, 2);
});

test('allowance, 402, transport and wave limits fail closed without leaking details', async () => {
  for (const [provider, request, reason] of [
    ['go', async () => Response.json({ left: 0 }), 'allowance'],
    ['openai', async () => new Response(cheap.key, { status: 402 }), 'allowance'],
    [
      'openai',
      async () => {
        throw Error(cheap.key);
      },
      'provider',
    ],
  ]) {
    const chat = conversation({ cheap: { ...cheap, provider }, meter: limits(), request });
    for (let i = 0; i < 2; i++) await assert.rejects(chat.ask('', []), { message: reason });
  }
  const wave = budget({ calls: 1, usd: 1 }),
    meter = limits();
  const chat = conversation({ cheap: { ...cheap, provider: 'vercel' }, meter, wave, request: reply });
  const first = chat.ask('', []);
  await assert.rejects(chat.ask('', []), /budget/);
  await first;
  assert.equal(meter.usage.calls, 1);
});

test('stable append-only messages until checkpoint, then mask navigation alone', () => {
  const observation = { navigation: 'stale menu', evidence: 'Error X-12: $1,002.30' };
  const turns = Array(8).fill({ decision: { action: 'read' }, observation });
  const prefix = (n) => JSON.stringify(history({}, turns.slice(0, n)));
  assert.ok(prefix(7).startsWith(prefix(6).slice(0, -1)));
  const old = JSON.parse(history({}, turns)[2].content);
  assert.equal(old.evidence, observation.evidence);
  assert.equal(old.navigation, '[superseded]');
});

test('default Go allowance fails closed and a zero subscription charge still counts list cost', async () => {
  for (const percent of [undefined, 81, 36]) {
    const meter = limits();
    const chat = conversation({
      cheap: { ...cheap, allowed: undefined },
      meter,
      request: async (url) =>
        url.endsWith('/usage')
          ? Response.json({ usage: { rolling: { percent } } })
          : Response.json({
              choices: [{ message: { content: 'done' } }],
              usage: { cost: 0, opencode: { list_cost: 0.025 } },
            }),
    });
    if (percent === 36) {
      await chat.ask('', []);
      assert.equal(meter.usage.usd.toFixed(3), '0.025');
    } else {
      await assert.rejects(chat.ask('', []), /allowance/);
      assert.equal(meter.usage.calls, 0);
    }
  }
});

test('tool transport keeps secrets out of JSON, error bodies and transport failures', async () => {
  const { routing } = await import('../src/index.mjs');
  const route = routing.chatProvider({ name: 'gateway', model: 'stub', key: cheap.key });
  assert.ok(!JSON.stringify(route).includes(cheap.key));
  for (const status of [0, 400]) {
    let sent;
    await assert.rejects(
      routing.complete(route, {
        messages: [{ role: 'user', content: cheap.key }],
        retries: 0,
        fetchImpl: async (_, options) => {
          sent = options;
          if (!status) throw Error(cheap.key);
          return Response.json({ error: { message: cheap.key } }, { status });
        },
      }),
      (e) => !e.message.includes(cheap.key)
    );
    assert.equal(sent.redirect, 'error');
    assert.ok(!sent.body.includes(cheap.key));
  }
});
