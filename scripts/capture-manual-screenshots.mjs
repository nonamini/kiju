import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const OUT_DIR = resolve('public/about/manual/images');
mkdirSync(OUT_DIR, { recursive: true });

const ROUTES = [
  { file: '01-home.png', path: '/' },
  { file: '02-studio.png', path: '/studio?new=true' },
  { file: '03-dual-studio.png', path: '/dual-studio' },
  { file: '04-library.png', path: '/library' },
  { file: '05-tree.png', path: '/tree' },
  { file: '06-tactics.png', path: '/tactics' },
  { file: '07-stats.png', path: '/stats' },
  { file: '08-players.png', path: '/players' },
];

const preview = spawn(
  process.execPath,
  ['node_modules/vite/bin/vite.js', 'preview', '--port', '4173', '--strictPort'],
  { stdio: 'ignore' }
);

for (let i = 0; i < 30; i++) {
  try {
    const res = await fetch('http://localhost:4173/');
    if (res.ok) break;
  } catch {
    // wait
  }
  await new Promise((r) => setTimeout(r, 500));
}

try {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  await context.addInitScript(() => {
    localStorage.setItem('joseki_tree_onboarding_wizard_v1', 'done');
  });
  const page = await context.newPage();

  for (const route of ROUTES) {
    await page.goto(`http://localhost:4173${route.path}`, {
      waitUntil: 'networkidle',
      timeout: 30000,
    });
    await page.waitForTimeout(800);
    await page.screenshot({ path: resolve(OUT_DIR, route.file) });
    console.log(`Captured ${route.file}`);
  }

  await browser.close();
} finally {
  preview.kill();
}
