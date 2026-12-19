# Architecture

dogfood-kit is a small Node 24 ESM library with no runtime dependencies. A trusted **coordinator** (your runner script, usually driven by you or a coding agent) imports it. **Workers** are remote models: they get a typed conversation and nothing else.

```text
                      ┌──────────────────────── coordinator (trusted) ────────────────────────┐
  dogfood.config.mjs ─┤  run folder · budgets · world + answer key · scorecard · verification │
                      └───────┬───────────────────────────┬───────────────────────────┬───────┘
                              │ one job, a menu,           │ clicks, reads             │ read-only
                              │ own scorecard              │ (Playwright)              │ queries
                      ┌───────▼───────┐           ┌────────▼────────┐          ┌───────▼───────┐
                      │ worker (LLM)  │           │ your app, local │◄─────────│ your database │
                      │ untrusted     │           │ production build│          │ disposable    │
                      └───────────────┘           └─────────────────┘          └───────────────┘
```

Your project owns everything that has business meaning: local provisioning, sign-in, which controls are safe, roles, KPIs and what a correct outcome is. The kit owns the loop, the limits and the record keeping.

## Modules

| Module | Import | What it does |
| --- | --- | --- |
| `run` | `createRun` | The private run folder, the phase state machine, events, findings, secrets and notebooks |
| `provider` | `budget`, `conversation`, `history`, `Stop` | One conversation per shift, cheap model first, optional strong model for advice, budgets |
| `browser` | `browserActions` | The JSON action menu: an isolated same-origin browser session exposing only named controls |
| `worker` | `shift` | The JSON worker loop: one decision per turn, claims, handoffs, stop reasons |
| `employee` | `createEmployeeHooks`, `SHIFT_TOOL` | Employee mode for the tool loop: shift phases, standup, closeout, notebook proposals |
| `persona` | `runPersona` | The tool-loop runner for OpenAI-compatible models (browser scripts, screenshots, shift tool) |
| `worker-browser` | `makeOps`, `runConfined`, `allowedUrl` | The trusted side of a scripting worker and the confined child process |
| `evidence` | `scorecard`, `render`, `validateFinding` | The scorecard contract and the findings schema |
| `verification` | `verifyWave`, `verifyHandoffs`, `classify` | Private, independent checks of what a wave really changed |
| `world` | `withWorld` | Start a seeded simulator, run work, always stop it, then audit |
| `evaluation` | `matched`, `panel`, `survival` | Paired trials, pass^k and checkpoint survival |
| `board` | `board`, `serveBoard`, `BOARD_KIT` | The loopback live board, and its browser kit for custom boards |
| `live` | `liveHub`, `relayLive` | Screencast worker pages, with pointer, typing and caption events, to viewers |
| `timeline` | `timeline`, `summaryBullets` | Group business events into the "what happened" timeline |
| `reports` | `createReports`, `REPORT_BUG_TOOL` | Worker bug reports: evidence, dedupe, triage and status back to the reporter |
| `notebook` | `notebook.*` | A worker's private, validated reminders between shifts |
| `context` | `context.*`, `stablePrefix`, `snapDiff` | Stable prompt prefix, deterministic compaction, accessibility diffs |
| `routing` | `routing.*` | Provider routes, usage normalization, the spend ledger, the advice policy |
| `gateway-stub` | `startStub`, `toolCall` | A scripted OpenAI-compatible server for tests and dry runs |

Subpath imports are available for the larger modules: `dogfood-kit/notebook`, `dogfood-kit/context`, `dogfood-kit/routing`, `dogfood-kit/worker-browser`, `dogfood-kit/verification` and `dogfood-kit/gateway-stub`.

## Two worker interfaces

Pick one before you expose any control.

**The JSON action menu** (`browserActions` + `shift`) is the place to start. The model answers with one JSON object per turn, naming a control you defined. It assumes one loopback origin. Before any write, the kit checks the visible identity and a claim revision; after it, your `confirm` function must see the result survive a reload. This is the most constrained interface and the easiest to reason about.

**The tool loop** (`runPersona` + `createEmployeeHooks` + `runConfined`) is for apps that need more reach: long sessions, a second app origin (a mobile PWA next to the web app), scoped file uploads, accessibility snapshots. The model writes short browser scripts. They never run in your coordinator: each one runs in a disposable child process with Node's permission model switched on, and every action crosses a strings-only bridge to operations you bound to that worker's identity. See [security](security.md).

Both share the same transport, usage accounting, allowance check and escalation policy.

## The run folder

`createRun(parent)` makes one private directory per trial. It refuses to create it inside a git checkout, so run data can never be committed by accident.

```text
run-*/                 mode 0700, files 0600
  events.jsonl         phase changes, steps, usage, stops
  findings.jsonl       append-only revisions by id; first evidence is preserved
  notebooks/           scoped by tenant lineage, arm, role and identity
  private/             secrets (write-once), world fixtures, first decisions
  plan/  reports/      coordinator briefs, reports and audits
```

Keep the same run for successive shifts of a lived-in tenant. Use a fresh one after restoring fixtures.

## Lifecycle

`plan → wave → triage → (fix → redeploy →) verify → audit → closed`. `run.advance()` rejects any other order.

1. **Plan.** Freeze the build, clock, seed, staffing, model, limits and the checks you will verify with. Keep expected outcomes out of worker briefs. Start the board.
2. **Wave.** Start the world. Workers read their scorecard and notebook, claim work in the app, act, confirm and hand off through the product. A shift stops on an uncertain write. The world is always stopped, even on failure.
3. **Triage.** Reproduce each candidate as the affected role. Record the first failure, a MAST category, an independent cause and the evidence. Keep unknowns visible.
4. **Fix and redeploy.** Group by root cause, add a regression test, upgrade the same local tenant. Never change builds in the middle of a paired comparison.
5. **Verify.** Replay the exact trigger and read durable evidence. A failed verification goes back to triage.
6. **Audit.** Compare first decisions with corrections. Join every claimed success to its source, actor and record change, and look for duplicates and later reversals. A balanced ledger can still contain a duplicate charge.

## Stop reasons

A shift always ends with a reason. Reading them is the fastest way to understand a wave.

| Reason | Meaning |
| --- | --- |
| `done` | The worker said it was finished and holds no open claims |
| `handoff_needed` | It said done while still holding claimed records |
| `steps` | It used every step |
| `deadline` | The shift's time ran out |
| `stalled` | Two failures in a row and no advice left |
| `uncertain` | A write may or may not have happened; nothing was retried |
| `budget` | The worker's or the wave's spend limit was reached |
| `allowance` | The provider's allowance or credit is exhausted |
| `provider`, `configuration` | The model call failed, or the model is not configured |
| `environment` | The session or harness failed |
