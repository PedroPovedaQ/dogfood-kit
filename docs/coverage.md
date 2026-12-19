# App coverage

<p align="center"><img src="../assets/coverage.png" alt="The App coverage panel" width="820"></p>

A wave can look busy and still walk the same three screens. Coverage answers a different question from the scorecard: of everything the app lets people do, how much did the workers really use? It has its own panel and is never folded into the business numbers.

## What is recorded

The browser layer records it while workers work. A worker does nothing for it and cannot see it.

| Level | Recorded | Identity |
| --- | --- | --- |
| Pages | Every route a worker visited | The route pattern: `/loads/123` is `/loads/:id` |
| Controls | Every interactive element a worker saw rendered, and every one it clicked, filled, selected or submitted | `data-testid`, else role + accessible name + route |
| API | Every request the app made while a worker used it | Method + path pattern, with 2xx / 4xx / 5xx counts |
| Outcomes | 4xx and 5xx answers to a use, and whether it became a `ui_permitted` finding | Per control |

Only names, routes and status codes are stored. What a worker typed or read is not.

```js
import { createCoverage, makeOps } from 'dogfood-kit';

const coverage = createCoverage({
  dir: join(run.dir, 'private', 'coverage'), // <dir>/waves/<wave>.json
  wave: 'wave-3',
  routes: universe.routes,
  apiRoutes: universe.api,
});
const ops = makeOps({ worker, identity, coverage: coverage.for({ worker, role: identity.role, app: identity.app }), ...rest });
// The action-menu worker takes the same tracker: browserActions({ ..., coverage: coverage.for({ worker, role }) })
```

Route patterns come from your adapter (`:name` is one segment, a trailing `*` is the rest). Without patterns, record ids are recognised by shape: digits, UUIDs, long hex strings and ULIDs become `:id`. A hash router's `#/path` is read as the path, and routes of a second app carry its name (`driver:/loads/:id`). If that app is served under a path, say so with `bases: { driver: '/driver' }`.

Rows of a list are one control: digits in a test id or a name are folded, and a link without a test id is identified by where it goes, so `INV-101` and `INV-102` are the same "link to an invoice".

## The universe: what "possible" means

A percentage needs a denominator. Your adapter returns it:

```js
// coverageUniverse()
return {
  routes: [
    '/invoices',
    { path: '/invoices/:id', example: '/invoices/42', section: 'Billing', roles: ['billing', 'manager'] },
    { path: '/loads', app: 'driver', roles: ['driver'] },
  ],
  api: ['GET /api/invoices', { method: 'POST', path: '/api/invoices/:id/void', roles: ['manager'] }],
  controls: [], // optional: the crawl fills this in
};
```

No `roles` means every role. Parse the list from your router and your API's route table if you can, so it cannot drift.

### The crawler

```sh
dogfood-kit coverage crawl --config dogfood.config.mjs --out coverage-universe.json
```

The coordinator runs it, never a worker. For each role it signs in (your `open()`), opens every route that role may reach and lists the controls the page renders. It clicks and types nothing, and while it runs every request that is not a read is refused, so a page cannot write as it loads (`readOnly: false` turns that off for apps that fetch with POST). A route with a parameter needs an `example` address. A role that is redirected away from a route does not count that route in its denominator.

```js
// dogfood.config.mjs
coverage: {
  base: 'http://127.0.0.1:3000',
  universe: () => coverageUniverse(),
  roles: [{ role: 'billing', open: () => signedInPage('clerk'), close: (page) => page.context().close() }],
},
```

In code: `applyCrawl(universe, await crawlCoverage({ roles, routes: universe.routes, base }))`.

## The score

```js
const report = coverage.report(universe); // or coverageReport({ dir, universe })
report.wave.overall.pages;      // { covered: 12, total: 40, pct: 30, visited: 14 }
report.cumulative.roles.billing.controls;
report.trend;                   // one point per wave, with the cumulative numbers after it
```

- **Pages** and **API endpoints** are counted against the universe. With no universe the percentage is `null` and the board prints "total unknown": an unknown is never shown as 0% or 100%.
- **Controls used** is counted against everything the crawl listed plus everything workers saw rendered, so it always has a denominator.
- Every number exists per role and overall, for this wave and for all waves together. Wave files stay in the run folder; the trend is read from them.

`dogfood-kit coverage report --dir <run>/private/coverage --universe coverage-universe.json` prints the headline in a terminal.

## On the board

Pass the recorder to `board(snapshot, { coverage })` (or a function that returns a report). The panel has:

- the three headline numbers, for "This wave" or "All waves", for everyone or one role;
- a trend across waves;
- a heatmap per section, with untouched sections marked;
- a sortable, filterable "never used" list of pages and controls;
- "used but failing": controls whose use was answered with a 4xx or 5xx, and how often the UI had allowed it.

In a custom board: `DogfoodBoard.coverage(element).update(cleanCoverage(report))`.

## Telling the workers, gently

Exploration should happen because an employee is curious, not because a checklist says so. The optional `coverageHint(role)` hook adds one or two lines to the standup:

```js
coverageHint: (role) => coverageHint(report.cumulative, role, { max: 2, seed: waveNumber, scope: 'this month' }),
// "Nobody has used Accounting > Settlements this month."
```

It only names places that role can reach and that nobody at all has used, at most two, and the message says it is not a task list. Leave the hook out and workers never hear about coverage.
