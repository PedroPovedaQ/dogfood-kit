import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

/**
 * @typedef {object} Finding
 * @property {string} id
 * @property {string} identity The worker who hit it.
 * @property {'ui_permitted'|'problem'|'audit'|'friction'} type
 * @property {'design'|'misalignment'|'verification'|'unknown'} mast First evidenced MAST failure category.
 * @property {'product'|'worker'|'fixture'|'environment'|'unknown'} cause Independent cause attribution.
 * @property {'pending'|'unexercised'|'blocked'|'reproduced'|'verified'|'failed'} replay
 * @property {string} symptom
 * @property {string[]} evidence Non-empty quoted evidence strings.
 * @property {string} [build] Required when `replay` is `verified`.
 * @property {string} [recheck] Required when `replay` is `verified`.
 *
 * @typedef {object} Tile One number on a scorecard.
 * @property {string} id
 * @property {string} label
 * @property {string} unit
 * @property {number|null} value `null` means unknown; `reason` then says why.
 * @property {number|string} [target]
 * @property {number|null} [denominator]
 * @property {string} [reason]
 */

/**
 * @param {unknown} value
 * @returns {string} The same value, if it is a safe identifier (letters, digits, `_`, `-`, up to 64).
 */
export function identifier(value) {
  assert(typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value), 'invalid identifier');
  return value;
}

const nonempty = (value) => typeof value === 'string' && value.trim().length > 0;
/**
 * Validate a finding before it is appended. Throws an AssertionError on a bad row.
 * @param {Finding} row
 * @returns {Finding}
 */
export function validateFinding(row) {
  identifier(row.id);
  identifier(row.identity);
  assert(['ui_permitted', 'problem', 'audit', 'friction'].includes(row.type));
  assert(['design', 'misalignment', 'verification', 'unknown'].includes(row.mast));
  assert(['product', 'worker', 'fixture', 'environment', 'unknown'].includes(row.cause));
  assert(['pending', 'unexercised', 'blocked', 'reproduced', 'verified', 'failed'].includes(row.replay));
  assert(nonempty(row.symptom));
  assert(Array.isArray(row.evidence) && row.evidence.length && row.evidence.every(nonempty));
  if (row.replay === 'verified') assert(nonempty(row.build) && nonempty(row.recheck));
  return row;
}

/**
 * Build a pending `ui_permitted` finding: the UI offered an action the server refused.
 * @param {string} identity
 * @param {string} symptom
 * @param {string[]} evidence
 * @returns {Finding}
 */
export function uiPermittedFinding(identity, symptom, evidence) {
  return validateFinding({
    id: randomUUID(),
    identity,
    type: 'ui_permitted',
    mast: 'unknown',
    cause: 'unknown',
    replay: 'pending',
    symptom,
    evidence,
  });
}

// Project queries must return already authorized rows. Drop drill-downs and arbitrary metadata.
/**
 * Read a scorecard through your own authorized query, keeping only the contract fields.
 * A failing query yields one `unknown` tile instead of throwing.
 * @param {() => Tile[] | Promise<Tile[]>} query
 * @returns {Promise<Tile[]>}
 */
export async function scorecard(query) {
  let rows;
  try {
    rows = await query();
  } catch {
    return [
      {
        id: 'source',
        label: 'Source',
        unit: '',
        value: null,
        reason: 'unavailable',
      },
    ];
  }
  assert(Array.isArray(rows));
  const ids = new Set();
  return rows.map(({ id, label, value, unit, target, denominator, reason }) => {
    identifier(id);
    assert(!ids.has(id) && nonempty(label) && typeof unit === 'string');
    ids.add(id);
    const tile = { id, label, unit };
    if (target != null) {
      assert(Number.isFinite(target) || nonempty(target));
      tile.target = target;
    }
    if (denominator !== undefined) {
      assert(denominator === null || (Number.isFinite(denominator) && denominator >= 0));
      tile.denominator = denominator;
      if (!denominator) return { ...tile, value: null, reason: 'missing or zero denominator' };
    }
    if (value == null) {
      assert(nonempty(reason), 'unknown KPI needs a reason');
      return { ...tile, value: null, reason };
    }
    assert(Number.isFinite(value));
    return { ...tile, value };
  });
}

/**
 * Render tiles as plain text for a worker prompt.
 * @param {Tile[]} tiles
 * @returns {string}
 */
export function render(tiles) {
  return tiles
    .map((t) => {
      const value = t.value === null ? 'UNKNOWN (' + t.reason + ')' : [t.value, t.unit].join(' ').trim();
      return [
        t.label,
        value,
        t.target == null ? '' : 'target ' + t.target,
        t.denominator == null ? '' : 'n=' + t.denominator,
      ]
        .filter(Boolean)
        .join(' · ');
    })
    .join('\n');
}
