// "What happened", structured. Your adapter turns committed business events into small entries (who, did what, to
// which record, with which number); this module groups them by hour or day and adds headline counters and the
// lists the board filters by. Pure functions: no I/O, and the output is plain data that is safe to serialize.

/**
 * @typedef {object} TimelineEvent
 * @property {Date|string|number} at When it happened.
 * @property {string} actor Who did it: a person, "Simulator", "Background jobs".
 * @property {string} [role]
 * @property {string} verb A short verb phrase: "booked", "invoiced", "replied to".
 * @property {string | { label: string, href?: string }} [record] The record it happened to, as a link when possible.
 * @property {string|number} [number] The one number that matters: "$1,250", 3.
 * @property {string} [kind] A category to filter by: "billing", "mail", "safety".
 * @property {string} [detail] Longer text, shown collapsed.
 *
 * @typedef {object} TimelineEntry
 * @property {string} at ISO time.
 * @property {string} time Clock time in the chosen zone.
 * @property {string} actor
 * @property {string} initial
 * @property {string} role
 * @property {string} verb
 * @property {{ label: string, href: string|null }|null} record
 * @property {string} number
 * @property {string} kind
 * @property {string} detail
 *
 * @typedef {object} Timeline
 * @property {'hour'|'day'} period
 * @property {string[]} summary At most three short bullets.
 * @property {{ id: string, label: string, value: string }[]} counters
 * @property {{ name: string, role: string, count: number }[]} actors
 * @property {{ id: string, count: number }[]} roles
 * @property {{ id: string, count: number }[]} kinds
 * @property {{ id: string, label: string, count: number, entries: TimelineEntry[] }[]} groups Newest first.
 * @property {number} total
 * @property {number} dropped Events left out because of `maxEntries`.
 */

const text = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** Only links that stay in a browser: http(s) or a same-site path. */
function safeHref(href) {
  if (typeof href !== 'string' || !href) return null;
  if (/^\/(?!\/)/.test(href)) return href.slice(0, 500);
  try {
    const u = new URL(href);
    return ['http:', 'https:'].includes(u.protocol) ? u.href.slice(0, 500) : null;
  } catch {
    return null;
  }
}

/**
 * Turn a summary (a model's paragraph, or a list) into at most three short bullets. Never paragraphs.
 * @param {string | string[] | null | undefined} input
 * @param {{ max?: number, length?: number }} [options]
 * @returns {string[]}
 */
