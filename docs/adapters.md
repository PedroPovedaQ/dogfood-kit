# Writing an adapter

An adapter is the trusted code that connects dogfood-kit to your app. It is ordinary JavaScript in your repo: usually one `dogfood.config.mjs` plus whatever fixtures you already have for local development. `pnpm exec dogfood-kit init` gives you a starting point.

A first vertical slice (one role, one record type, one KPI) is a realistic one-day job for an app that already has local auth and database fixtures.

## Before you start

You need a place where workers can press real buttons safely:

- a **local production build** of your app, on a loopback address;
- a **disposable database** you can reset. Connect with an explicit local socket or loopback host and a validated database name. Never inherit your app's connection string;
- **synthetic accounts**, one per worker identity;
- **fake outbound integrations**: email, payments, webhooks and SMS go to local sinks.

## The JSON action menu

```js
const actions = await browserActions({
  browser, // a Playwright Browser
  identity: 'clerk',
  origin: 'http://127.0.0.1:3000',
  storageState, // a fresh signed-in state for this identity
  finding: run.finding,
  signedIn, // (page) => who the UI says is signed in
  ownership, // (page, record, identity) => revision string | null
  controls, // the menu
});
```

### Controls

Each control has a name the model can say, a `kind` and the `data-testid` of a trusted element.

| Kind | What happens | Needs |
| --- | --- | --- |
| `read` | Returns the element's text as evidence | `testId` |
| `claim` | Clicks, then asks `ownership` for a revision and remembers it | `record`, `response` |
| `fill` | Types plain text (up to 1,024 characters) into a draft input | `record`, a current claim |
| `act` | Clicks, matches the request, then calls `confirm` | `record`, `response`, `confirm`, a current claim |
| `handoff` | Like `act`, and reported as a handoff in the shift report | `record`, `response`, `confirm`, a current claim |

A claim is spent by the write it authorizes: after an `act` or a `handoff` the worker claims again before its next edit.

- `response: { method, path }` names the exact request the click must trigger. A response that never arrives, or a 5xx, makes the write **uncertain** and ends the shift.
- A matching **4xx** is recorded as a `ui_permitted` finding: the UI offered something the server refused. Check your role policy before calling it a defect.
- `confirm(page, record, identity)` must return `true` only after verifying durable completion, normally after a reload.
- `forbidden: true` marks a policy probe. If the control is enabled for this role, the kit records a finding and never clicks it.
- `navigation: 'some-testid'` on a read adds disposable navigation text that may be masked later to save tokens. Keep errors, amounts, ids and commitments in the evidence element.

### The three callbacks

- **`signedIn(page)`** reads the current identity from the UI. It runs before every action. Any mismatch ends the session.
- **`ownership(page, record, identity)`** returns a non-empty revision string only after re-checking the visible owner, the latest version and the absence of conflicts. Return `null` otherwise. Your application must still enforce writes atomically; this check is a second line, not the first.
- **`confirm(page, record, identity)`** proves a write persisted.

### What not to expose

Only trusted test ids. Never login or account switching, raw files, file or code inputs, arbitrary links, API keys or anything belonging to the grader. Use `fill` only for plain draft inputs that do not submit on their own. A worker holds at most six claims at once; after that it has to hand something off.

## The scorecard

```js
const tiles = await scorecard(() => project.query(identity));
```

Return an array of `{ id, label, value, unit, target?, denominator?, reason? }` from a read-only transaction. The kit strips any other field, so drill-downs and private columns cannot leak into a prompt.

- An unknown value is `null` and needs a `reason`. Never report a guess as zero.
- Counts omit `denominator`. For a rate, a missing or zero denominator makes the tile unknown.
- If the query throws, the worker sees a single "source unavailable" tile and the shift carries on.
- Authorization is yours: return only rows this identity may see. Keep safety vetoes separate from the scorecard.

## The world

```js
const { result, audit } = await withWorld(world, seed, work);
```

| Hook | Contract |
| --- | --- |
| `start(seed)` | Deliver the inbound workload for this seed: an email, an order, an invoice. Keep expected outcomes in a private closure or the run's `private/` folder. |
| `stop()` | Always runs, even when `start` or the work failed. Must tolerate a partial start. |
| `audit()` | Runs after a successful `stop`. Compare what really happened with the answer key and return whatever your report needs. |

`work` receives no arguments on purpose: neither the seed nor a handle to the scorer.

## Employee mode with the tool loop

When the JSON menu is too narrow, use `runPersona` with hooks from `createEmployeeHooks`. You pass the role's job pack and policy, a local clock, the shift length, the run home, tenant, arm and an authorized `standup` projection. The hooks handle the shift phases (open, work, close, report), handoffs, closeout and notebook proposals. Employee shifts default to 220 tool calls and scripted personas to 160.

Optional fields on `createEmployeeHooks({ ...options, adapter })`:

