# The live board

<p align="center"><img src="../assets/board.png" alt="The live board" width="820"></p>

The board is a single page on a loopback address. Try it without a model key:

```sh
node examples/board-demo.mjs
```

## Starting one

```js
import { board, createReports, liveHub, timeline } from 'dogfood-kit';

const hub = liveHub();
const reports = createReports({ file: join(run.dir, 'private', 'bug-reports.jsonl') });
const server = await board(
  async () => ({
    phase: run.phase,
    workers, // [{ identity, role, status, calls, cost, lastActivity, findings, why }]
    timeline: timeline(await project.events(), { timeZone: 'America/Chicago' }),
  }),
  { port: 4700, live: hub, reports, title: 'My app · dogfood run' }
);
```

`board(snapshot)` with no options still works: you get the worker list and your narrative text. Each option adds a section. Only whitelisted fields of a snapshot reach the browser, so a stray private property on a worker row stays private.

## Workers: a list that holds still

Rows keep the order they first appeared in. A refresh changes the numbers in place and moves nothing. Click a column header to sort by name, role, status, calls, cost, last activity or findings; click again to reverse. The choice is kept in `localStorage`. Rows only move when the sort you picked depends on a value that changed. "Default order" goes back to arrival order.

## Live: watch the work

```js
const ops = makeOps({ worker, identity, pageFor, live: hub.for(worker), ...rest });
hub.caption(worker, 'Record the payment for INV-103'); // the current step's "why"
```

- `hub.attach(worker, page)` (done for you by `makeOps` when a worker opens its page) streams the page with CDP `Page.startScreencast`. Screencasting only runs while somebody is watching, and stops when the last viewer leaves or hides the tab.
- The browser bridge reports every click, hover, fill and key press. The board animates a pointer to the centre of the element, draws a ripple on a click and shows what is typed next to the field's name.
- Passwords and anything that looks like a secret (`type=password`, one-time codes, card and account numbers, API keys) are shown as dots, with the length hidden. A field whose kind cannot be read is treated as secret. Your `redact` function runs on every label, caption and typed text.
- The grid shares a frame budget (`totalFps`, default 12) between workers; the focus view gets `fps` (default 4) for the worker you are watching. Tune both, and `quality`, in `liveHub({ ... })`.
- When a page cannot be streamed (not Chromium, or closed), the tile shows the worker's latest screenshot and says "snapshot". Pass `shot: (identity) => bytes` to `board()` to provide it.
- Viewers watch, they never drive: the stream is `GET`-only server-sent events, and no route leads from the board to a page.

If your board runs in a different process from the one that holds the pages, serve `hub.sse` there on a loopback port and mount `relayLive(url, { headers })` on the board.

## What happened: a timeline

Your adapter turns committed business events into entries. `timeline()` groups them.

```js
timeline(
  [{ at, actor: 'Dana', role: 'billing', verb: 'invoiced', record: { label: 'INV-7', href }, number: '$1,250', kind: 'billing', detail }],
  {
    period: 'hour', // or 'day'
    timeZone: 'America/Chicago',
    counters: [{ id: 'invoiced', label: 'Invoiced', value: '$18,400' }],
    summary: aiText, // reduced to at most three bullets
  }
);
```

The board shows headline counters, the summary, filters by person, role and kind, and one collapsible group per period, newest first. Long details are collapsed. A summary is never shown as paragraphs: `summaryBullets` keeps at most three short bullets, whatever the model wrote.

## Findings: triage where you read them

The findings table lists every bug report and finding with its reporter, status and a link to the evidence, and it sorts and filters like the worker list. With a `reports` store, the evidence dialog has a verdict form: confirmed, not a bug, environment, tooling or fixed in a reference, plus a note. Saving it is the one thing the board can change, and the reporter hears about it on its next turn.

## Building your own board

`serveBoard(handler)` gives you the loopback checks and security headers; `boardKitTags()` inlines the same components the built-in board uses:

```js
const page = `<!doctype html>${boardKitTags()}<div id="w"></div><script>
  const table = DogfoodBoard.table(document.getElementById('w'), { id: 'workers', rowKey: 'identity', columns: [
    { key: 'identity', label: 'Name' }, { key: 'calls', label: 'Calls', type: 'number' } ] });
  setInterval(async () => table.update((await (await fetch('/state')).json()).workers), 3000);
</script>`;
```

`DogfoodBoard` has `table`, `findings`, `timeline` and `live`. Each takes a container element and returns `{ update(data) }`. They build the page with text nodes, never HTML strings, so content from workers and pages cannot inject markup.
