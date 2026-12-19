import { createServer } from 'node:http';
import { once } from 'node:events';

const html = `<!doctype html><meta charset="utf-8"><title>Dogfood run</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
body{font:16px/1.5 system-ui;margin:5vh auto;padding:0 5%;max-width:65rem;color:#173042;background:#f5f8fa}
h1{font-size:2.2rem}h2{font-size:1.2rem;margin-top:2rem}
table{width:100%;border-collapse:collapse;background:white}
td,th{padding:.7rem;text-align:left;border-bottom:1px solid #d5dfe4}
p{white-space:pre-wrap;overflow-wrap:anywhere}small{color:#286855}
</style>
<small id="updated">Connecting…</small><h1 id="phase">Run</h1>
<table><thead><tr><th>Worker<th>Last action<th>Steps<th>Status</tr></thead><tbody></tbody></table>
<h2>What happened</h2><p></p>
<script>
async function refresh(){
  const stamp=document.querySelector('small')
  try {
    const data=await (await fetch('/state')).json()
    document.querySelector('h1').textContent=data.phase
    document.querySelector('p').textContent=data.narrative
    const body=document.querySelector('tbody')
    body.replaceChildren()
    for(const w of data.workers){
      const row=body.insertRow()
      for(const v of [w.identity,w.action,w.steps,w.status]) row.insertCell().textContent=v??'—'
    }
    stamp.textContent='Updated '+new Date().toLocaleTimeString()
  }catch{stamp.textContent='Disconnected · last view may be stale'}
  setTimeout(refresh,3000)
}
refresh()
</script>`;

/**
 * Host a trusted renderer on loopback. Only explicitly opted-in adapters can handle POST requests.
 * @param {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => unknown} handle
 * @param {{ port?: number, localhost?: boolean, post?: boolean }} [options]
 * @returns {Promise<import('node:http').Server>}
 */
export async function serveBoard(handle, { port = 0, localhost = false, post = false } = {}) {
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'"
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const { host, origin } = req.headers;
    const localPort = server.address().port;
    if (
      (req.method !== 'GET' && !(post && req.method === 'POST')) ||
      (host !== '127.0.0.1:' + localPort && !(localhost && host === 'localhost:' + localPort)) ||
      (origin && origin !== 'http://' + host)
    )
      return res.writeHead(403).end();
    try {
      await handle(req, res);
    } catch {
      if (!res.headersSent) res.writeHead(503);
      res.end();
    }
  });
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  return server;
}

/**
 * Serve the built-in live board: phase, one row per worker, and your narrative. Scalars only.
 * @param {() => any} snapshot Returns `{ phase, workers, narrative }`, e.g. `run.snapshot(text)`.
 * @param {number} [port] 0 picks a free port.
 * @returns {Promise<import('node:http').Server>}
 */
export function board(snapshot, port = 0) {
  return serveBoard(
    async (req, res) => {
      if (req.url === '/')
        return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html);
      if (req.url !== '/state') return res.writeHead(404).end();
      const { phase, workers, narrative } = await snapshot();
      const scalar = (v) => (['string', 'number'].includes(typeof v) ? v : null);
      const state = {
        phase: scalar(phase),
        narrative: scalar(narrative),
        workers: workers.map((w) => ({
          identity: scalar(w.identity),
          action: scalar(w.action),
          steps: scalar(w.steps),
          status: scalar(w.status),
        })),
      };
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(state));
    },
    { port }
  );
}