| Field | Contract |
| --- | --- |
| `readApiHints` | A static string describing the read routes and id conventions workers may use. It sits in the stable prompt prefix. |
| `coverageHint(role)` | Optional. One or two lines from `coverageHint(score, role)` naming places nobody has used. Shown once at standup, worded as an invitation and never as a task. Leave it out to keep coverage away from the workers. |
| `standupDigest(role)` | A synchronous string built from an already scoped snapshot: only queue ids and links this role may see. Return an empty string for stale data. It appears once, in the opening message. |
| `checkHandoff(handoff, { worker })` | Return a unique persisted evidence id (a string) or `null`. Bind the actor and the shift boundary in your adapter and check the exact record and intended transfer. |
| `validateHandoff(handoff, { persona, role })` | Optional, may be async. Called when the worker records a handoff with the `shift` tool, while it can still fix it. Return a short sentence when the handoff is not acceptable as written (a record you can't resolve, a note you can't find yet), else nothing. The handoff is still recorded, marked with `problem`; the worker reads the sentence and can record it again, which replaces the refused one. A checker that throws never blocks a handoff. |
| `verifyOpenItem(item, { persona, role, active })` | Optional, may be async. Your own evidence that an open notebook item is finished in the app (`item.record`, `item.text`): return a fact (a string) or `true`, else nothing. The runner asks before the first message and at the end of the shift; verified items are marked resolved by the runner, listed once as finished, and leave the notebook at the next shift. With each time update the runner also asks about the worker's active and waiting items (`item.record` is then the worker's own words for the item, and the context has `active: true`): one the app shows as finished leaves the status line and the worker is told to pick other work. Never resolve on the worker's word. |
| `liveStatus(role, { persona })` | Optional, may be async. A few short lines read from your app right now (new work that arrived, what is free for it). Shown at the start of the shift, with each time update and in the answer to `choose`. Return `''` for nothing; a throw keeps the last text. Keep it short: it is repeated. The first read (the opening message) is kept up to `liveOpenChars` characters (3000), later ones up to `liveChars` (1200); both are options of `createEmployeeHooks`, and a longer text is cut at the end of a line. |
| `waitBeforeIdleEnd({ persona, role, waits })` | Optional, may be async. Called when a second idle check would end the shift for lack of work. Wait here for something the worker is owed (a reply to their own open question): poll your app for a few minutes, then return one short line saying what arrived and where to read it, or nothing. A line keeps the shift going; nothing, or a throw, ends it as before. At most three waits a shift, never in the closing minutes. |
| `imageChanges(role, { image })` | Optional. A few lines naming what this version of the app fixed or added ("Requests can now be declined with a reason"). Shown once in the opening message, after the notebook, so nobody repeats the last version's workaround. |

On the trusted side:

- Keep the authenticated page in your coordinator process. Bind `makeOps` to the worker's roster entry, the app origins (`WEB`, and optionally a second app as `ALT`), a restricted GET helper and per-identity folders.
- Pass only the worker's script and its bound operations to `runConfined`. Never evaluate a worker's script in the coordinator.
- Give `routing.chatProvider` an explicit route and key, pass a stable session id and a redactor, and set tool-call and spend limits. `routing.allowanceOk` checks an OpenCode Go allowance before a wave.
- The spend ledger is shared across CLI processes but only observes past charges. Workers that start at the same moment can overshoot together. For strict limits use a provider-side cap.

`test/employee.test.mjs` is a complete, runnable example with a local gateway stub.

## Bug reports

```js
const reports = createReports({
  file: join(run.dir, 'private', 'bug-reports.jsonl'),
  startAt: 171, // continue an existing findings list
  onFinding: run.finding, // every new report also becomes a finding candidate
  fields: (input, { worker }) => ({ module: input.module, tenant: 'local1' }), // project-specific fields
});
await runPersona({ ...options, reports }); // tool loop: adds the report_bug tool
await shift({ ...options, reports }); // JSON menu: adds {"action":"report_bug", ...}
```

A worker sends a title, the page, steps, expected, actual, the exact error text, a severity guess and a screenshot name. The runner attaches the rest: the worker's last actions, the errors it saw and its latest screenshot. `hooks.bugEvidence(worker)` can add `{ errors, screenshot, role }` from your own records, and `reportBugTool({ module: { type: 'string' } })` extends the tool's schema for your `fields` hook (pass it as `hooks.reportTool`).

A report that resembles one still open is merged into it, and the worker is told: "Looks like F171, added your evidence." Triage with `reports.triage(id, { status, ref, note })`, or on the board. Statuses are `open`, `confirmed`, `not_a_bug`, `env`, `tooling` and `fixed`. The reporter reads the outcome at the start of its next shift, or on its next turn if it is working.

## Verifying a wave

```js
const report = await verifyWave(manifest, { home, run, checkHandoff });
```

Run it privately, with a `run(sql, vars)` function that executes read-only against your local database and returns JSON text. Each experiment in the manifest has three separate checks: a **precondition**, whether an **eligible worker actually exercised** the trigger, and the **persisted outcome**. The result is one of `verified`, `failed`, `blocked` or `unexercised`, so "nobody tried" is never mistaken for "it works".

Handoffs are re-checked with the same evidence id. Missing, duplicate or unavailable proof counts as **not delivered**, whatever the worker reported. Keep SQL, expected results and grader files out of worker prompts.

## A testing checklist for your adapter

- Each role sees only its own controls and scorecard rows.
- A stale claim is refused; a second worker cannot write to a claimed record.
- A deliberately refused click produces a `ui_permitted` finding.
- A canary string placed in the answer key never appears in a prompt, the board or the events file.
- A low call ceiling ends the shift with `budget` and leaves the world stopped.
