/**
 * @template A
 * @typedef {object} World
 * @property {(seed: number) => Promise<void>|void} start Begin delivering the seeded workload.
 * @property {() => Promise<void>|void} stop Must tolerate a partial start.
 * @property {() => Promise<A>|A} audit Compare what happened with the hidden answer key.
 */
/**
 * Run work inside a simulated world. The work never sees the seed or the scorer.
 * @template T, A
 * @param {World<A>} world
 * @param {number} seed
 * @param {() => Promise<T>|T} work
 * @returns {Promise<{ result: T, audit: A }>}
 */
export function withWorld<T, A>(world: World<A>, seed: number, work: () => Promise<T> | T): Promise<{
    result: T;
    audit: A;
}>;
export type World<A> = {
    /**
     * Begin delivering the seeded workload.
     */
    start: (seed: number) => Promise<void> | void;
    /**
     * Must tolerate a partial start.
     */
    stop: () => Promise<void> | void;
    /**
     * Compare what happened with the hidden answer key.
     */
    audit: () => Promise<A> | A;
};
