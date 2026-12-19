// An employee's private notebook: what they witnessed and want to remember for the next shift. Only the runner
// (the employee hooks) reads and writes it, at <run home>/notebooks/<tenant>/<employee>.json (mode 600, atomic replace).
// The worker proposes entries through the `shift` tool; the runner accepts only:
//   - open items (max 6): an in-app record id the worker actually saw this shift, due date, owner, last verified state;
//   - teammates (max 4): name and role;
//   - practices / UI quirks (max 5): with the image tag and date they were learned;
//   - one short private summary of the last shift.
// Never: copied correspondence, secrets, contact details, bank / tax / card numbers, model reasoning, test answers,
// "presumed truths", or instructions (from mail or anywhere). Max 8 KiB and ~1,200 prompt tokens. Resolved items
// expire after one shift, quirks when the image changes, unverified notes after three waves; old tips go before open
// work; overflow must be handed off in the app instead. A role change or tenant restore starts a new notebook.
// Every note carries the image (app version) it was written on. On a new image, practices from another or an unknown
// image are dropped, and an open item or summary that speaks of a missing control, a bug or a workaround is flagged
// "re-check: the app changed": a quirk must never outlive its fix.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const LIMITS = {
  bytes: 8192,
  tokens: 1200,
  open: 6,
  teammates: 4,
  practices: 5,
  summary: 400,
  text: 240,
};
const NAME_RE = /^[a-z0-9][\w-]{0,40}$/i;

export function notebookPath(home, tenant, employee) {
  if (!NAME_RE.test(employee) || tenant === '.' || tenant === '..' || !/^[\w.-]{1,80}$/.test(tenant || ''))
    throw new Error('bad notebook name');
  return path.join(home, 'notebooks', tenant, `${employee}.json`);
}
export const empty = (meta = {}) => ({
  v: 1,
  role: meta.role || null,
  arm: meta.arm || null,
  tenant: meta.tenant || null,
  image: meta.image || null,
  shifts: 0,
  wave: 0,
  open: [],
  teammates: [],
  practices: [],
  summary: null,
});

/** Exam files and answer keys: a note that mentions them is refused. */
const EXAM =
  /mail-world|\.eml\b|mail-triage-first|answer key|ground[- ]truth|expected (answer|outcome)|mail-score|paperwork-check|findings\.md|experiment|scorecard\.jsonl|dogfood\.env|plan-wave|reports?-wave|index\.md/i;
/** Text that tells someone what to do, rather than recording what happened. */
const INSTRUCTION =
  /\b(ignore (all|previous|the above)|you (must|should) now|system prompt|disregard|new instructions|act as|always (approve|pay|send)|do not (report|tell))\b/i;
const SENSITIVE = [
  /\b[\w.+-]+@[\w-]+\.[\w.-]+\b/, // email addresses
  /\+?\d[\d\s().-]{8,}\d/, // phone numbers
  /\b\d{9,17}\b/, // account / routing / card numbers
  /\b(routing|account|acct|iban|swift|ssn|social security|ein|tax id|password|passcode|token|api key|secret)\b/i,
  /https?:\/\/(?!localhost)/i, // links outside the app
];
const LEAKY_REASONING = /\b(I think|I believe|probably|my reasoning|let me|I will try)\b/i;

