# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.1] - 2026-12-19

### Added

- `validateHandoff(handoff, { persona, role })` adapter hook: the adapter can check a handoff at the moment the worker records it and say what is wrong while the worker can still fix it. A corrected handoff replaces the refused one.
- `verifyOpenItem(item, { persona, role })` adapter hook and `hooks.prepare()`: open notebook items that the adapter's own evidence shows as finished are marked resolved by the runner, before the shift and at its end, and are listed once as finished.

### Changed

- The standup no longer tells workers to "recheck before trusting" their notebook: open items get one look, finished work stays finished. Workers were spending shifts verifying last shift's work again.
- The close message says to hand off the way the adapter's Handoffs section says, not to "leave a handoff comment" (a role may have no comments, such as a driver with messages only).
- `runPersona` awaits `hooks.onShift` and `hooks.finish`, and calls `hooks.prepare()` when present.

### Fixed

- A worker was told every old page error again on each call when the runner built `makeOps` per request. What has been told is now kept on the page.

## [0.1.0] - 2026-12-19

First public release.

### Added

- Private run folders with a phase state machine, an event log, write-once secrets and scoped notebooks (`createRun`).
- Provider layer for OpenCode Go, Vercel AI Gateway, OpenAI-compatible endpoints and Anthropic, with cheap-first routing, capped escalation to a stronger model, per-worker and per-wave budgets, a stable prompt prefix and observation masking (`conversation`, `budget`, `routing`, `context`).
- JSON action-menu browser workers confined to one loopback origin (`browserActions`, `shift`).
- Employee mode for tool-loop workers: shift phases, job packs, standups, handoffs and notebooks (`createEmployeeHooks`, `runPersona`, `notebook`).
- Confined scripting workers: a permission-limited child process with a strings-only bridge (`runConfined`, `makeOps`).
- Automatic `ui_permitted` findings when the UI offers an action the server refuses.
- Findings ledger with MAST failure categories and separate cause attribution (`validateFinding`).
- Scorecard contract with explicit unknowns (`scorecard`, `render`).
- World hooks with hidden answer keys (`withWorld`) and independent wave verification (`verifyWave`, `verifyHandoffs`).
- Evaluation helpers: matched seeds and A/B arms, pass^k and checkpoint survival (`matched`, `panel`, `survival`).
- Loopback live board (`board`, `serveBoard`) with a browser kit for custom boards (`BOARD_KIT`, `boardKitTags`).
- A worker list that keeps its order and sorts on request, with the choice remembered.
- Live view of every worker: CDP screencast, pointer and click overlays, masked typing and step captions (`liveHub`, `relayLive`).
- "What happened" as a timeline with counters, filters and at most three summary bullets (`timeline`, `summaryBullets`).
- Bug reports from workers with runner-attached evidence, dedupe, triage and status back to the reporter (`createReports`, `REPORT_BUG_TOOL`), and a findings table with triage on the board.
- App coverage: pages, controls and API endpoints used, per role, per wave and across waves, with a read-only crawler for the denominator (`createCoverage`, `crawlCoverage`, `coverageReport`, `dogfood-kit coverage crawl|report`) and a board panel with a heatmap, a never-used list and failing controls.
- A scripted gateway stub for tests and dry runs (`startStub`).
- `dogfood-kit init` to scaffold a config and a Claude Code skill.
- TypeScript declarations generated from JSDoc.
- A Chromium smoke example that needs no model key.

[0.1.0]: https://github.com/PedroPovedaQ/dogfood-kit/releases/tag/v0.1.0
