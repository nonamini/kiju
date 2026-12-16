import { expect, test } from '@playwright/test';

const CORE_ROUTES = ['/', '/studio', '/library', '/players', '/stats'];

for (const route of CORE_ROUTES) {
  test(`smoke: ${route} renders without uncaught page errors`, async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.goto(route, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#root')).toBeVisible();
    await expect(page.locator('#root')).not.toBeEmpty({ timeout: 15_000 });
    expect(pageErrors).toEqual([]);
  });
}
