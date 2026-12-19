#!/usr/bin/env node
// dogfood-kit init: copy the starter config and the Claude Code skill into a project. Never overwrites.
// dogfood-kit coverage crawl | report: find what the app can do, and show how much of it the workers used.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

const help = `dogfood-kit ${version}

Usage
  dogfood-kit init [dir]   Add dogfood.config.mjs and .claude/skills/dogfood/SKILL.md to a project
  dogfood-kit coverage crawl [--config dogfood.config.mjs] [--out coverage-universe.json]
                           Sign in as each role, open every known route and list its controls.
                           Clicks nothing and refuses every request that is not a read.
  dogfood-kit coverage report --dir <run>/coverage [--universe coverage-universe.json] [--json]
                           Pages, controls and API endpoints used, this wave and all waves.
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
} else if (command === 'coverage') {
  const args = process.argv.slice(3);
  const flag = (name, fallback = null) => (args.includes(name) ? args[args.indexOf(name) + 1] ?? fallback : fallback);
  const { applyCrawl, coverageReport, crawlCoverage } = await import('../src/coverage.mjs');
  const readUniverse = (file) => (file && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {});
  if (args[0] === 'crawl') {
    const file = resolve(flag('--config', 'dogfood.config.mjs'));
    if (!existsSync(file)) {
      console.error(`No config at ${file}. Run "dogfood-kit init" or pass --config.`);
      process.exit(1);
    }
    const config = (await import(pathToFileURL(file).href)).default || {};
    const c = config.coverage;
    if (!c || typeof c.universe !== 'function' || !c.roles) {
      console.error('The config needs coverage: { universe(), roles, base }. See docs/coverage.md.');
      process.exit(1);
    }
    const universe = (await c.universe()) || {};
    const roles = typeof c.roles === 'function' ? await c.roles() : c.roles;
    const crawl = await crawlCoverage({
      roles,
      routes: universe.routes || [],
      base: c.base,
      bases: c.bases || {},
      readOnly: c.readOnly !== false,
      onProgress: (e) => console.log(`${e.role.padEnd(14)} ${e.route.padEnd(44)} ${e.status}`),
    });
    const out = resolve(flag('--out', c.out || 'coverage-universe.json'));
    const merged = applyCrawl(universe, crawl);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify({ ...merged, unreachable: crawl.unreachable, skipped: crawl.skipped }, null, 1));
    console.log(`\n${merged.routes.length} routes, ${merged.controls.length} controls, ${merged.api.length} API routes -> ${relative(process.cwd(), out)}`);
    if (crawl.skipped.length) console.log(`${crawl.skipped.length} routes skipped: give them an "example" address to open.`);
    process.exit(0); // the config may hold a browser open
  } else if (args[0] === 'report' && flag('--dir')) {
    const report = coverageReport({ dir: resolve(flag('--dir')), universe: readUniverse(flag('--universe')) });
    if (args.includes('--json')) console.log(JSON.stringify(report, null, 1));
    else {
      const line = (label, s) =>
        `${label.padEnd(22)} pages ${String(s.pages.pct ?? '?').padStart(3)}%  controls ${String(s.controls.pct ?? '?').padStart(3)}%  API ${String(s.api.pct ?? '?').padStart(3)}%`;
      console.log(line(`This wave (${report.wave.name})`.slice(0, 22), report.wave.overall));
      console.log(line(`All waves (${report.cumulative.waves})`, report.cumulative.overall));
      for (const [role, s] of Object.entries(report.cumulative.roles)) console.log(line('  ' + role, s));
      const untouched = report.cumulative.overall.sections.filter((x) => x.untouched).map((x) => x.section);
      if (untouched.length) console.log(`Untouched: ${untouched.join(', ')}`);
    }
  } else {
    console.error(`Usage: dogfood-kit coverage crawl | report --dir <folder>\n\n${help}`);
    process.exitCode = 1;
  }
} else if (!command || command === '--help' || command === '-h') {
  console.log(help);
} else {
  console.error(`Unknown command: ${command}\n\n${help}`);
  process.exitCode = 1;
}
