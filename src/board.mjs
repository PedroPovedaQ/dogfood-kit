import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { cleanTimeline } from './timeline.mjs';
import { REPORT_STATUSES } from './reports.mjs';
import { cleanCoverage } from './coverage.mjs';

/**
 * The browser side of the board (`window.DogfoodBoard`: `table`, `findings`, `timeline`, `live`, `coverage`) and its
 * stylesheet, as strings to inline into a page served by `serveBoard`.
 */
export const BOARD_KIT = Object.freeze({
  js: readFileSync(new URL('./board/kit.js', import.meta.url), 'utf8'),
  css: readFileSync(new URL('./board/kit.css', import.meta.url), 'utf8'),
});
/** `<style>` and `<script>` tags that inline the board kit. Put them before your own script. */
export const boardKitTags = () => `<style>${BOARD_KIT.css}</style>\n<script>${BOARD_KIT.js}</script>`;

const page = (title, { live, triage, coverage }) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>${title}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
body{font:15px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;margin:0;color:#1c1b19;background:#f7f7f5}
@media (prefers-color-scheme:dark){body{color:#ececee;background:#0e0e10}section{background:#16161a!important;border-color:rgba(255,255,255,.12)!important}}
header{display:flex;gap:14px;align-items:baseline;flex-wrap:wrap;padding:14px 5%;border-bottom:2px solid currentColor}
h1{font-size:1.25rem;margin:0}h2{font-size:.75rem;letter-spacing:.08em;text-transform:uppercase;margin:0 0 10px;opacity:.7}
main{padding:16px 5%;max-width:90rem;margin:0 auto}
section{background:#fff;border:1px solid #e3e2de;border-radius:4px;padding:14px;margin:0 0 16px}
#narrative{white-space:pre-wrap;overflow-wrap:anywhere;margin:0}small{opacity:.7}
</style>
${boardKitTags()}
<header><h1>${title}</h1><strong id="phase">…</strong><small id="updated" role="status">Connecting…</small></header>
<main class="dfk">
${live ? '<section aria-labelledby="h-live"><h2 id="h-live">Live</h2><div id="live"></div></section>' : ''}
<section aria-labelledby="h-workers"><h2 id="h-workers">Workers</h2><div id="workers"></div></section>
<section aria-labelledby="h-what"><h2 id="h-what">What happened</h2><div id="timeline"></div><p id="narrative"></p></section>
<section aria-labelledby="h-findings"><h2 id="h-findings">Findings</h2><div id="findings"></div></section>
${coverage ? '<section aria-labelledby="h-coverage"><h2 id="h-coverage">App coverage</h2><div id="coverage"></div></section>' : ''}
</main>
<script>
const B = window.DogfoodBoard;
const $ = (id) => document.getElementById(id);
const money = (v) => (v == null || v === '' ? '—' : '$' + Number(v).toFixed(Number(v) < 1 ? 3 : 2));
const workers = B.table($('workers'), { id: 'workers', rowKey: 'identity', empty: 'No workers yet.', columns: [
  { key: 'identity', label: 'Name' },
  { key: 'role', label: 'Role', filter: true },
  { key: 'status', label: 'Status', type: 'status', filter: true },
  { key: 'calls', label: 'Calls', type: 'number', value: (w) => w.calls ?? w.steps },
  { key: 'cost', label: 'Cost', type: 'number', format: money },
  { key: 'lastActivity', label: 'Last activity', type: 'time' },
  { key: 'findings', label: 'Findings', type: 'number' },
  { key: 'action', label: 'Doing', value: (w) => w.why || w.action },
]});
const live = ${live ? "B.live($('live'), { url: '/live' })" : 'null'};
const timeline = B.timeline($('timeline'), { id: 'timeline' });
const coverage = ${coverage ? "B.coverage($('coverage'), { id: 'coverage' })" : 'null'};
let refresh;
const findings = B.findings($('findings'), { id: 'findings', onChange: () => refresh(),
  triage: ${triage ? "{ url: (id) => '/findings/' + encodeURIComponent(id) + '/triage', headers: { 'x-dogfood-board': '1' } }" : 'null'} });
refresh = async function () {
  try {
    const data = await (await fetch('/state')).json();
    $('phase').textContent = data.phase ?? '';
    workers.update(data.workers);
    if (live) live.update(data.workers);
    $('timeline').hidden = !data.timeline;
    if (data.timeline) timeline.update(data.timeline);
    $('narrative').textContent = data.timeline ? '' : data.narrative ?? '';
    findings.update(data.findings);
    if (coverage) coverage.update(data.coverage);
    $('updated').textContent = 'Updated ' + new Date().toLocaleTimeString();
  } catch { $('updated').textContent = 'Disconnected · last view may be stale'; }
};
refresh();
setInterval(() => { if (!document.hidden) refresh(); }, 3000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
</script></html>`;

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

const scalar = (v) => (['string', 'number'].includes(typeof v) ? v : null);
const str = (v, n = 400) => (typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, n) : '');
const strings = (v, n = 12) => (Array.isArray(v) ? v.map((x) => str(x, 600)).filter(Boolean).slice(0, n) : []);
/** A same-origin path, so a row can never point a viewer's browser somewhere else. */
const localPath = (v) => (typeof v === 'string' && /^\/(?!\/)[^\s]*$/.test(v) ? v.slice(0, 300) : null);

/** Workers, reduced to the scalars the board shows. */
export function cleanWorkers(workers) {
  return (Array.isArray(workers) ? workers : []).map((w) => ({
    identity: scalar(w?.identity),
    role: scalar(w?.role),
    status: scalar(w?.status),
    action: scalar(w?.action),
    why: scalar(w?.why),
    steps: scalar(w?.steps),
    calls: scalar(w?.calls),
    cost: scalar(w?.cost),
    lastActivity: scalar(w?.lastActivity),
    findings: scalar(w?.findings),
    screenshot: localPath(w?.screenshot),
  }));
}

/** Findings and bug reports, reduced to what the findings table and its evidence dialog show. */
export function cleanFindings(rows) {
  return (Array.isArray(rows) ? rows : [])
    .filter((r) => r && str(r.id, 80))
    .map((r) => ({
      id: str(r.id, 80),
      title: str(r.title || r.symptom, 200),
      page: str(r.page, 300),
      severity: str(r.severity, 20),
      status: str(r.status || r.replay, 40),
      ref: str(r.ref, 120),
      note: str(r.note, 400),
      reporter: str(r.reporter || r.identity, 80),
      reporters: strings(r.reporters, 20),
      reports: scalar(r.reports),
      at: str(r.at, 40),
      updated: str(r.updated || r.at, 40),
      triage: r.triage === false ? false : undefined,
      shotHref: localPath(r.shotHref) || undefined,
      fields: Object.fromEntries(
        Object.entries(r.fields && typeof r.fields === 'object' ? r.fields : {})
          .filter(([k, v]) => /^[\w-]{1,40}$/.test(k) && ['string', 'number', 'boolean'].includes(typeof v))
          .slice(0, 20)
          .map(([k, v]) => [k, typeof v === 'string' ? v.slice(0, 300) : v])
      ),
      evidence: (Array.isArray(r.evidence) ? r.evidence : []).slice(0, 20).map((e) =>
        typeof e === 'string'
          ? e.slice(0, 600)
          : {
              worker: str(e?.worker, 80),
              at: str(e?.at, 40),
              page: str(e?.page, 300),
              steps: strings(e?.steps),
              expected: str(e?.expected, 400),
              actual: str(e?.actual, 600),
              error: str(e?.error, 600),
              actions: strings(e?.actions),
              errors: strings(e?.errors),
              screenshot: str(e?.screenshot, 200),
            }
      ),
    }));
}

async function readJson(req, limit = 8192) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > limit) throw Error('too large');
  }
  return JSON.parse(body || '{}');
}

/**
 * Serve the built-in live board: the phase, a stable sortable worker list, a timeline of what happened and the
 * findings table. Only whitelisted fields reach the browser.
 *
 * @param {() => any} snapshot Returns `{ phase, workers, narrative?, timeline?, findings? }`, e.g. `run.snapshot(text)`.
 *   `timeline` comes from `timeline()`; `findings` defaults to the bug reports when `reports` is given.
 * @param {number | { port?: number, title?: string, shot?: ((identity: string) => any) | null, live?: ReturnType<typeof import('./live.mjs').liveHub> | null, reports?: ReturnType<typeof import('./reports.mjs').createReports> | null, coverage?: any }} [options]
 *   A port (0 picks a free one), or options. `live` adds the live view of every worker; `reports` lets the
 *   coordinator triage bug reports from the board; `shot(identity)` returns a worker's latest screenshot (PNG or
 *   JPEG bytes, or null), shown when a page cannot be streamed. `coverage` is a `createCoverage()` recorder or a
 *   function returning a coverage report: it adds the App coverage panel.
 * @returns {Promise<import('node:http').Server>}
 */
export function board(snapshot, options = 0) {
  const { port = 0, title = 'Dogfood run', live = null, reports = null, shot = null, coverage = null } =
    typeof options === 'number' ? { port: options } : options || {};
  const html = page(String(title).replace(/[<>&"]/g, ''), { live: !!live, triage: !!reports, coverage: !!coverage });
  return serveBoard(
    async (req, res) => {
      const url = new URL(req.url, 'http://board');
      if (req.method === 'POST') {
        // The custom header cannot be sent by a plain cross-site form, on top of the Origin check above.
        const m = /^\/findings\/([^/]{1,80})\/triage$/.exec(url.pathname);
        if (!reports || !m || req.headers['x-dogfood-board'] !== '1') return res.writeHead(404).end();
        try {
          const { status, ref, note } = await readJson(req);
          if (!REPORT_STATUSES.includes(status)) throw Error('status');
          reports.triage(decodeURIComponent(m[1]), { status, ref: str(ref, 120), note: str(note, 400), by: 'board' });
          return res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
        } catch {
          return res.writeHead(400).end();
        }
      }
      if (url.pathname === '/')
        return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html);
      if (url.pathname === '/live' && live) return live.sse(req, res);
      const wanted = shot && /^\/shot\/([a-zA-Z0-9_-]{1,64})$/.exec(url.pathname);
      if (wanted) {
        const bytes = await shot(wanted[1]);
        if (!Buffer.isBuffer(bytes) || bytes.length < 4) return res.writeHead(404).end();
        const png = bytes[0] === 0x89 && bytes[1] === 0x50;
        return res.writeHead(200, { 'content-type': png ? 'image/png' : 'image/jpeg' }).end(bytes);
      }
      if (url.pathname !== '/state') return res.writeHead(404).end();
      const data = (await snapshot()) || {};
      const state = {
        phase: scalar(data.phase),
        narrative: scalar(data.narrative),
        workers: cleanWorkers(data.workers).map((w) => ({
          ...w,
          screenshot: w.screenshot || (shot && /^[a-zA-Z0-9_-]{1,64}$/.test(String(w.identity)) ? '/shot/' + w.identity : null),
        })),
        timeline: cleanTimeline(data.timeline),
        findings: cleanFindings(data.findings ?? reports?.list() ?? []),
        coverage: coverage ? cleanCoverage(typeof coverage === 'function' ? await coverage() : coverage.report()) : undefined,
      };
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(state));
    },
    { port, post: !!reports }
  );
}
