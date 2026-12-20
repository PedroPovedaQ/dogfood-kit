# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.6] - 2026-12-19

### Changed

- The opening status may be longer than the repeated one. `liveStatus` was cut at 1200 characters everywhere, so a standup that listed the team, new work and the worker's unread notifications lost its last lines without anyone noticing. The first read is now kept up to `liveOpenChars` (3000), later reads up to `liveChars` (1200); both are options of `createEmployeeHooks`. A text over the limit is cut at the end of a line, never in the middle of one.

## [0.1.5] - 2026-12-19

### Changed

- The status line drops work that is finished. With each time update the runner asks `verifyOpenItem` about the worker's active and waiting items (context `active: true`, `item.record` = the worker's words for the item). One the app shows as finished (a colleague closed the thread, the load was cancelled) leaves the line, the next waiting item becomes the active one, and the update says "Finished in the app since you took it". Before, a claimed item stayed "active" for the whole shift and the worker kept going back to it. An unreadable source proves nothing: the item stays.

## [0.1.4] - 2026-12-19

### Added

- A file a worker downloaded can be uploaded again: `uploads()` lists the worker's own downloads next to the documents it was given, under the name the app suggested, and `setInputFiles('<name>')` sends it under that name (the newest when a name repeats). Still a plain name inside the worker's own two folders: never a path, another worker's file or raw mail. The download's info has `upload_as`.
- Notebook notes carry the image (app version) they were written on. On a new image, practices from another or an unknown image are dropped, and an open item or last-shift summary that speaks of a missing control, a bug or a workaround is marked "re-check: the app changed"; the notebook opens with one line saying the app was updated. `notebook.quirkNote`.
- `imageChanges(role, { image })` adapter hook: what this version of the app fixed or added, shown once in the opening message.
- `waitBeforeIdleEnd({ persona, role, waits })` adapter hook, may be async: before a second idle check ends the shift, the adapter may wait for something the worker is owed (a reply to their own question) and say what arrived. At most three waits a shift.

### Changed

- The worker's browser guide says to find table rows by role, not by `<tr>` (a locator that finds nothing only times out and reads like a broken button), and that a download can be uploaded.
- Bug-report look-alikes match on page and symptom, not on shared words. Two reports join only when they are about the same page (the same route, or a screen inside it) and describe the same symptom; the words of the page itself are left out of the comparison, and without a shared page the word score stays under 0.4. The same exact error text still joins reports across pages.

## [0.1.3] - 2026-12-19

### Fixed

- A reply cut at the output limit (`finish_reason: "length"`) with no text and no tool call no longer counts as the worker stopping. The turn is asked again once with twice `maxTokens` and costs no reminder; the empty reply is not kept in the conversation. Two in a row end the shift with the stop reason `output_limit`. Each hit is an `output_limit` event and is counted in `meta.output_limit_hits`.
- Reminders ("you stopped without a report") count stops in a row: a turn with a tool call clears them. Before, the third pause anywhere in a shift ended it.
- An empty answer after the reminders stops as `empty_reply`. `turns` now only means the turn limit.

### Added

- `reports.triage(id, { title })`: the coordinator can correct a report's title when the reporter's claims something that did not happen. The corrected title is shown on the board and in the worker's "your reports" list; the reporter's words stay in `reported_title`.

### Changed

- `runPersona`'s default `maxTokens` is 8192 (was 4096): reasoning counts against it.
- The gateway stub's script may return `finish_reason`.

## [0.1.2] - 2026-12-19

### Added

- "What you know / what you decided": the worker's own conclusions and decisions are carried word for word across every compaction (`Ledger.know`, `Ledger.decide`, `Ledger.carried`). The `shift` tool has a `remember` action for them, and every `choose` is kept with its evidence and what was set aside.
- `liveStatus(role, { persona })` adapter hook, may be async: a short line read from the app at the start of the shift, with each time update and in the answer to `choose` (for example: new work that arrived and what fits it). `runPersona` awaits `hooks.beforeTurn`.
- `notebook.trimNote` and `notebook.contentReason`.
- `DF_COMPACT_KEEP`: how many complete exchanges survive a compaction (default 6, was 4).

### Changed

- Compaction defaults are 48,000 tokens or 20 turns (were 12,000 / 8); `DF_COMPACT_TOKENS` and `DF_COMPACT_TURNS` still override them. With a cached prefix the longer context is cheap, and workers were forgetting what they had read a few calls earlier.
- A notebook note that is too long is shortened at a sentence or a word and the worker is shown what was kept; it is no longer refused. What a note says (test material, instructions, sensitive details) is still checked.
- The compaction message says that earlier page contents are gone and only what is written there remains.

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
