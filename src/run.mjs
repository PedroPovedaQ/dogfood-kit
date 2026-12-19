import {
  appendFileSync,
  chmodSync,
  constants,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { save as saveNotebook } from './notebook.mjs';
import { identifier, validateFinding } from './evidence.mjs';

const transitions = {
  plan: ['wave'],
  wave: ['triage'],
  triage: ['fix', 'verify', 'audit'],
  fix: ['redeploy'],
  redeploy: ['verify'],
  verify: ['triage', 'audit'],
  audit: ['triage', 'wave', 'closed'],
  closed: [],
};

/**
 * @typedef {'plan'|'wave'|'triage'|'fix'|'redeploy'|'verify'|'audit'|'closed'} Phase
 * @typedef {{ identity: string, steps: number, status?: string, action?: string }} WorkerStatus
 * @typedef {object} Run
 * @property {string} dir Absolute path of the private run folder (mode 0700).
 * @property {Phase} phase The current phase.
 * @property {(next: Phase) => void} advance Move to the next phase. Throws on an invalid transition.
 * @property {(type: string, data: Record<string, any>) => void} event Append a row to `events.jsonl`.
 * @property {(row: import('./evidence.mjs').Finding) => void} finding Validate and append a finding revision.
 * @property {(name: string, value: string) => void} secret Write a new private 0600 file. Never overwrites.
 * @property {(narrative: string) => { phase: Phase, workers: WorkerStatus[], narrative: string }} snapshot A curated view for the board.
 * @property {(scope: string[]) => { read(): string[], save(items: string[]): void }} notebook Up to six pending record handles per scope.
 */

/**
 * Create a private run folder under an existing directory that is outside every git checkout.
 * @param {string} parent An existing directory, e.g. `os.homedir()` or `os.tmpdir()`.
 * @returns {Run}
 */
export function createRun(parent) {
  const root = realpathSync(parent);
  for (let path = root; ; path = dirname(path)) {
    if (existsSync(join(path, '.git'))) throw new Error('run inside checkout');
    if (path === dirname(path)) break;
  }
  const dir = mkdtempSync(join(root, 'run-'));
  chmodSync(dir, 0o700);
  for (const part of ['private', 'notebooks', 'plan', 'reports']) mkdirSync(join(dir, part), { mode: 0o700 });
  const append = (file, row) =>
    appendFileSync(join(dir, file), JSON.stringify(row) + '\n', {
      mode: 0o600,
      flag: constants.O_APPEND | constants.O_WRONLY | constants.O_CREAT | constants.O_NOFOLLOW,
    });
  const workers = new Map();
  function event(type, data) {
    append('events.jsonl', {
      at: new Date().toISOString(),
      type: identifier(type),
      data,
    });
    if (['start', 'step', 'stop'].includes(type)) {
      const { identity } = data;
      const worker = workers.get(identity) ?? { identity, steps: 0 };
      if (type === 'start') workers.set(identity, { identity, steps: 0, status: 'working' });
      else if (type === 'step')
        workers.set(identity, {
          ...worker,
          action: data.action,
          steps: worker.steps + 1,
        });
      else workers.set(identity, { ...worker, status: data.reason });
    }
  }
  let phase = 'plan';
  event('phase', { phase });
  return {
    dir,
    event,
    snapshot(narrative) {
      return {
        phase,
        workers: structuredClone([...workers.values()]),
        narrative,
      };
    },
    get phase() {
      return phase;
    },
    advance(next) {
      if (!transitions[phase].includes(next)) throw new Error('invalid phase change');
      event('phase', { phase: next });
      phase = next;
    },
    secret(name, value) {
      writeFileSync(join(dir, 'private', identifier(name)), value, {
        flag: 'wx',
        mode: 0o600,
      });
    },
    finding(row) {
      append('findings.jsonl', {
        ...validateFinding(row),
        at: new Date().toISOString(),
      });
    },
    notebook(scope) {
      function checked(items) {
        if (!Array.isArray(items) || items.length > 6) throw Error('invalid notebook');
        return items.map(identifier);
      }
      const path = join(dir, 'notebooks', scope.map(identifier).join('.') + '.json');
      return {
        read() {
          if (!existsSync(path)) return [];
          const raw = readFileSync(path, {
            flag: constants.O_RDONLY | constants.O_NOFOLLOW,
            encoding: 'utf8',
          });
          return checked(JSON.parse(raw));
        },
        save(items) {
          saveNotebook(path, checked(items));
        },
      };
    },
  };
}
