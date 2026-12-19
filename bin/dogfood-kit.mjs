#!/usr/bin/env node
// dogfood-kit init: copy the starter config and the Claude Code skill into a project. Never overwrites.
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

const help = `dogfood-kit ${version}

Usage
  dogfood-kit init [dir]   Add dogfood.config.mjs and .claude/skills/dogfood/SKILL.md to a project
  dogfood-kit --version
  dogfood-kit --help

Existing files are never overwritten.
Docs: https://github.com/PedroPovedaQ/dogfood-kit#readme`;

const [command, target = '.'] = process.argv.slice(2);

if (command === '--version' || command === '-v') {
  console.log(version);
} else if (command === 'init') {
  const dir = resolve(target);
  const files = [
    ['templates/dogfood.config.mjs', 'dogfood.config.mjs'],
    ['templates/SKILL.md', '.claude/skills/dogfood/SKILL.md'],
  ];
  for (const [from, to] of files) {
    const dest = join(dir, to);
    const shown = relative(process.cwd(), dest) || to;
    if (existsSync(dest)) {
      console.log(`kept     ${shown} (already exists)`);
      continue;
    }
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(join(root, from), dest);
    console.log(`created  ${shown}`);
  }
  console.log(`
Next steps
  1. Fill in dogfood.config.mjs: how to sign in, which controls a worker may use, how to read your KPIs.
  2. Replace the [bracketed] commands in .claude/skills/dogfood/SKILL.md with your own.
  3. Point it at a local production build with a disposable database. Never a shared one.`);
} else if (!command || command === '--help' || command === '-h') {
  console.log(help);
} else {
  console.error(`Unknown command: ${command}\n\n${help}`);
  process.exitCode = 1;
}
