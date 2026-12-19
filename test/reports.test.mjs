import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync, rmSync, statSync } from 'node:fs';
import {
  createReports,
  createRun,
  reportBugTool,
  routing,
  runPersona,
  shift,
  similarity,
  startStub,
  toolCall,
  validateFinding,
} from 'dogfood-kit';

function fresh(t) {
  const run = createRun(tmpdir());
  t.after(() => rmSync(run.dir, { force: true, recursive: true }));
  return run;
}
const refund = {
  title: 'Refund button fails with a 403',
  page: 'http://127.0.0.1:3000/orders/42',
  steps: ['Open order 42', 'Click Refund'],
  expected: 'The refund is saved',
  actual: 'A red toast says the refund is not allowed',
  error: 'HTTP 403 REFUND_NOT_ALLOWED',
  severity: 'high',
};

test('a report gets an id, a look-alike joins it, and triage comes back to every reporter', (t) => {
  const run = fresh(t);
  const findings = [];
  let clock = Date.parse('2026-03-02T10:00:00Z');
  const reports = createReports({
    file: join(run.dir, 'private', 'bug-reports.jsonl'),
    startAt: 171,
    now: () => new Date((clock += 1000)),
    redact: (s) => s.replaceAll('hunter2', '[redacted]'),
    fields: (input) => ({ order: input.order, nested: { no: 1 }, 'bad key!': 'x' }),
    onFinding: (finding) => findings.push(validateFinding(finding)),
  });

  const first = reports.report('dana', { ...refund, order: 'order 42', actual: refund.actual + ' (password hunter2)' }, {
    role: 'billing',
    actions: ['one', 'two', 'three', 'four', 'five', 'open order -> ok', 'click Refund -> ERROR'],
    errors: ['POST /api/orders/:id/refund 403'],
    screenshot: 'dana/refund.png',
  });
  assert.equal(first.id, 'F171');
  assert.equal(first.duplicate, false);
  assert.match(first.message, /Reported as F171/);

  const again = reports.report('lee', {
    title: 'Refund is refused: 403',
    page: '/orders/77',
    actual: 'Toast: refund not allowed',
    error: 'HTTP 403 REFUND_NOT_ALLOWED',
  });
  assert.deepEqual([again.id, again.duplicate], ['F171', true]);
  assert.match(again.message, /Looks like F171 .* added your evidence/);

  const other = reports.report('lee', { title: 'Invoice total ignores the discount', actual: 'Total shows 100 instead of 90', page: '/invoices/9' });
  assert.deepEqual([other.id, other.duplicate], ['F172', false]);

  const [row] = reports.list();
  assert.deepEqual(row.reporters, ['dana', 'lee']);
  assert.equal(row.reports, 2);
  assert.deepEqual(row.fields, { order: 'order 42' }, 'only scalar project fields with plain names are kept');
  assert.equal(row.evidence[0].actions.length, 5, 'the last five actions');
  assert.equal(row.evidence[0].screenshot, 'dana/refund.png');
  assert.ok(!readFileSync(reports.file, 'utf8').includes('hunter2'));
  assert.equal(statSync(reports.file).mode & 0o777, 0o600);
  assert.deepEqual(findings.map((f) => [f.id, f.identity, f.type]), [['F171', 'dana', 'problem'], ['F172', 'lee', 'problem']]);

  assert.match(reports.statusFor('dana').text, /F171 you reported .*: received, not triaged yet/);
  assert.equal(reports.statusFor('dana', { unseenOnly: true }).lines.length, 0, 'nothing new until it is triaged');

  assert.throws(() => reports.triage('F171', { status: 'wontfix' }));
  assert.throws(() => reports.triage('F999', { status: 'fixed' }));
  reports.triage('F171', { status: 'fixed', ref: '#294', note: 'Refunds were missing a permission' });
  for (const who of ['dana', 'lee']) {
    const news = reports.statusFor(who, { unseenOnly: true, mark: true });
    assert.match(news.lines[0], /^F171 you reported \(Refund button fails with a 403\): fixed in #294, recheck it\./);
    assert.equal(reports.statusFor(who, { unseenOnly: true }).lines.length, 0, 'told once');
  }
  reports.triage('F172', { status: 'not_a_bug', note: 'The discount applies at checkout' });
  assert.match(reports.statusFor('lee').text, /F172 .*: not a bug\. Note: The discount applies at checkout/);

  // A fixed report is closed: the same symptom later is a new report that names its predecessor.
  const regression = reports.report('dana', refund);
  assert.deepEqual([regression.id, regression.duplicate, regression.related], ['F173', false, 'F171']);
  assert.match(regression.message, /resembles F171, which was closed as fixed \(#294\)/);
  assert.throws(() => reports.report('dana', { title: 'no detail' }));
  assert.throws(() => reports.report('../x', refund));
});

test('similarity looks at words, the page and the exact error', () => {
  assert.ok(similarity(refund, { ...refund, title: 'Refund fails 403' }) >= 0.8);
  assert.ok(similarity(refund, { title: 'Logo is blurry', actual: 'The header image is pixelated', page: '/' }) < 0.2);
  // Page + symptom, never shared words alone: a dialog that will not open is not a typo in a notification title.
  const typo = { title: 'DOCUMENT_NEEDS_REVIEW title says "1 document need review"', actual: 'The notification title reads 1 document need review', page: '/notifications' };
  const dialog = { title: 'Document Imports "Review" button on a needs-review row does not open the review dialog', actual: 'The document needs review but the Review click never opens the review dialog', page: '/accounting/document-imports' };
  assert.ok(similarity(typo, dialog) < 0.4);
  assert.ok(similarity(dialog, { ...dialog, page: '/accounting/document-imports/152', title: 'Review dialog does not open from a needs-review row' }) >= 0.55, 'a screen inside the same page');
  assert.ok(similarity({ ...dialog, page: '/trucks/8' }, dialog) < 0.4, 'the same words on another page');
  assert.ok(similarity({ ...dialog, page: '' }, dialog) < 0.4, 'a report without a page is not joined on words');
  assert.equal(similarity({ ...typo, error: 'HTTP 403 REFUND_NOT_ALLOWED' }, { ...dialog, error: 'HTTP 403 REFUND_NOT_ALLOWED' }), 0.8, 'the same exact error still joins');
  assert.equal(reportBugTool({ order: { type: 'string' } }).function.parameters.properties.order.type, 'string');
});

test('the tool loop files a report with the runner’s evidence and tells the worker what became of old ones', async (t) => {
  const run = fresh(t);
  const home = run.dir;
  const reports = createReports({ file: join(home, 'private', 'bug-reports.jsonl') });
  reports.report('lee', { title: 'Search box loses focus', actual: 'Typing stops after one letter', page: '/search' });
  reports.triage('F1', { status: 'fixed', ref: 'build 12' });
  const stub = await startStub({
    script: (_, n) =>
      n === 1
        ? { message: { tool_calls: [toolCall('browser', { why: 'refund order 42', code: 'click()' })] } }
        : n === 2
        ? { message: { tool_calls: [toolCall('report_bug', refund), toolCall('report_bug', { title: 'x' })] } }
        : { status: 402 },
  });
  t.after(stub.close);
  const calls = [];
  const meta = await runPersona({
    persona: 'lee',
    home,
    wave: 'w1',
    session: 's1',
    budgetCalls: 5,
    reports,
    hooks: {
      mode: 'persona',
      role: 'billing',
      extraTools: [],
      systemPrompt: () => 'You are Lee.',
      firstMessage: () => 'Start.',
      beforeTurn: () => ({ tools: true, push: [] }),
      localReport: () => '## Report\nstopped',
      bugEvidence: () => ({ errors: ['POST /api/orders/:id/refund 403'] }),
    },
    provider: routing.chatProvider({ name: 'gateway', key: 'stub-key', model: 'stub', baseUrl: 'http://127.0.0.1:' + stub.port + '/gw' }),
    daemon: async (persona, code, context) => {
      calls.push(context);
      return 'ERROR: HTTP 403 REFUND_NOT_ALLOWED\nmore';
    },
  });
  assert.equal(meta.stop_reason, 'credit');
  assert.deepEqual(calls, [{ why: 'refund order 42' }], 'the daemon is told why, for the live caption');
  const [first, second, third] = stub.requests.map((r) => r.body);
  assert.ok(first.tools.some((tool) => tool.function.name === 'report_bug'));
  assert.match(first.messages[1].content, /Start\.\n\nYour bug reports:\n- F1 you reported \(Search box loses focus\): fixed in build 12, recheck it\./);
  const results = third.messages.filter((m) => m.role === 'tool').map((m) => m.content);
  assert.deepEqual(JSON.parse(results[1]).id, 'F2');
  assert.match(results[2], /^Not filed: a bug report needs/);
  const filed = reports.get('F2');
  assert.equal(filed.reporter, 'lee');
  assert.match(filed.evidence[0].actions[0], /^refund order 42 -> ERROR: HTTP 403/);
  assert.deepEqual(filed.evidence[0].errors, ['ERROR: HTTP 403 REFUND_NOT_ALLOWED', 'POST /api/orders/:id/refund 403']);
  assert.equal(filed.evidence[0].role, 'billing');
  assert.equal(second.messages.filter((m) => /Your bug reports/.test(String(m.content))).length, 1, 'old news is not repeated');
});

test('a triage made during the shift reaches the worker on its next turn', async (t) => {
  const run = fresh(t);
  const reports = createReports({ file: join(run.dir, 'private', 'bug-reports.jsonl') });
  const stub = await startStub({
    script: (_, n) => {
      if (n === 1) return { message: { tool_calls: [toolCall('report_bug', refund)] } };
      if (n === 2) {
        reports.triage('F1', { status: 'env', note: 'The payment sink was down' });
        return { message: { tool_calls: [toolCall('browser', { why: 'look', code: 'x' })] } };
      }
      return { status: 402 };
    },
  });
  t.after(stub.close);
  await runPersona({
    persona: 'dana',
    home: run.dir,
    wave: 'w1',
    session: 's1',
    budgetCalls: 5,
    reports,
    hooks: { mode: 'persona', extraTools: [], systemPrompt: () => 'x', firstMessage: () => 'Start.', beforeTurn: () => null, localReport: () => 'r' },
    provider: routing.chatProvider({ name: 'gateway', key: 'stub-key', model: 'stub', baseUrl: 'http://127.0.0.1:' + stub.port + '/gw' }),
    daemon: async () => 'ok',
  });
  const last = stub.requests[2].body.messages.at(-1).content;
  assert.match(last, /^\[runner\] Your bug reports:\n- F1 you reported .*: an environment problem, not the app\. Do not report it again\. Note: The payment sink was down/);
});

test('the JSON worker can report a bug and starts its next shift with the verdict', async (t) => {
  const run = fresh(t);
  run.advance('wave');
  const reports = createReports({ file: join(run.dir, 'private', 'bug-reports.jsonl'), onFinding: run.finding });
  const job = { identity: 'lee', role: 'staff', goals: ['finish'], kpis: [] };
  const actions = () => ({
    identity: 'lee',
    menu: [{ name: 'save' }],
    execute: () => ({ error: 'HTTP 403' }),
    close() {},
  });
  const prompts = [];
  const script = (answers) => ({
    ask: (system, messages) => {
      prompts.push({ system, messages });
      return JSON.stringify(answers.shift() ?? { action: 'done' });
    },
  });
  const report = { action: 'report_bug', title: 'Save is offered and refused', actual: 'HTTP 403 after clicking Save', error: 'HTTP 403' };
  const options = { run, job, tiles: [], arm: 'A', tenant: 'local', reports };
  assert.equal((await shift({ ...options, actions: actions(), chat: script([{ action: 'save' }, report]) })).reason, 'done');
  const [filed] = reports.list();
  assert.equal(filed.id, 'F1');
  assert.deepEqual(filed.evidence[0].actions, ['save -> HTTP 403']);
  assert.match(prompts[0].system, /report_bug/);
  assert.match(prompts.at(-1).messages.at(-1).content, /"report":"F1"/);
  assert.match(readFileSync(join(run.dir, 'findings.jsonl'), 'utf8'), /"id":"F1"/);

  reports.triage('F1', { status: 'confirmed' });
  prompts.length = 0;
  await shift({ ...options, actions: actions(), chat: script([]) });
  assert.match(prompts[0].messages[0].content, /F1 you reported \(Save is offered and refused\): confirmed, not fixed yet/);
  // Without a report store nothing about bug reports reaches the prompt.
  prompts.length = 0;
  await shift({ ...options, reports: null, actions: actions(), chat: script([]) });
  assert.doesNotMatch(prompts[0].system, /report_bug/);
});

test('triage can correct a title; the reporter’s own words are kept beside it', (t) => {
  const run = fresh(t);
  const reports = createReports({ file: join(run.dir, 'private', 'bug-reports.jsonl') });
  const { id } = reports.report('dana', { title: 'Review dialog is a dead end and Save as draft returns 409', actual: 'Unrecognized document', page: '/mail?thread=185' });
  reports.triage(id, { status: 'confirmed', title: 'Review dialog for a tender PDF is a dead end: every field empty' });
  const r = reports.get(id);
  assert.equal(r.title, 'Review dialog for a tender PDF is a dead end: every field empty');
  assert.equal(r.reported_title, 'Review dialog is a dead end and Save as draft returns 409');
  assert.match(JSON.stringify(reports.statusFor('dana')), /you reported \(Review dialog for a tender PDF is a dead end: every field empty\): confirmed/);
  // A later verdict without a title keeps the corrected one.
  reports.triage(id, { status: 'fixed', ref: 'build 14' });
  assert.equal(reports.get(id).title, 'Review dialog for a tender PDF is a dead end: every field empty');
  assert.equal(reports.get(id).reported_title, 'Review dialog is a dead end and Save as draft returns 409');
});
