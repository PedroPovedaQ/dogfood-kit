import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLocator } from '../src/worker-browser.mjs';

// A fake page: every locator method returns itself, so only buildLocator's own checks run.
const fake = new Proxy({}, { get: (t, k) => (k === 'then' ? undefined : () => fake) });

test('a null name or text says which option was empty, never a Playwright internals error (F476)', () => {
  assert.throws(() => buildLocator(fake, [{ m: 'getByRole', a: ['option', { name: null }] }]), /getByRole\(\.\.\.\) option name must be a string or a RegExp, got null/);
  assert.throws(() => buildLocator(fake, [{ m: 'getByText', a: [null] }]), /getByText\(\) needs a string or a RegExp first, got null/);
  assert.throws(() => buildLocator(fake, [{ m: 'locator', a: ['li'] }, { m: 'filter', a: [{ hasText: undefined }] }]), /filter\(\.\.\.\) option hasText must be a string or a RegExp, got undefined/);
  assert.throws(() => buildLocator(fake, [{ m: 'getByRole', a: [undefined] }]), /getByRole\(\) needs a string or a RegExp first/);
});

test('strings, RegExps and other options still build', () => {
  assert.equal(buildLocator(fake, [{ m: 'getByRole', a: ['button', { name: 'Assign', exact: true }] }]), fake);
  assert.equal(buildLocator(fake, [{ m: 'getByRole', a: ['option', { name: { __re: '^Helen', flags: 'i' } }] }]), fake);
  assert.equal(buildLocator(fake, [{ m: 'locator', a: ['li'] }, { m: 'nth', a: [2] }]), fake);
  assert.equal(buildLocator(fake, [{ m: 'getByRole', a: ['row'] }]), fake);
});