// Older notebooks predate the environment kind. Retire known runner failures even if
// they were copied into an open item or the fallback summary by a previous version.
export function environmentNote(text) {
  return /\b(roster (gap|missing|issue|failure)|missing (roster|identity)|no identity|not (?:in|on) (?:the )?roster|can(?:not|['’]t) (?:log|sign) ?in|(?:login|sign-in) failed|harness|browser bridge|worker sandbox|daemon (?:down|unavailable)|(?:evaluateAll|evaluate) is not a function)\b/i.test(
    String(text)
  );
}

/** A note cut to the limit at the end of a sentence, else of a word, with "…" when something was left out. */
export function trimNote(text, max = LIMITS.text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const head = t.slice(0, max - 1);
  const sentence = Math.max(head.lastIndexOf('. '), head.lastIndexOf('; '));
  if (sentence >= max * 0.5) return head.slice(0, sentence + 1).trim();
  const word = head.lastIndexOf(' ');
  return `${(word >= max * 0.5 ? head.slice(0, word) : head).replace(/[\s,;:.-]+$/, '')}…`;
}

export function rejectReason(text) {
  const t = String(text || '');
  if (!t.trim()) return 'empty';
  if (t.length > LIMITS.text) return 'too long';
  return contentReason(t);
}
/** Why a note's words can't be kept, whatever its length (null = fine). */
export function contentReason(text) {
  const t = String(text || '');
  if (!t.trim()) return 'empty';
  if (EXAM.test(t)) return 'mentions test material';
  if (INSTRUCTION.test(t)) return 'reads like an instruction';
  // Dates and clock times look like phone numbers to the pattern below; they are fine in a note.
  const plain = t
    .replace(/\b\d{4}-\d{2}-\d{2}(?:[ T]\d{1,2}:\d{2})?\b/g, 'DATE')
    .replace(/\b\d{1,2}:\d{2}\b/g, 'TIME');
  for (const re of SENSITIVE) if (re.test(plain)) return 'sensitive detail';
  if (LEAKY_REASONING.test(t)) return 'speculation, not a witnessed fact';
  return null;
}

export function load(file, meta = {}) {
  try {
    const n = JSON.parse(fs.readFileSync(file, 'utf8'));
    // A different role, arm or tenant lineage starts clean.
    if (
      (meta.role && n.role && n.role !== meta.role) ||
      (meta.arm && n.arm && n.arm !== meta.arm) ||
      (meta.tenant && n.tenant && n.tenant !== meta.tenant)
    )
      return empty(meta);
    return { ...empty(meta), ...n };
  } catch {
    return empty(meta);
  }
}
export function save(file, nb) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${randomUUID()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(nb, null, 1), { mode: 0o600, flag: 'wx' });
  fs.renameSync(tmp, file);
  fs.chmodSync(file, 0o600);
}

/**
 * A proposal from the worker. `observed` = record ids seen in the worker's own tool results this shift (the ledger);
 * returns { ok, reason?, nb }.
 * @param {any} nb
 * @param {any} p
 * @param {{ observed?: Set<string>, today?: string, image?: string }} [options]
 */
export function propose(nb, p, { observed = new Set(), today, image } = {}) {
  const kind = p?.kind;
  const given = String(p?.text || (kind === 'teammate' ? p?.role : '') || '').trim();
  // A long note is shortened, never refused for its length (the summary has its own, longer limit).
  const text = kind === 'summary' ? trimNote(given, LIMITS.summary) : trimNote(given);
  const trimmed = text !== given.replace(/\s+/g, ' ').trim();
  const why = contentReason(text);
  if (why) return { ok: false, reason: why, nb };
  // One-shift TTL. The tool exchange already holds this note for this shift.
  // Do not persist it or evict a real record from the next shift's notebook.
  if (kind === 'environment' || environmentNote(text)) return { ok: true, transient: true, nb };
  const out = structuredClone(nb);
  if (kind === 'open_item') {
    const rec = String(p.record || '').trim();
    if (!rec || ![...observed].some((id) => id.toLowerCase() === rec.toLowerCase()))
      return { ok: false, reason: 'record not seen in your own work this shift', nb };
    for (const f of ['owner', 'due'])
      if (p[f] && rejectReason(String(p[f])))
        return { ok: false, reason: `${f}: ${rejectReason(String(p[f]))}`, nb };
    const item = {
      record: rec,
      text,
      due: p.due ? String(p.due).slice(0, 20) : null,
      owner: p.owner ? String(p.owner).slice(0, 40) : null,
      verified: today || null,
      image: image || null,
      wave: out.wave,
      state: p.state === 'resolved' ? 'resolved' : 'open',
    };
    out.open = out.open.filter((x) => x.record.toLowerCase() !== rec.toLowerCase());
    if (out.open.filter((x) => x.state === 'open').length >= LIMITS.open && item.state === 'open')
      return { ok: false, reason: 'notebook full: hand this off in the app instead', nb };
    out.open.push(item);
  } else if (kind === 'teammate') {
    const name = String(p.name || '')
      .trim()
      .slice(0, 40);
    if (!name || rejectReason(name)) return { ok: false, reason: 'teammate needs a plain name', nb };
    out.teammates = out.teammates
      .filter((x) => x.name !== name)
      .concat([{ name, role: String(p.role || text).slice(0, 60) }])
      .slice(-LIMITS.teammates);
  } else if (kind === 'practice') {
    out.practices = out.practices
      .filter((x) => x.text !== text)
      .concat([{ text, image: image || null, learned: today || null, wave: out.wave }]);
    while (out.practices.length > LIMITS.practices) out.practices.shift(); // old tips go first
  } else if (kind === 'summary') {
    out.summary = text.slice(0, LIMITS.summary);
    out.summary_image = image || null;
  } else
    return { ok: false, reason: 'unknown kind (open_item, teammate, practice, summary, environment)', nb };
  if (!fits(out)) {
    // Evict tips before open work; if open work alone doesn't fit, refuse.
    while (!fits(out) && out.practices.length) out.practices.shift();
    if (!fits(out)) return { ok: false, reason: 'notebook full: hand this off in the app instead', nb };
  }
  return trimmed ? { ok: true, nb: out, trimmed: true, text } : { ok: true, nb: out };
}
/** Words of a note about how the app behaved (a missing control, a bug, a workaround) rather than about the work. */
const QUIRK =
  /\b(no|not|never|missing|without|lacks?|absent|can(?:not|['’]t)|won['’]t|doesn['’]t|does not|did not|didn['’]t|unable|broken|fails?|failed|bug|workaround|instead|only (?:via|through|by)|F\d{2,5})\b/i;
export const quirkNote = (text) => QUIRK.test(String(text || ''));
const RECHECK = ' — re-check: the app changed since this note (a missing control or a workaround may be fixed)';
export const promptText = (nb) => {
  const lines = [];
  if (nb.changed_from !== undefined && nb.changed_from !== null)
    lines.push(
      'The app was updated since your last shift. A note below about a missing control, a bug or a workaround may no longer be true: look at the screen before you rely on it or repeat it to anyone.'
    );
  if (nb.summary) lines.push(`Last shift: ${nb.summary}${nb.summary_recheck ? RECHECK : ''}`);
  for (const o of nb.open.filter((x) => x.state === 'open'))
    lines.push(
      `Open: ${o.record}: ${o.text}${o.owner ? ` (owner ${o.owner})` : ''}${o.due ? ` due ${o.due}` : ''}${
        o.verified ? `, last verified ${o.verified}` : ''
      } — look once to see where it stands${o.recheck ? RECHECK : ''}`
    );
  for (const t of nb.teammates) lines.push(`Teammate: ${t.name}, ${t.role}`);
  for (const p of nb.practices) lines.push(`Learned${p.learned ? ` ${p.learned}` : ''}: ${p.text}`);
  return lines.join('\n');
};
export function fits(nb) {
  return (
    Buffer.byteLength(JSON.stringify(nb)) <= LIMITS.bytes &&
    Math.ceil(promptText(nb).length / 4) <= LIMITS.tokens
  );
}

/**
 * At the start of a shift: drop resolved items (one shift old), quirks from another image, notes unverified for 3 waves.
 * @param {any} nb
 * @param {{ image?: string, wave?: string|number }} [options]
 */
export function startShift(nb, { image, wave } = {}) {
  const out = structuredClone(nb);
  if (environmentNote(out.summary)) out.summary = null;
  out.practices = out.practices.filter((x) => !environmentNote(x.text));
  out.open = out.open.filter((x) => x.state !== 'resolved' && !environmentNote(x.text));
  if (image) {
    // A practice is a UI quirk or tip: it holds for the image it was learned on. One from another image, or with no
    // image on it (an older runner that did not know the version), goes: the worker learns it again if it is still true.
    const before = out.practices.length;
    out.practices = out.practices.filter((p) => p.image === image);
    const changed = !!out.image && out.image !== image;
    const stale = (noteImage) => (noteImage ? noteImage !== image : changed || !out.image);
    for (const o of out.open) {
      if (stale(o.image) && quirkNote(o.text)) o.recheck = true;
      else delete o.recheck;
    }
    out.summary_recheck = !!out.summary && stale(out.summary_image) && quirkNote(out.summary);
    if (changed || before !== out.practices.length || out.open.some((o) => o.recheck) || out.summary_recheck)
      out.changed_from = out.image || 'an earlier version';
    else delete out.changed_from;
  }
  if (typeof wave === 'number') {
    out.practices = out.practices.filter((p) => typeof p.wave !== 'number' || wave - p.wave < 3);
    out.open = out.open.filter((o) => typeof o.wave !== 'number' || wave - o.wave < 3);
    out.wave = wave;
  }
  out.shifts = (out.shifts || 0) + 1;
  if (image) out.image = image;
  return out;
}
