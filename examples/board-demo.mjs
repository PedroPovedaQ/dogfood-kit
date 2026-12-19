// A live board to look at, with no model key: three scripted workers share a throwaway invoicing app while the
// board streams their pages, pointers and typing, builds the timeline and lists their bug reports.
//   node examples/board-demo.mjs        then open the printed address; Ctrl+C stops it
import { createServer } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rmSync } from 'node:fs';
import { chromium } from 'playwright';
import { board, createCoverage, createReports, createRun, liveHub, makeOps, timeline } from 'dogfood-kit';

const CUSTOMERS = ['Northwind', 'Globex', 'Initech', 'Umbrella', 'Hooli', 'Stark'];
const TEAM = [
  { identity: 'dana', role: 'billing' },
  { identity: 'lee', role: 'collections' },
  { identity: 'sam', role: 'support' },
];

export async function startDemo({ port = 0 } = {}) {
  const invoices = CUSTOMERS.map((customer, i) => ({ id: 101 + i, customer, amount: 420 + i * 185, paid: false, note: '' }));
  const events = [];
  const say = (actor, role, verb, record, number, kind, detail) => events.push({ at: new Date(), actor, role, verb, record, number, kind, detail });

  const app = createServer((req, res) => {
    const url = new URL(req.url, 'http://app');
    const invoice = invoices.find((x) => String(x.id) === url.searchParams.get('id'));
    if (req.method === 'POST' && invoice) {
      if (url.pathname === '/pay') invoice.paid = true;
      if (url.pathname === '/note') invoice.note = String(url.searchParams.get('text') || '').slice(0, 80);
      return res.end();
    }
    res.setHeader('content-type', 'text/html');
    res.end(`<!doctype html><meta charset="utf-8"><title>Acme Billing</title><style>
      body{font:16px/1.4 system-ui;margin:0;background:#f4f4f1;color:#1c1b19}header{background:#1c1b19;color:#fff;padding:14px 28px;font-weight:600}
      main{padding:22px 28px}table{border-collapse:collapse;width:100%;background:#fff}td,th{padding:10px 12px;border-bottom:1px solid #e3e2de;text-align:left}
      button{font:inherit;padding:6px 14px;border:0;border-radius:4px;background:#b45309;color:#fff;cursor:pointer}button[disabled]{background:#c9c8c4}
      input{font:inherit;padding:6px 8px;border:1px solid #c9c8c4;border-radius:4px;width:210px}.paid{color:#2f6b3a;font-weight:600}</style>
      <header>Acme Billing · Invoices</header><main><table><tr><th>Invoice<th>Customer<th>Amount<th>Note<th>Status<th></tr>
      ${invoices
        .map(
          (x) => `<tr><td>INV-${x.id}<td>${x.customer}<td>$${x.amount.toLocaleString('en-US')}
        <td><input data-testid="note-${x.id}" aria-label="Note for INV-${x.id}" value="${x.note.replace(/"/g, '&quot;')}" onchange="fetch('/note?id=${x.id}&text='+encodeURIComponent(this.value),{method:'POST'})">
        <td class="${x.paid ? 'paid' : ''}">${x.paid ? 'Paid' : 'Open'}
        <td><button data-testid="pay-${x.id}" ${x.paid ? 'disabled' : ''} onclick="fetch('/pay?id=${x.id}',{method:'POST'}).then(()=>location.reload())">Record payment</button></tr>`
        )
        .join('')}</table></main>`);
  }).listen(0, '127.0.0.1');
  await once(app, 'listening');
  const WEB = 'http://127.0.0.1:' + app.address().port;

  const run = createRun(tmpdir());
  const hub = liveHub();
  const reports = createReports({ file: join(run.dir, 'private', 'bug-reports.jsonl'), startAt: 170 });
  // What the app can do. The demo's workers only ever open the invoice list, so the rest shows as untouched.
  const universe = {
    routes: ['/', '/customers', '/customers/:id', '/reports/aging', '/settings/users'],
    api: ['POST /pay', 'POST /note', 'GET /customers'],
    controls: [
      { role: 'button', name: 'New customer', route: '/customers' },
      { role: 'button', name: 'Export aging report', route: '/reports/aging' },
      { role: 'button', name: 'Invite user', route: '/settings/users' },
    ],
  };
  const coverage = createCoverage({ dir: join(run.dir, 'private', 'coverage'), wave: 'wave-1', routes: universe.routes, apiRoutes: universe.api, api: /^\/(pay|note|customers)/ });
  const browser = await chromium.launch();
  const stats = new Map(TEAM.map((w) => [w.identity, { ...w, status: 'working', calls: 0, cost: 0, lastActivity: new Date().toISOString(), why: '' }]));

  reports.report('lee', { title: 'Note is lost after recording a payment', page: '/', actual: 'The note field is empty after the page reloads', expected: 'The note stays', severity: 'medium' }, { role: 'collections', actions: ['type a note -> ok', 'click Record payment -> page reloaded'] });
  reports.triage('F170', { status: 'fixed', ref: '#294', note: 'Notes are saved before the reload' });

  let stopped = false;
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  async function work({ identity, role }, offset) {
    const context = await browser.newContext({ viewport: { width: 960, height: 600 } });
    const page = await context.newPage();
    const ops = makeOps({ worker: identity, identity: { email: `${identity}@example.test`, role }, home: run.dir, WEB, pageFor: async () => page, live: hub.for(identity), coverage: coverage.for({ worker: identity, role }) });
    const { h } = await ops.open({});
    await ops.page({ h, act: 'goto', args: ['/'] });
    const me = stats.get(identity);
    const step = async (why, act, testId, ...args) => {
      if (stopped) return;
      me.why = why;
      me.status = 'working';
      hub.caption(identity, why);
      await ops.loc({ h, chain: [{ m: 'getByTestId', a: [testId] }], act, args }).catch(() => {});
      Object.assign(me, { calls: me.calls + 1, cost: Math.round((me.cost + 0.0004 + Math.random() * 0.0006) * 1e4) / 1e4, lastActivity: new Date().toISOString() });
      await pause(900 + Math.random() * 500);
    };
    await pause(offset);
    const person = identity[0].toUpperCase() + identity.slice(1);
    for (let i = offset % 3; !stopped; i++) {
      if (role === 'billing') {
        const invoice = invoices.find((x) => !x.paid);
        if (!invoice) break;
        await step(`Record the payment for INV-${invoice.id}`, 'hover', 'pay-' + invoice.id);
        await step(`Record the payment for INV-${invoice.id}`, 'click', 'pay-' + invoice.id);
        say(person, role, 'recorded a payment on', { label: 'INV-' + invoice.id, href: WEB + '/' }, '$' + invoice.amount.toLocaleString('en-US'), 'billing');
        await pause(1500);
      } else {
        const invoice = invoices[(i * 2 + offset) % invoices.length];
        const text = role === 'support' ? 'Customer asked for a copy' : 'Called, promised Friday';
        await step(`Leave a note on INV-${invoice.id}`, 'fill', 'note-' + invoice.id, text);
        await step(`Save the note on INV-${invoice.id}`, 'press', 'note-' + invoice.id, 'Tab');
        say(person, role, 'left a note on', { label: 'INV-' + invoice.id, href: WEB + '/' }, '', role === 'support' ? 'mail' : 'collections', text);
      }
      if (i === 2 && identity === 'sam')
        reports.report('sam', { title: 'Record payment has no confirmation', page: '/', actual: 'The payment is saved at once, with no way to undo it', severity: 'low' }, { role, actions: [me.why] });
    }
    me.status = 'done';
    me.why = 'Every invoice is paid';
    hub.caption(identity, me.why);
    while (!stopped) await pause(200);
    await context.close();
  }
  const workers = TEAM.map((w, i) => work(w, i * 700).catch(() => {}));

  const server = await board(
    () => {
      const paid = invoices.filter((x) => x.paid);
      const all = reports.list();
      return {
        phase: 'wave',
        workers: [...stats.values()].map((w) => ({ ...w, findings: all.filter((r) => r.reporters.includes(w.identity)).length })),
        timeline: timeline(events, {
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          counters: [
            { id: 'paid', label: 'Payments recorded', value: events.filter((e) => e.kind === 'billing').length },
            { id: 'money', label: 'Collected', value: '$' + paid.reduce((n, x) => n + x.amount, 0).toLocaleString('en-US') },
            { id: 'notes', label: 'Notes left', value: events.filter((e) => e.kind !== 'billing').length },
            { id: 'findings', label: 'Findings', value: all.length },
          ],
          summary: ['Dana is clearing open invoices.', 'Lee and Sam leave notes on the accounts they touch.'],
        }),
      };
    },
    { port, live: hub, reports, coverage: () => coverage.report(universe), title: 'Acme Billing · dogfood run' }
  );
  return {
    url: 'http://127.0.0.1:' + server.address().port,
    async stop() {
      stopped = true;
      await Promise.all(workers);
      server.closeAllConnections();
      server.close();
      await hub.close();
      await browser.close();
      app.close();
      rmSync(run.dir, { recursive: true, force: true });
    },
  };
}

if (import.meta.main) {
  const demo = await startDemo({ port: Number(process.env.PORT || 0) });
  console.log(`Live board: ${demo.url}  (Ctrl+C to stop)`);
  process.on('SIGINT', () => demo.stop().then(() => process.exit(0)));
}
