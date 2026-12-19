// Renders assets/social-preview.png (1280x640) from assets/social-preview.html with Playwright's Chromium.
import { chromium } from 'playwright';

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 640 } });
  await page.goto(new URL('../assets/social-preview.html', import.meta.url).href);
  await page.screenshot({ path: new URL('../assets/social-preview.png', import.meta.url).pathname });
} finally {
  await browser.close();
}
