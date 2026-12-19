/**
 * Pair every seed with both arms, alternating which arm goes first.
 * @param {number[]} seeds Unique safe integers.
 * @returns {{ seed: number, arm: 'A'|'B' }[]}
 */
export function matched(seeds: number[]): {
    seed: number;
    arm: "A" | "B";
}[];
/**
 * Repeatability over k attempts per case: ordinary success rate and pass^k (all k attempts succeed).
 * @param {boolean[][]} cases One row of k results per case.
 * @param {number} k
 * @returns {{ k: number, cases: number, success: number, passAll: number }}
 */
export function panel(cases: boolean[][], k: number): {
    k: number;
    cases: number;
    success: number;
    passAll: number;
};
/**
 * How many runs survive each checkpoint, and why the others first stopped.
 * @param {{ reached: number, reason: string }[]} stops
 * @param {string[]} checkpoints
 * @returns {{ started: number, checkpoints: { name: string, survived: number }[], reasons: Record<string, number> }}
 */
export function survival(stops: {
    reached: number;
    reason: string;
}[], checkpoints: string[]): {
    started: number;
    checkpoints: {
        name: string;
        survived: number;
    }[];
    reasons: Record<string, number>;
};
