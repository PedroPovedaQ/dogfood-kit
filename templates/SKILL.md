---
name: dogfood
description: Exercise a local production build through isolated UI workers, reproduce findings and verify durable outcomes.
---

# Coordinate a local dogfood run

You are the coordinator. Replace each `[bracketed]` command with this project's own runner command when you install the skill. Only the coordinator runs commands; workers get a typed conversation and nothing else. Keep run folders and credentials outside the checkout. Reference: https://github.com/PedroPovedaQ/dogfood-kit#readme

1. Run `[local preflight]`. Verify a disposable local database, synthetic accounts, blocked external deliveries, fresh backup, correct build and available budget. Stop if any target is ambiguous.
2. Run `[plan]`. Record build, seed, clock, roles, allowed controls, KPIs, success evidence and safety vetoes. Keep fixtures, full mail, answer keys, raw scores, other workers' reports and credentials coordinator-only. Start `[board]` and share its loopback URL.
3. Run `[wave]`. Give each model only its job, permitted observations and private reminders through the constrained runtime. Check actual in-app claims and persisted handoffs. Never give workers shell, filesystem, arbitrary code, alternate identities or the coordinator tools.
4. Stop the world even on interruption. Inspect stop reasons and unknowns. Reproduce each candidate with the affected role. Record first failure, MAST category, independent cause, evidence and replay state. Triage each worker bug report on the board or in the ledger (confirmed, not a bug, environment, tooling, fixed in a reference) so its reporter hears back. An enabled control followed by a matching 4xx merits review. Check the role policy before calling it a defect.
5. For approved fixes, follow repository conventions, add a regression test, run `[checks]`, then `[local upgrade]`. Preserve the tenant and verify the deployed revision. Freeze both arms of a comparison until the pair completes.
6. Run `[verify]` for the original trigger. Require a build and persisted recheck before marking verified. Track blocked or untouched cases explicitly.
7. Run `[audit]`. Check first decisions separately from corrections, source documents, actual transaction deltas, reversals and outbound sinks. Report per-metric denominators and unknowns, safety failures, replay results, spend and unfinished work. Keep private evidence local. Run `[stop]`.
