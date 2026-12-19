// A worker's context, kept small and cache-friendly:
//   - a stable prefix (tools, common policy, job pack, company facts) serialized the same way on every call, with the
//     changing parts (time, scores, notebook, current case) after it;
//   - deterministic compaction every 20 turns or at 48k context tokens (DF_COMPACT_TURNS / DF_COMPACT_TOKENS; the
//     cached prefix keeps a longer context cheap): the prefix, the worker's own conclusions and decisions ("what I
//     know / what I decided"), a factual ledger (record ids, amounts, exact errors, ownership, commitments, uncertain
//     saves) and the last six complete assistant/tool exchanges (DF_COMPACT_KEEP). No summary call, and evidence is
//     never summarized away: the ledger quotes it;
//   - accessibility-diff snapshots: what changed on the page since the worker last looked at it;
//   - screen fingerprints, so "the screen didn't change after an action that should have changed it" is visible.
import crypto from 'node:crypto';

const setting = (v, d, min) => (Number.isFinite(Number(v)) && Number(v) >= min ? Number(v) : d);
export const COMPACT_EVERY_TURNS = setting(process.env.DF_COMPACT_TURNS, 20, 2);
export const COMPACT_AT_TOKENS = setting(process.env.DF_COMPACT_TOKENS, 48000, 2000);
export const KEEP_EXCHANGES = setting(process.env.DF_COMPACT_KEEP, 6, 1);
/** How many of the worker's own conclusions and decisions are carried, and how long each may be. */
export const CARRY = { know: 14, decided: 8, chars: 320 };

/** ~4 characters a token: good enough to decide when to compact and to reserve worst-case spend. */
export function estimateTokens(messages) {
  let n = 0;
  for (const m of messages) {
    if (typeof m.content === 'string') n += m.content.length;
    else if (Array.isArray(m.content))
      for (const c of m.content) n += c.type === 'image_url' ? 4000 : String(c.text || '').length;
    for (const t of m.tool_calls || []) n += String(t.function?.arguments || '').length + 40;
  }
  return Math.ceil(n / 4);
}

/** The same bytes every call: sections in a fixed order, no timestamps, no per-call values. */
export function stablePrefix(sections) {
  return sections
    .filter((s) => s && s.body)
    .map((s) => `# ${s.title}\n${String(s.body).trim()}`)
    .join('\n\n');
}

/** Exchanges: an assistant message with tool calls plus every tool answer (and the screenshot message) after it. */
export function exchanges(messages, from = 0) {
  const out = [];
  for (let i = from; i < messages.length; i++) {
    const m = messages[i];
    if (m.role !== 'assistant') continue;
    const ex = [m];
    let j = i + 1;
    while (
      j < messages.length &&
      (messages[j].role === 'tool' || (messages[j].role === 'user' && Array.isArray(messages[j].content)))
    )
      ex.push(messages[j++]);
    const wanted = new Set((m.tool_calls || []).map((t) => t.id));
    const answered = new Set(ex.filter((x) => x.role === 'tool').map((x) => x.tool_call_id));
    out.push({ start: i, end: j, messages: ex, complete: [...wanted].every((id) => answered.has(id)) });
    i = j - 1;
  }
  return out;
}

export function shouldCompact({ turn, lastCompactTurn = 0, tokens }) {
  return turn - lastCompactTurn >= COMPACT_EVERY_TURNS || tokens >= COMPACT_AT_TOKENS;
}

