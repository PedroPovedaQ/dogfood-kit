#!/usr/bin/env node
// A local OpenAI-compatible chat-completions stub for testing a worker loop without spending (or without credit):
// it answers like the Vercel AI Gateway (/gw/...) or OpenCode Go (/go/openai/v1/..., /go/v1/usage, /go/v1/models),
// records every request (headers + body) and follows a script you give it.
//   node gateway-stub.mjs [port]     a demo script: two browser calls, one shift, then a report (dry runs)
// Tests import startStub({ script }) where script(req, n) returns { status?, json?, message?, usage?, finish_reason? }.
import http from 'node:http';

export function chatJson({ message, usage = {}, provider = 'gateway', model = 'stub', finish_reason = null }) {
  const u = {
    prompt_tokens: usage.in ?? 1000,
    completion_tokens: usage.out ?? 100,
    prompt_tokens_details: { cached_tokens: usage.cached ?? 0 },
  };
  if (provider === 'go')
    (u.opencode = {
      billing_source: 'go',
      list_cost: usage.cost ?? 0.0005,
      allowance: { remaining: 0.9 },
      tokens: {
        input: u.prompt_tokens,
        output: u.completion_tokens,
        reasoning: 5,
        cache_read: usage.cached ?? 0,
      },
    }),
      (u.cost = 0);
  else u.cost = usage.cost ?? 0.0004;
  return {
    id: 'stub',
    model,
    choices: [
      {
        index: 0,
        message: { role: 'assistant', content: '', ...message },
        finish_reason: finish_reason || (message.tool_calls ? 'tool_calls' : 'stop'),
      },
    ],
    usage: u,
  };
}
export const toolCall = (name, args, id = `call_${Math.random().toString(36).slice(2, 8)}`) => ({
  id,
  type: 'function',
  function: { name, arguments: JSON.stringify(args) },
});

/**
 * Start a scripted OpenAI-compatible stub on loopback.
 * @param {{ port?: number, script?: (req: any, n: number) => any, usage?: any, models?: string[] }} [options]
 * @returns {Promise<{ port: number, requests: any[], close: () => Promise<void>, [key: string]: any }>}
 */
export function startStub({
  port = 0,
  script,
  usage = {
    usage: {
      rolling: { status: 'ok', percent: 10 },
      weekly: { status: 'ok', percent: 5 },
      monthly: { status: 'ok', percent: 2 },
    },
  },
  models = ['deepseek-v4.1-flash'],
} = {}) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    const provider = req.url.startsWith('/go') ? 'go' : 'gateway';
    const entry = {
      url: req.url,
      method: req.method,
      headers: req.headers,
      body: body ? JSON.parse(body) : null,
      provider,
    };
    requests.push(entry);
    const send = (status, j) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(j));
    };
    if (req.url === '/go/v1/usage') return send(200, usage);
    if (req.url === '/go/v1/models' || req.url === '/gw/models')
      return send(200, { data: models.map((id) => ({ id })) });
    if (!/\/chat\/completions$/.test(req.url)) return send(404, { error: 'not found' });
    if (provider === 'go' && !req.headers['x-opencode-session'])
      return send(400, {
        type: 'error',
        error: { type: 'MissingSessionID', message: 'x-opencode-session header is required' },
      });
    const n = requests.filter((r) => /chat\/completions$/.test(r.url)).length;
    const out = await script(entry, n);
    if (out.status && out.status !== 200)
      return send(out.status, out.json || { error: { message: 'stub error' } });
    return send(
      200,
      out.json ||
        chatJson({ message: out.message, usage: out.usage, provider, model: entry.body?.model, finish_reason: out.finish_reason })
    );
  });
  return new Promise((resolve) =>
    server.listen(port, '127.0.0.1', () =>
      resolve({
        server,
        port: server.address().port,
        requests,
        close: () => new Promise((r) => server.close(r)),
      })
    )
  );
}

export async function cli() {
  const port = Number(process.argv[2] || 5999);
  const steps = [
    {
      message: {
        content: '',
        tool_calls: [
          toolCall('browser', {
            why: 'open the dashboard',
            code: "const page = await P(); await page.goto('/dashboard'); print(await snap(page));",
          }),
        ],
      },
    },
    {
      message: {
        content: '',
        tool_calls: [
          toolCall('browser', { why: 'check issues', code: 'const page = await P(); print(issues(page));' }),
        ],
      },
    },
    {
      message: {
        content:
          '## Outcomes\n- stub run\n## Handoffs\n- none\n## Problems\n- none\n## The app let me try\n- none\n## Numbers\n- none\n## Untouched\n- everything (stub)',
      },
    },
  ];
  const s = await startStub({ port, script: (req, n) => steps[Math.min(n - 1, steps.length - 1)] });
  console.log(
    `gateway stub on http://127.0.0.1:${s.port} (gateway: AI_GATEWAY_BASE_URL=http://127.0.0.1:${s.port}/gw, Go: DF_OPENCODE_GO_BASE_URL=http://127.0.0.1:${s.port}/go)`
  );
}

if (import.meta.main) await cli();
