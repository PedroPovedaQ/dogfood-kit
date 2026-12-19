import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanTimeline, summaryBullets, timeline } from 'dogfood-kit';

const events = [
  { at: '2026-03-02T15:05:00Z', actor: 'Dana', role: 'billing', verb: 'invoiced', record: { label: 'INV-7', href: '/invoices/7' }, number: '$1,250', kind: 'billing' },
  { at: '2026-03-02T15:40:00Z', actor: 'Lee', role: 'support', verb: 'replied to', record: 'thread 4', kind: 'mail', detail: 'A long reply.' },
  { at: '2026-03-02T16:10:00Z', actor: 'Dana', role: 'billing', verb: 'recorded a payment on', record: { label: 'INV-7', href: 'javascript:alert(1)' }, number: 1250, kind: 'billing' },
  { at: 'not a date', actor: 'Ghost', verb: 'did nothing' },
];

test('events are grouped by hour in the chosen zone, newest group first, with short entries', () => {
  const t = timeline(events, { timeZone: 'America/Chicago', counters: [{ id: 'paid', label: 'Payments', value: 1 }] });
  assert.equal(t.period, 'hour');
  assert.deepEqual(t.groups.map((g) => g.id), ['2026-03-02T10', '2026-03-02T09']);
  assert.match(t.groups[0].label, /Mar 2.*10/);
  const [first, second] = t.groups[1].entries;
  assert.deepEqual(
    { time: first.time, actor: first.actor, initial: first.initial, verb: first.verb, record: first.record, number: first.number },
    { time: '9:05 AM', actor: 'Dana', initial: 'D', verb: 'invoiced', record: { label: 'INV-7', href: '/invoices/7' }, number: '$1,250' }
  );
  assert.equal(second.record.href, null);
  assert.equal(second.detail, 'A long reply.');
  assert.equal(t.groups[0].entries[0].record.href, null, 'a script link is dropped');
  assert.deepEqual(t.actors, [{ name: 'Dana', role: 'billing', count: 2 }, { name: 'Lee', role: 'support', count: 1 }]);
  assert.deepEqual(t.kinds, [{ id: 'billing', count: 2 }, { id: 'mail', count: 1 }]);
  assert.deepEqual(t.counters, [{ id: 'paid', label: 'Payments', value: '1' }]);
  assert.equal(t.total, 3);
});

test('a day period makes one group per company day', () => {
  const t = timeline(events, { period: 'day', timeZone: 'Asia/Tokyo' });
  assert.deepEqual(t.groups.map((g) => [g.id, g.count]), [['2026-03-03', 3]]);
});

test('a summary is at most three bullets, never a paragraph', () => {
  const story = 'Dana invoiced seven orders. Lee answered the queue! Two payments came in. Nobody touched refunds. More happened.';
  assert.deepEqual(summaryBullets(story), ['Dana invoiced seven orders.', 'Lee answered the queue!', 'Two payments came in.']);
  assert.deepEqual(summaryBullets('- one\n- two\n3. three\n- four'), ['one', 'two', 'three']);
  assert.equal(summaryBullets('x'.repeat(500))[0].length, 160);
  assert.equal(timeline(events, { summary: story }).summary.length, 3);
});

test('the board contract keeps only timeline fields', () => {
  const t = timeline(events, { summary: ['a', 'b', 'c'] });
  t.secret = 'canary';
  t.groups[0].entries[0].answerKey = 'canary';
  t.summary.push('d', 'e');
  const clean = cleanTimeline(JSON.parse(JSON.stringify(t)));
  assert.ok(!JSON.stringify(clean).includes('canary'));
  assert.equal(clean.summary.length, 3);
  assert.equal(cleanTimeline('text'), null);
});
