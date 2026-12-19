import assert from 'node:assert/strict';

/**
 * Pair every seed with both arms, alternating which arm goes first.
 * @param {number[]} seeds Unique safe integers.
 * @returns {{ seed: number, arm: 'A'|'B' }[]}
 */
export function matched(seeds) {
  assert(seeds.length && seeds.every(Number.isSafeInteger) && new Set(seeds).size === seeds.length);
  return seeds.flatMap((seed, i) => (i % 2 ? ['B', 'A'] : ['A', 'B']).map((arm) => ({ seed, arm })));
}

/**
 * Repeatability over k attempts per case: ordinary success rate and pass^k (all k attempts succeed).
 * @param {boolean[][]} cases One row of k results per case.
 * @param {number} k
 * @returns {{ k: number, cases: number, success: number, passAll: number }}
 */
export function panel(cases, k) {
  assert(Number.isSafeInteger(k) && k > 0 && cases.length);
  for (const row of cases) {
    assert(Array.isArray(row) && row.length === k && [...row].every((v) => typeof v === 'boolean'));
  }
  return {
    k,
    cases: cases.length,
    success: cases.flat().filter(Boolean).length / (cases.length * k),
    passAll: cases.filter((row) => row.every(Boolean)).length / cases.length,
  };
}

/**
 * How many runs survive each checkpoint, and why the others first stopped.
 * @param {{ reached: number, reason: string }[]} stops
 * @param {string[]} checkpoints
 * @returns {{ started: number, checkpoints: { name: string, survived: number }[], reasons: Record<string, number> }}
 */
// reached is the number of consecutive checkpoints passed before the first stop.
export function survival(stops, checkpoints) {
  assert(stops.length && checkpoints.length);
  const reasons = new Map();
  for (const { reached, reason } of stops) {
    assert(Number.isInteger(reached) && reached >= 0 && reached <= checkpoints.length);
    assert(typeof reason === 'string' && reason.trim());
    if (reached < checkpoints.length) reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
  }
  return {
    started: stops.length,
    checkpoints: checkpoints.map((name, i) => ({
      name,
      survived: stops.filter((s) => s.reached > i).length,
    })),
    reasons: Object.fromEntries(reasons),
  };
}