// --- the ledger: facts lifted from what the worker saw, word for word ---------------------------------------------
const ID_RES = [/\b[A-Z]{1,8}-\d+\b/g, /\b(?:id|record|thread|ticket|order|invoice)[ #-]*\d+\b/gi];
const MONEY_RE = /\$\s?\d[\d,]*(?:\.\d{2})?/g;
export function extractFacts(text, patterns = ID_RES) {
  const t = String(text || '');
  const ids = new Set();
  for (const re of patterns) for (const m of t.matchAll(re)) ids.add(m[0].trim());
  const amounts = [...new Set([...t.matchAll(MONEY_RE)].map((m) => m[0].replace(/\s/g, '')))].slice(0, 8);
  const errors = t
    .split('\n')
    .filter((l) =>
      /^ERROR|\bhttp [45]\d\d\b|pageerror|refused|not available|failed|Forbidden|conflict/i.test(l)
    )
    .map((l) => l.trim().slice(0, 220))
    .slice(0, 4);
  const toasts = (t.match(/\[messages that appeared since your last look[^\]]*\]/g) || []).map((l) =>
    l.slice(0, 300)
  );
  return { ids: [...ids].slice(0, 12), amounts, errors, toasts };
}

export class Ledger {
  constructor(max = 3500, patterns) {
    this.patterns = patterns;
    this.max = max;
    this.lines = [];
    this.pinned = [];
    this.known = [];
    this.decided = [];
    this.observedIds = new Set();
  }
  /**
   * The worker's own conclusion ("thread 177 fits T-108: 14 mi deadhead"). Carried word for word across every
   * compaction; one about the same subject replaces the earlier one, and the oldest go first when the block is full.
   */
  know(text, subject = null) {
    return carry(this.known, text, subject, CARRY.know);
  }
  /** A decision the worker made, with its reason. Carried like `know`. */
  decide(text, subject = null) {
    return carry(this.decided, text, subject, CARRY.decided);
  }
  /** The "what I know / what I decided" block, or '' when the worker has recorded neither. */
  carried() {
    const block = (title, items) => (items.length ? `${title}\n${items.map((x) => `- ${x.text}`).join('\n')}` : '');
    return [
      block('What you know (your own conclusions from this shift; they stand, do not reread the same records to find them again):', this.known),
      block('What you decided (and why):', this.decided),
    ]
      .filter(Boolean)
      .join('\n\n');
  }
  /** One worker step: what it tried and what came back (exact errors, toasts, ids and amounts). */
  step(turn, why, result, { consequential = false } = {}) {
    const f = extractFacts(result, this.patterns);
    for (const id of f.ids) this.observedIds.add(id);
    const bits = [];
    if (f.errors.length) bits.push(`errors: ${f.errors.map((e) => JSON.stringify(e)).join(' ')}`);
    if (f.toasts.length) bits.push(f.toasts.join(' '));
    if (f.ids.length) bits.push(`records: ${f.ids.join(', ')}`);
    if (f.amounts.length) bits.push(`amounts: ${f.amounts.join(', ')}`);
    const line = `t${turn} ${String(why || '').slice(0, 140)}${bits.length ? ' -> ' + bits.join('; ') : ''}`;
    if (consequential && f.errors.length)
      this.pin(
        `UNCERTAIN SAVE t${turn}: ${String(why).slice(0, 140)} -> ${
          f.errors[0]
        } (reread the record before any retry)`
      );
    this.lines.push(line);
  }
  /** Facts that must survive every compaction: ownership, commitments, handoffs, uncertain saves. */
  pin(line) {
    if (!this.pinned.includes(line)) this.pinned.push(String(line).slice(0, 400));
  }
  text() {
    const pinned = this.pinned.slice(-20);
    let budget = this.max - pinned.join('\n').length;
    const recent = [];
    for (let i = this.lines.length - 1; i >= 0 && budget > 0; i--) {
      recent.unshift(this.lines[i]);
      budget -= this.lines[i].length + 1;
    }
    const own = this.carried();
    return `${own ? own + '\n\n' : ''}${
      pinned.length ? 'Kept (do not lose):\n' + pinned.join('\n') + '\n\n' : ''
    }What you did and saw (oldest first, quoted):\n${recent.join('\n') || '(nothing yet)'}`;
  }
}

function carry(list, text, subject, max) {
  const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, CARRY.chars);
  if (!t) return false;
  const key = subject ? String(subject).toLowerCase().trim() : null;
  const at = list.findIndex((x) => x.text === t || (key && x.subject === key));
  if (at >= 0) list.splice(at, 1);
  list.push({ text: t, subject: key });
  while (list.length > max) list.shift();
  return true;
}

