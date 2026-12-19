import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const bin = fileURLToPath(new URL('../bin/dogfood-kit.mjs', import.meta.url));
const cli = (...args) => execFileSync(process.execPath, [bin, ...args], { encoding: 'utf8' });

test('init scaffolds a config and a skill, and never overwrites', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dogfood-kit-init-'));
  t.after(() => rmSync(dir, { recursive: true }));
  writeFileSync(join(dir, 'dogfood.config.mjs'), '// mine\n');
  const out = cli('init', dir);
  assert.match(out, /kept .*dogfood\.config\.mjs/);
  assert.match(out, /created .*SKILL\.md/);
  assert.equal(readFileSync(join(dir, 'dogfood.config.mjs'), 'utf8'), '// mine\n');
  assert.ok(existsSync(join(dir, '.claude/skills/dogfood/SKILL.md')));
});

test('version, help and unknown commands', () => {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(cli('--version').trim(), version);
  assert.match(cli('--help'), /dogfood-kit init/);
  assert.throws(() => cli('deploy'), /Unknown command/);
});
