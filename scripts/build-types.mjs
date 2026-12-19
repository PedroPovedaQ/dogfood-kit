// Regenerates types/ from the JSDoc in src/. The output is committed so installs from git need no build step.
import { rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
rmSync(root + 'types', { recursive: true, force: true });
execFileSync('pnpm', ['exec', 'tsc', '-p', 'tsconfig.json'], { cwd: root, stdio: 'inherit' });