export function summaryBullets(input, { max = 3, length = 160 } = {}) {
  const parts = Array.isArray(input)
    ? input
    : String(input ?? '')
        .split(/\n+/)
        .flatMap((line) => (/^\s*([-*•]|\d+[.)])\s+/.test(line) ? [line] : line.split(/(?<=[.!?])\s+(?=[A-Z0-9"“$])/)));
  return parts
    .map((p) =>
      text(p, 2000)
        .replace(/^([-*•]|\d+[.)])\s+/, '')
        .replace(/^#+\s*/, '')
    )
    .filter(Boolean)
    .slice(0, Math.min(3, Math.max(0, max)))
    .map((p) => (p.length > length ? p.slice(0, length - 1).trimEnd() + '…' : p));
}

function formatters(timeZone, locale) {
  const make = (opts) => new Intl.DateTimeFormat(locale, { timeZone, ...opts });
  return {
    parts: make({ year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }),
    time: make({ hour: 'numeric', minute: '2-digit' }),
    hour: make({ weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric' }),
    day: make({ weekday: 'long', month: 'short', day: 'numeric' }),
  };
}

/**
 * Group events into a timeline.
 *
 * @param {TimelineEvent[]} events
 * @param {object} [options]
 * @param {'hour'|'day'} [options.period]
 * @param {string} [options.timeZone] IANA zone the groups and clock times use (default UTC).
 * @param {string} [options.locale]
 * @param {{ id: string, label: string, value: string|number }[]} [options.counters] Headline numbers, at most eight.
 * @param {string | string[]} [options.summary] Reduced to at most three bullets.
 * @param {number} [options.maxEntries] Newest entries kept (default 2000).
 * @returns {Timeline}
 */
export function timeline(
  events,
  { period = 'hour', timeZone = 'UTC', locale = 'en-US', counters = [], summary = [], maxEntries = 2000 } = {}
) {
  const by = period === 'day' ? 'day' : 'hour';
  const fmt = formatters(timeZone, locale);
  const rows = [];
  for (const e of Array.isArray(events) ? events : []) {
    const at = e?.at instanceof Date ? e.at : new Date(e?.at);
    if (!e || Number.isNaN(at.getTime())) continue;
    const actor = text(e.actor, 60) || 'Someone';
    const record = e.record == null || e.record === '' ? null : typeof e.record === 'object' ? e.record : { label: e.record };
    rows.push({
      ms: at.getTime(),
      at: at.toISOString(),
      time: fmt.time.format(at),
      actor,
      initial: (actor.match(/[\p{L}\p{N}]/u)?.[0] || '?').toUpperCase(),
      role: text(e.role, 40),
      verb: text(e.verb, 80),
      record: record && text(record.label, 120) ? { label: text(record.label, 120), href: safeHref(record.href) } : null,
      number: e.number == null ? '' : text(e.number, 40),
      kind: text(e.kind, 30).toLowerCase(),
      detail: text(e.detail, 1500),
    });
  }
  rows.sort((a, b) => a.ms - b.ms);
  const kept = rows.slice(-Math.max(1, maxEntries));

  const tally = (key) => {
    const m = new Map();
    for (const r of kept) if (r[key]) m.set(r[key], (m.get(r[key]) || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  };
  const roleOf = new Map();
  for (const r of kept) if (r.role && !roleOf.has(r.actor)) roleOf.set(r.actor, r.role);

  const groups = new Map();
  for (const r of kept) {
    const p = Object.fromEntries(fmt.parts.formatToParts(new Date(r.ms)).map((x) => [x.type, x.value]));
    const id = `${p.year}-${p.month}-${p.day}` + (by === 'hour' ? `T${p.hour}` : '');
    if (!groups.has(id))
      groups.set(id, { id, label: (by === 'hour' ? fmt.hour : fmt.day).format(new Date(r.ms)), count: 0, entries: [] });
    const g = groups.get(id);
    const { ms, ...entry } = r;
    g.entries.push(entry);
    g.count++;
  }

  return {
    period: by,
    summary: summaryBullets(summary),
    counters: (Array.isArray(counters) ? counters : [])
      .filter((c) => c && text(c.label, 40))
      .slice(0, 8)
      .map((c, i) => ({ id: text(c.id, 40) || `c${i}`, label: text(c.label, 40), value: text(c.value ?? '—', 24) })),
    actors: tally('actor').map(([name, count]) => ({ name, role: roleOf.get(name) || '', count })),
    roles: tally('role').map(([id, count]) => ({ id, count })),
    kinds: tally('kind').map(([id, count]) => ({ id, count })),
    groups: [...groups.values()].sort((a, b) => (a.id < b.id ? 1 : -1)),
    total: kept.length,
    dropped: rows.length - kept.length,
  };
}

/**
 * Rebuild a timeline from untrusted data, keeping only the fields of the contract. Used by the board before it
 * serves a snapshot, so nothing else an adapter left on the object can reach a browser.
 * @param {any} input
 * @returns {Timeline|null}
 */
export function cleanTimeline(input) {
  if (!input || typeof input !== 'object' || !Array.isArray(input.groups)) return null;
  const list = (v) => (Array.isArray(v) ? v : []);
  const count = (v) => (Number.isFinite(v) ? v : 0);
  return {
    period: input.period === 'day' ? 'day' : 'hour',
    summary: summaryBullets(list(input.summary)),
    counters: list(input.counters)
      .slice(0, 8)
      .map((c, i) => ({ id: text(c?.id, 40) || `c${i}`, label: text(c?.label, 40), value: text(c?.value, 24) })),
    actors: list(input.actors).slice(0, 200).map((a) => ({ name: text(a?.name, 60), role: text(a?.role, 40), count: count(a?.count) })),
    roles: list(input.roles).slice(0, 50).map((r) => ({ id: text(r?.id, 40), count: count(r?.count) })),
    kinds: list(input.kinds).slice(0, 50).map((k) => ({ id: text(k?.id, 30), count: count(k?.count) })),
    groups: list(input.groups).map((g) => ({
      id: text(g?.id, 20),
      label: text(g?.label, 60),
      count: count(g?.count),
      entries: list(g?.entries).map((e) => ({
        at: text(e?.at, 30),
        time: text(e?.time, 20),
        actor: text(e?.actor, 60),
        initial: text(e?.initial, 2),
        role: text(e?.role, 40),
        verb: text(e?.verb, 80),
        record: e?.record && text(e.record.label, 120) ? { label: text(e.record.label, 120), href: safeHref(e.record.href) } : null,
        number: text(e?.number, 40),
        kind: text(e?.kind, 30),
        detail: text(e?.detail, 1500),
      })),
    })),
    total: count(input.total),
    dropped: count(input.dropped),
  };
}
