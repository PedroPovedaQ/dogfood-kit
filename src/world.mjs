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
// World owns delivery and private truth. Work receives neither the seed nor a handle to the scorer.
export async function withWorld(world, seed, work) {
  let result;
  try {
    await world.start(seed);
    result = await work();
  } finally {
    await world.stop();
  }
  return { result, audit: await world.audit() };
}
