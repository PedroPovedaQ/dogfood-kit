<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
    <img src="assets/logo.svg" alt="dogfood-kit" width="330">
  </picture>
</p>

<p align="center">
  <strong>Staff your real app with LLM employees. Judge them by the transactions, never by what they say.</strong>
</p>

<p align="center">
  <a href="https://github.com/PedroPovedaQ/dogfood-kit/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/PedroPovedaQ/dogfood-kit/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/PedroPovedaQ/dogfood-kit/actions/workflows/ci.yml"><img alt="tests: passing" src="https://img.shields.io/github/actions/workflow/status/PedroPovedaQ/dogfood-kit/ci.yml?branch=main&label=tests"></a>
  <a href="https://github.com/PedroPovedaQ/dogfood-kit/releases"><img alt="version" src="https://img.shields.io/github/v/release/PedroPovedaQ/dogfood-kit?label=version"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
  <img alt="node >=24" src="https://img.shields.io/badge/node-%3E%3D24-339933?logo=node.js&logoColor=white">
  <img alt="types included" src="https://img.shields.io/badge/types-included-3178C6?logo=typescript&logoColor=white">
  <a href="CONTRIBUTING.md"><img alt="PRs welcome" src="https://img.shields.io/badge/PRs-welcome-brightgreen.svg"></a>
</p>

---

**dogfood-kit** runs your real production build on your own machine and staffs it with cheap LLM "employees". Each one has a role, owns a business outcome and works through the real UI, like a new hire on their first week. When the shift ends, you check the database: did the invoice really get paid, once, by the right person?

## Why

Unit tests check functions. End-to-end tests check the paths you thought of. Neither tells you whether a billing clerk can actually clear the overdue queue on a Tuesday.