/**
 * Rebuild the message list: the prefix messages (system + the first task message), one ledger message, then the
 * last KEEP_EXCHANGES complete exchanges, untouched (a tool call never loses its answers).
 */
export function compactMessages(
  messages,
  ledger,
  { prefixCount = 2, keep = KEEP_EXCHANGES, extra = [], note = '' } = {}
) {
  const prefix = messages.slice(0, prefixCount);
  const ex = exchanges(messages, prefixCount);
  const lastIncomplete = ex.length && !ex[ex.length - 1].complete ? ex[ex.length - 1] : null;
  const complete = ex.filter((e) => e.complete).slice(-keep);
  // Messages after the last exchange (a nudge, a time update) stay too.
  const tailStart = ex.length ? ex[ex.length - 1].end : prefixCount;
  const tail = messages.slice(tailStart);
  const kept = [];
  for (const e of complete) kept.push(...e.messages);
  if (lastIncomplete) kept.push(...lastIncomplete.messages);
  const ledgerMsg = {
    role: 'user',
    content: `[context compacted by the runner: your earlier steps are below as a factual ledger; the last ${
      complete.length
    } exchanges follow as they were. Page contents you read earlier are gone: what you concluded from them is only what is written below]${note ? '\n' + note : ''}\n${ledger.text()}`,
  };
  return [...prefix, ...extra, ledgerMsg, ...kept, ...tail];
}

// --- snapshots -------------------------------------------------------------------------------------------------
const routeOf = (u) => {
  try {
    const x = new URL(u);
    return x.pathname + x.hash.replace(/\?.*$/, '');
  } catch {
    return String(u || '');
  }
};
const HEADER = /^\[(open dialog|messages that appeared)/;
/**
 * The page now vs the worker's last look at the same route: added and removed lines, with the open dialog, toasts and
 * alerts always shown. A new route, no earlier look, or a change too big to read as a diff gives the full snapshot.
 */
export function snapDiff(prev, next, { max = 1500 } = {}) {
  const lines = String(next.text || '').split('\n');
  const head = `[page ${routeOf(next.url)}]`;
  if (!prev || routeOf(prev.url) !== routeOf(next.url)) return `${head} [full view]\n${next.text}`;
  const before = String(prev.text || '').split('\n');
  const count = (arr) => arr.reduce((m, l) => m.set(l, (m.get(l) || 0) + 1), new Map());
  const a = count(before);
  const b = count(lines);
  const added = [];
  const removed = [];
  const bb = new Map(b);
  for (const l of lines) {
    if ((a.get(l) || 0) > 0) a.set(l, a.get(l) - 1);
    else added.push(l);
  }
  for (const l of before) {
    if ((bb.get(l) || 0) > 0) bb.set(l, bb.get(l) - 1);
    else removed.push(l);
  }
  const always = lines.filter((l) => HEADER.test(l) || /\b(alert|status)\b/.test(l)).slice(0, 12);
  if (!added.length && !removed.length)
    return `${head} [no change since your last look; snap(page, 'main', 6000, { full: true }) for a bounded view]${
      always.length ? '\n' + always.join('\n') : ''
    }`;
  const changed = added.length + removed.length;
  const body = [
    ...always.filter((l) => !added.includes(l)),
    ...added.map((l) => `+ ${l}`),
    ...removed.map((l) => `- ${l}`),
  ].join('\n');
  if (changed > 0.6 * Math.max(lines.length, 1) || body.length > max * 2)
    return `${head} [full view: most of the page changed]\n${next.text}`;
  return `${head} [changes since your last look; snap(page, 'main', 6000, { full: true }) for a bounded view]\n${
    body.length > max ? body.slice(0, max) + '\n…(more changes: ask for the full view)' : body
  }`;
}

/** A stable hash of what a result showed, ignoring the toast line and timings: "did the screen change?". */
export function fingerprint(text) {
  const t = String(text || '')
    .replace(/\[messages that appeared[^\]]*\]/g, '')
    .replace(/\d+(\.\d+)? ?s\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return crypto.createHash('sha1').update(t).digest('hex').slice(0, 16);
}
