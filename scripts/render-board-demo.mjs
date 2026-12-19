// Renders assets/board.png, assets/coverage.png and assets/board.gif from the live board demo. Needs ffmpeg on the PATH for the GIF.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { startDemo } from '../examples/board-demo.mjs';

const assets = fileURLToPath(new URL('../assets/', import.meta.url));
const frames = mkdtempSync(join(tmpdir(), 'board-frames-'));
const demo = await startDemo();
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 760 }, colorScheme: 'light' });
  await page.goto(demo.url);
  await page.locator('.dfk-badge[data-mode=live]').nth(2).waitFor();
  await page.waitForTimeout(6000);
  for (let i = 0; i < 48; i++) {
    await page.screenshot({ path: join(frames, `f${String(i).padStart(3, '0')}.png`) });
    await page.waitForTimeout(90);
  }
  await page.screenshot({ path: assets + 'board.png', fullPage: true });
  await page.locator('section:has(#coverage)').screenshot({ path: assets + 'coverage.png' });
  try {
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '7', '-i', join(frames, 'f%03d.png'), '-vf', 'scale=900:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=bayer:bayer_scale=4', assets + 'board.gif']);
  } catch {
    console.error('ffmpeg is not available: wrote board.png only');
  }
} finally {
  await browser.close();
  await demo.stop();
  rmSync(frames, { recursive: true, force: true });
}