- **Test the whole company, not the function.** Workers do whole jobs across screens, roles and handoffs. They find the gaps between features, where real users get stuck.
- **Workers own outcomes.** A worker gets goals and a scorecard ("overdue invoices: 7, target 0"), not a click-by-click script. How they get there is up to them, which is where the surprises are.
- **Verified by transactions.** A worker saying "done" counts for nothing. Every write is confirmed after a reload, and a hidden answer key audits the result afterwards.
- **Cheap.** Small models do the work and a stronger one is only asked for advice when a worker is stuck. A full simulated team shift can cost well under a dollar ([the arithmetic](#providers-and-cost)).

## Features

- ✅ **Employee-mode workers**: a shift loop, role job packs, and a private notebook that carries open work to the next shift
- ✅ **Scripted personas too**: give a worker numbered tasks when you want a fixed path
- ✅ **Confined browser workers**: a locked-down child process and a strings-only bridge, or a JSON action menu where the model can only name a control
- ✅ **`ui_permitted` findings**: caught automatically when the UI offers an action the server then refuses
- ✅ **Findings ledger**: append-only, evidence required, tagged with [MAST](docs/research.md) failure categories and a separate cause
- ✅ **Scorecards**: one small contract for KPIs, with honest unknowns instead of made-up zeros
- ✅ **Worlds with hidden answer keys**: seed inbound work, then audit what really happened
- ✅ **Provider layer**: OpenAI-compatible transport for OpenCode Go and Vercel AI Gateway, plus OpenAI and native Anthropic
- ✅ **Cheap-first routing**: escalation to a stronger model, hard budgets per worker and per wave, a cache-friendly stable prompt prefix and observation masking
- ✅ **Evaluation helpers**: matched seeds, A/B arms, pass^k and checkpoint survival
- ✅ **Live board**: watch every worker's page as it works, with a moving pointer, click ripples and masked typing
- ✅ **Stable, sortable worker list**: rows stay put; sort by name, role, status, calls, cost, last activity or findings
- ✅ **A readable "what happened"**: an hourly timeline with headline counters, filters and at most three summary bullets
- ✅ **`report_bug` for workers**: evidence attached by the runner, look-alikes merged, and the verdict sent back to the reporter
- ✅ **Findings table with triage**: reporter, status and evidence on the board; confirm, dismiss or mark fixed in one place
- ✅ **App coverage score**: pages, controls and API endpoints the workers really used, per role and per wave, with a heatmap of what nobody touched
- ✅ **Private run folders**: mode 0700, outside every git checkout, secrets never overwritten
- ✅ **Claude Code skill template**: let Claude coordinate the whole run
- ✅ **Types included**, zero runtime dependencies, and a Chromium smoke example that needs no model key

## Quick start

Five minutes, no API key, no database. You need Node 24 or newer.

```sh
git clone https://github.com/PedroPovedaQ/dogfood-kit.git
cd dogfood-kit
corepack enable
pnpm install
pnpm exec playwright install chromium
pnpm smoke
```

```text
Verified one receipt after reload and independent audit.
```

The [smoke example](examples/smoke.mjs) starts a tiny throwaway app, has a scripted worker claim an invoice and post a receipt in Chromium, reloads to prove it was saved, runs an independent audit and deletes its run folder. It uses the same code path as a paid shift; only the model is replaced by a script.

### Add it to your project

```sh
pnpm add -D github:PedroPovedaQ/dogfood-kit#v0.1.2 playwright
pnpm exec playwright install chromium
pnpm exec dogfood-kit init
```

`init` adds a starter `dogfood.config.mjs` and a Claude Code skill at `.claude/skills/dogfood/SKILL.md`. It never overwrites a file. npm and yarn work too. Once the package is on npm, `pnpm add -D dogfood-kit playwright` does the same.

## Connect your app

You describe your app in one trusted file. Workers never see it.

Point it at a **local production build** with a disposable database, synthetic accounts and fake outbound integrations (email, payments). Then tell the kit who works there, which buttons they may press and how to read the numbers that matter:

```js
// dogfood.config.mjs
import { browserActions } from 'dogfood-kit';
import { browser, signIn, db, world, narrative } from './local-fixture.mjs';

export default {
  // Who works here, what they own and which numbers judge them.
  jobs: [{ identity: 'clerk', role: 'billing', goals: ['Clear supported invoices'], kpis: ['overdue'] }],
  world, // delivers inbound work and privately knows the right answers
  narrative, // one or two sentences for the live board

  // The scorecard, from a read-only query against your local database.
  async query(identity) {
    const { rows } = await db.query(
      'select count(*)::int as n from invoices where owner = $1 and due_at < now() and paid_at is null',
      [identity]
    );
    return [{ id: 'overdue', label: 'Overdue', value: rows[0].n, unit: 'invoices', target: 0 }];
  },

  // What one worker can see and do.
  async open({ identity }, run) {
    return browserActions({
      browser,
      identity,
      origin: 'http://127.0.0.1:3000',
      storageState: await signIn(identity),
      finding: run.finding,
      signedIn: (page) => page.getByTestId('current-user').innerText(),
      ownership: async (page, record, who) =>
        (await page.getByTestId(`owner-${record}`).innerText()) === who ? 'v1' : null,
      controls: {
        inspect: { kind: 'read', testId: 'invoice-42' },
        claim: {
          kind: 'claim',
          record: 'inv42',
          testId: 'claim-42',
          response: { method: 'POST', path: '/api/invoices/42/claim' },
        },
        post: {
          kind: 'act',
          record: 'inv42',
          testId: 'post-42',
          response: { method: 'POST', path: '/api/invoices/42/payments' },
          confirm: async (page) => {
            await page.reload();
            return (await page.getByTestId('status-42').innerText()) === 'Paid';
          },
        },
      },
    });
  },
};
```

The model only ever answers with a control name, such as `{"action":"claim"}`. The kit clicks the element, checks that the request you named really happened, and after a write asks your `confirm` function whether the result survived a reload. The [adapter guide](docs/adapters.md) covers every option.

### Run a wave

```js
import { homedir } from 'node:os';
import { board, budget, conversation, createRun, scorecard, shift, withWorld } from 'dogfood-kit';
import project from './dogfood.config.mjs';

const run = createRun(homedir()); // a private folder outside every checkout
const server = await board(async () => run.snapshot(await project.narrative()));
console.log('Board: http://127.0.0.1:' + server.address().port);

const wave = budget({ calls: 100, usd: 2 }); // shared by everyone on this wave
try {
  run.advance('wave');
  const { result, audit } = await withWorld(project.world, 17, async () => {
    const job = project.jobs[0];
    const chat = conversation({
      cheap: { provider: 'vercel', key: process.env.MODEL_KEY, name: process.env.MODEL, ceiling: 0.02 },
      meter: budget({ calls: 40, usd: 1 }), // this worker's own limit
      wave,
      onUsage: (row) => run.event('usage', { identity: job.identity, ...row }),
    });
    const tiles = await scorecard(() => project.query(job.identity));
    const actions = await project.open(job, run);
    return shift({ run, job, tiles, actions, chat, arm: 'B', tenant: 'local1', maxSteps: 40 });
  });
  run.advance('triage');
  console.log(result, audit); // why the shift stopped, and what the answer key says
} finally {
  server.close();
}
```

## The live board

<p align="center">
  <img src="assets/board.gif" alt="The live board: three workers' pages streaming side by side with pointers and typing overlays, above a sortable worker list" width="900">
</p>

```sh
node examples/board-demo.mjs   # three scripted workers, no model key; open the printed address
```

```js
const hub = liveHub(); // screencasts each worker's page while somebody is watching
const reports = createReports({ file: join(run.dir, 'private', 'bug-reports.jsonl') });
const server = await board(() => ({ ...run.snapshot(''), timeline: timeline(events) }), { live: hub, reports });
```

- **Live** shows a grid of every worker and a focus view for one, with the current step's "why" as the caption. Typed text is shown next to its field; passwords and other secrets are dots.
- **Workers** is a table that never jumps: rows keep the order they arrived in, values update in place, and you choose the sort. Your choice is remembered.
- **What happened** is a timeline grouped by hour or day: time, who, a verb, the record as a link and the number that matters.
- **Findings** lists every bug report with its reporter, status and evidence. Set a verdict there and the worker who reported it is told on its next turn: "F171 you reported: fixed in #294, recheck it."

The board is loopback-only and read-only for viewers: they watch, they never drive. [The board guide](docs/board.md) has the details.

### App coverage

How much of your app did the workers really use? The browser layer records every page, control and API call while they work, and `dogfood-kit coverage crawl` finds what each role could have used. The board shows the score per wave and across waves, a heatmap per section, what was never used and what was used but failed. [The coverage guide](docs/coverage.md) explains the numbers.

<p align="center"><img src="assets/coverage.png" alt="The App coverage panel: pages, controls used and API endpoints as percentages, a heatmap per section with untouched areas marked, and a sortable never-used list" width="820"></p>

## Concepts

| Concept | What it is |
| --- | --- |
| **Employee** | A worker with an identity, a role, goals and KPIs. It decides what to work on. Add `tasks` to turn it into a scripted persona. |
| **Shift** | One worker's session: observe, act, confirm, repeat, until it is done, out of steps, out of budget or unsure whether a write happened. |
| **Wave** | Several shifts over the same seeded world, sharing one budget. |
| **Run** | The private folder and state machine for a trial: `plan → wave → triage → fix → redeploy → verify → audit → closed`. |
| **Scorecard** | The KPIs a worker is judged by, read from your database. An unknown value needs a reason; rates need a denominator. |
| **Finding** | An evidenced problem: what happened, the quoted evidence, a MAST category, a cause (product, worker, fixture or environment) and a replay state. |
| **`ui_permitted`** | A finding type for "the UI let me try and the server said no". Recorded automatically on a matching 4xx. |
| **Bug report** | What a worker files with `report_bug`. It becomes a finding candidate, gets an id, and its triage status flows back to the worker. |
| **World** | Your simulator. `start(seed)` delivers inbound work, `stop()` always runs, `audit()` compares reality with the hidden answer key. |
| **Notebook** | A worker's private reminders between shifts: record handles it actually saw, never model prose, secrets or instructions. |
| **Evaluation** | `matched` pairs seeds across A/B arms, `panel` reports pass^k, `survival` counts who reached each checkpoint and why the rest stopped. |

More in [architecture](docs/architecture.md) and [evaluation](docs/evaluation.md).

## Providers and cost

```js
conversation({
  cheap: { provider: 'go', key, name: 'small-model', ceiling: 0.02 },
  strong: { provider: 'anthropic', key: otherKey, name: 'bigger-model', ceiling: 0.2 }, // optional
  meter: budget({ calls: 40, usd: 1 }),
});
```

| `provider` | Service |
| --- | --- |
| `go` | [OpenCode Go](https://opencode.ai) (OpenAI-compatible, with an allowance check before each call) |
| `vercel` | [Vercel AI Gateway](https://vercel.com/ai-gateway) (OpenAI-compatible) |
| `openai` | OpenAI, or any OpenAI-compatible endpoint through `baseUrl` |
| `anthropic` | Anthropic Messages API, for the JSON worker |

How the bill stays small:

- **Cheap first.** Every turn goes to the cheap model. After two failed actions in a row a worker may ask the strong model for advice, three times at most. Advice cannot act.
- **Budgets that hold.** Each call reserves its worst-case price before it is sent. A missing cost is charged in full, never treated as free. Hit the limit and the shift stops with reason `budget`.
- **Cache-friendly prompts.** The rules, menu and job are a stable prefix that serializes the same way every call, so provider prompt caching applies.
- **Observation masking.** Old navigation chrome is replaced with a placeholder. Evidence (errors, amounts, ids, commitments) is always kept word for word.

A rough example: six workers taking 40 steps each, at about 6,000 input and 150 output tokens per step, is about 1.4M input and 36K output tokens. On a small model priced at $0.30 / $1.20 per million tokens that is roughly **$0.50 for the whole team's shift**, before any caching discount. Your numbers depend on your model and your pages. Budgets are a guard, not a guarantee: set a hard cap with your provider too.

## Safety model

Workers are untrusted. Your app's pages are untrusted input to them. The kit is built around that.

- **Local only.** The JSON browser layer accepts loopback origins only, blocks redirects, frames, sockets, popups, downloads and service workers, and refuses anything off-origin.
- **Workers cannot run code on your machine.** A JSON worker can only name a control you listed. A scripting worker runs in a child process with Node's permission model, an empty environment, no file system, no network and no code generation from strings; it talks to the trusted side through a strings-only bridge.
- **No secrets to workers.** API keys are redacted from messages in both directions. Run folders are private (0700) and must live outside any git checkout. Answer keys stay in the coordinator's closures.
- **One identity each.** A worker acts as itself. The session is re-checked before every action and a mismatch ends it.
- **Uncertain writes stop the shift.** A worker never retries a write that may have gone through.
- **The board is loopback-only, and viewers only watch.** Live frames flow one way; nothing on the board can reach a worker's page. The one thing a coordinator can change there is a bug report's verdict.

Point the kit at a disposable local environment, never at production or a shared database. See [security](docs/security.md) for the full threat model and its limits, and [SECURITY.md](SECURITY.md) to report a vulnerability.

## Use it from Claude Code

dogfood-kit is designed to be coordinated by a coding agent: it plans the run, launches the wave, reproduces each finding, fixes the bug, redeploys and verifies.

```sh
pnpm exec dogfood-kit init
```

This copies [the skill template](templates/SKILL.md) to `.claude/skills/dogfood/SKILL.md`. Replace the `[bracketed]` commands with your project's own, then ask Claude Code to "dogfood the app". The coordinator is the only one that runs commands. The workers get a typed conversation and nothing else.

## FAQ

**Is this a replacement for my Playwright tests?**
No. Keep them. Scripted tests prove known paths still work. dogfood-kit finds what you did not think to script: dead ends, missing handoffs, permissions the UI and server disagree on.

**Do I need a model key to try it?**
No. The smoke example and the whole test suite run against a scripted model and a local gateway stub.

**Can I run it against staging or production?**
The JSON browser layer refuses non-loopback origins on purpose. Workers press real buttons; give them a disposable environment with fake email and payment sinks.

**Which models work?**
Anything that returns one small JSON object reliably. Small, inexpensive models are the intended default. The tool-loop runner needs OpenAI-style tool calls.

**Why not just ask the model whether it succeeded?**
Because it will say yes. The verdict comes from your database, your `confirm` functions and your world's audit.

**Does it work with my framework?**
It drives a browser and reads numbers you provide, so it does not care what the app is written in. You need stable `data-testid` hooks for the JSON menu.

## Roadmap

- A `dogfood-kit run` command that runs a wave straight from `dogfood.config.mjs`
- More example apps and adapters
- Cross-process budget reservations
- Scorecards and spend over time on the board
- Publishing on npm

Ideas and adapters are welcome: open an issue.

## Contributing

Bug reports, docs fixes and pull requests are all welcome. [CONTRIBUTING.md](CONTRIBUTING.md) has the setup (it is `pnpm install` and `pnpm check`) and the [Code of Conduct](CODE_OF_CONDUCT.md) applies.

## License

[MIT](LICENSE) © 2026 Pedro Poveda
