// dogfood.config.mjs: the trusted description of your app. Only the coordinator imports this file.
// Workers never see it: they get one job, a menu of control names and their own scorecard.
//
// Fill in the five TODOs, then follow "Run a wave" in the README:
// https://github.com/PedroPovedaQ/dogfood-kit#run-a-wave
import { browserActions } from 'dogfood-kit';
import { chromium } from 'playwright';

// A local production build with a disposable database and fake outbound integrations. Loopback only.
const ORIGIN = 'http://127.0.0.1:3000';

export const browser = await chromium.launch();

export default {
  // Who works here, what they own and which numbers judge them.
  jobs: [
    {
      identity: 'clerk',
      role: 'billing',
      goals: ['Clear supported invoices'],
      kpis: ['overdue'],
    },
  ],

  // The scorecard: already authorized rows from a read-only query. Return a reason when a value is unknown.
  async query(identity) {
    // TODO 1: read the real number for this identity from your local database.
    return [{ id: 'overdue', label: 'Overdue invoices', value: null, unit: 'invoices', target: 0, reason: 'not wired yet' }];
  },

  // The simulated outside world: it delivers work and privately knows the right answers.
  world: {
    async start(seed) {
      // TODO 2: seed inbound work (an invoice, an order, an email) for this seed. Keep the answer key in a closure.
    },
    async stop() {},
    async audit() {
      // TODO 3: compare the transactions that really happened with the answer key.
      return { checked: 0, wrong: 0 };
    },
  },

  // One or two sentences for the live board, built from committed business events.
  async narrative() {
    return 'Nothing has happened yet.';
  },

  // Optional: app coverage. `dogfood-kit coverage crawl` signs in as each role, opens every route and lists its
  // controls without clicking anything. See docs/coverage.md.
  // coverage: {
  //   base: ORIGIN,
  //   universe: async () => ({ routes: ['/', '/invoices', { path: '/invoices/:id', example: '/invoices/42' }] }),
  //   roles: [{ role: 'billing', open: async () => (await browser.newContext({ storageState: undefined })).newPage() }],
  // },

  // What one worker can see and do. Expose trusted test ids only: no login, no links, no raw files.
  async open({ identity }, run) {
    return browserActions({
      browser,
      identity,
      origin: ORIGIN,
      // TODO 4: sign in as `identity` and pass a fresh Playwright storage state.
      storageState: undefined,
      finding: run.finding,
      // Reads who is signed in from the page. A mismatch ends the session.
      signedIn: (page) => page.getByTestId('current-user').innerText(),
      // Returns a revision string only when `identity` visibly owns `record`, else null.
      ownership: async (page, record, who) => {
        await page.reload();
        const owner = await page.getByTestId(`owner-${record}`).innerText();
        return owner === who ? await page.getByTestId(`version-${record}`).innerText() : null;
      },
      // TODO 5: map your real buttons. Every write names the request it must trigger.
      controls: {
        inspect: { kind: 'read', testId: 'invoice-42' },
        claim: {
          kind: 'claim',
          record: 'inv42',
          testId: 'claim-42',
          response: { method: 'POST', path: '/api/invoices/42/claim' },
        },
        note: { kind: 'fill', record: 'inv42', testId: 'note-42' },
        post: {
          kind: 'act',
          record: 'inv42',
          testId: 'post-42',
          response: { method: 'POST', path: '/api/invoices/42/payments' },
          // Durable proof: reload and read the saved state.
          confirm: async (page) => {
            await page.reload();
            return (await page.getByTestId('status-42').innerText()) === 'Paid';
          },
        },
      },
    });
  },
};
