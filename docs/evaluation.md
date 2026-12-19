# Evaluation

One good run proves little. Models are stochastic, and a single shift mixes skill with luck. These helpers keep comparisons honest. They are pure functions: bring your own runner.

## Paired trials

```js
import { matched } from 'dogfood-kit';

matched([11, 12, 13]);
// [{seed: 11, arm: 'A'}, {seed: 11, arm: 'B'}, {seed: 12, arm: 'B'}, {seed: 12, arm: 'A'}, ...]
```

Every seed runs in both arms, and the order alternates so neither arm always goes first. Use arms for anything you want to compare: scripted tasks (A) against outcome ownership (B), two prompts, two models, masking on and off.

Rules of thumb:

- Use at least five matched seeds per comparison.
- Restore the same snapshot and reset notebooks before each trial.
- Freeze the build for both arms of a pair. Never upgrade in between.
- Report the paired difference, not two averages.

## pass^k

```js
import { panel } from 'dogfood-kit';

panel([[true, true, true], [true, false, true]], 3);
// { k: 3, cases: 2, success: 0.83, passAll: 0.5 }
```

`success` is the ordinary success rate. `passAll` is pass^k: the share of cases where **all k attempts** succeeded. A worker that pays the right invoice four times out of five is not one you can leave alone, and only pass^k shows it. Best-of-k answers a different, more flattering question.

## Survival

```js
import { survival } from 'dogfood-kit';

survival(
  [{ reached: 3, reason: 'done' }, { reached: 1, reason: 'budget' }],
  ['claimed', 'posted', 'reconciled']
);
// { started: 2, checkpoints: [{name: 'claimed', survived: 2}, {name: 'posted', survived: 1}, ...], reasons: {budget: 1} }
```

`reached` is how many consecutive checkpoints a run passed before its first stop. Divide survivors by everyone who started, not by those still running, and keep the first stop reason. Separate infrastructure stops from real failures.

## What to report

- Per-metric denominators and unknowns. An unknown is not a zero.
- First decisions separately from later corrections.
- Safety failures on their own line. No composite score: a great average must not hide one wrong payment.
- Spend and cached input, per arm. Measure a saving before claiming it.
- What was left untouched or blocked.
