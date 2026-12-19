// Compiled (never run) by `pnpm typecheck`: proves the published types resolve and describe the public API.
import { tmpdir } from 'node:os';
import {
  board,
  budget,
  conversation,
  createReports,
  createRun,
  liveHub,
  timeline,
  matched,
  panel,
  scorecard,
  shift,
  survival,
  validateFinding,
  withWorld,
  notebook,
  routing,
} from 'dogfood-kit';
import { allowedUrl } from 'dogfood-kit/worker-browser';
import { startStub } from 'dogfood-kit/gateway-stub';
import type { Finding, Tile } from 'dogfood-kit';

const run = createRun(tmpdir());
const dir: string = run.dir;
run.advance('wave');
// @ts-expect-error not a phase
run.advance('lunch');

const meter = budget({ calls: 10, usd: 1 });
const calls: number = meter.usage.calls;
const chat = conversation({
  cheap: { provider: 'vercel', key: 'k', name: 'm', ceiling: 0.01 },
  meter,
  onUsage: (row) => row.usd.toFixed(2),
});
const answer: Promise<string> = chat.ask('system', []);

const tiles: Promise<Tile[]> = scorecard(() => [{ id: 'aged', label: 'Overdue', value: 2, unit: 'invoices' }]);
const finding: Finding = validateFinding({
  id: 'f1',
  identity: 'clerk',
  type: 'ui_permitted',
  mast: 'unknown',
  cause: 'unknown',
  replay: 'pending',
  symptom: 'HTTP 403',
  evidence: ['refund button'],
});

const hub = liveHub({ fps: 4 });
const watching: number = hub.watching;
const lines: string[] = timeline([{ at: new Date(), actor: 'Dana', verb: 'invoiced' }], { period: 'day' }).summary;
const bugs = createReports({ file: '/tmp/bugs.jsonl' });
const filed: { id: string; duplicate: boolean } = bugs.report('dana', { title: 't', actual: 'a' });
// @ts-expect-error not a verdict
bugs.triage(filed.id, { status: 'wontfix' });
board(() => ({}), { live: hub, reports: bugs });

const arms: { seed: number; arm: 'A' | 'B' }[] = matched([1, 2]);
const passAll: number = panel([[true, false]], 2).passAll;
const started: number = survival([{ reached: 1, reason: 'budget' }], ['claimed']).started;

const outcome = withWorld({ start() {}, stop() {}, audit: () => true }, 1, async () => 'ok');
outcome.then(({ result, audit }) => [result.toUpperCase(), audit === true]);

export { watching, lines, dir, calls, answer, tiles, finding, arms, passAll, started, board, shift, notebook, routing, allowedUrl, startStub };
