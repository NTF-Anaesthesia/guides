// Sign-in first, in the browser: a shared link signed out lands on the one sign-in view, and signing in returns to the
// address asked for, #heading and all. Made-up pages only.
import { test, expect, signIn, top } from './helpers.mjs';

const ID = `http://127.0.0.1:${Number(process.env.E2E_PORT || 4392)}`;

test('signed out: a deep link shows only the sign-in view, asks for no parts, and comes back after signing in', async ({ page }) => {
  const parts = [];
  page.on('request', (r) => { if (r.url().includes('/_part')) parts.push(r.url()); });
  await page.goto('/junior#part-3');
  await expect(page.locator('#signin')).toBeVisible();
  await expect(page.locator('#bar-settings, #bar-account, .guide-card')).toHaveCount(0);
  expect(await page.content()).not.toContain('ZQXLOCKEDTEXT');
  await page.waitForTimeout(500);
  expect(parts).toEqual([]);
  await page.locator('#signin').click();
  await expect(page).toHaveURL(new RegExp(`^${ID.replace(/\./g, '\\.')}|/~id/signin`));
  await page.locator('#as-resident').click();
  await expect(page).toHaveURL(/\/junior#part-3$/);
  await expect(top(page)).toContainText('ZQXLOCKEDTEXT');
});

test('the home page links the handbook above the senior resident guide', async ({ page }) => {
  await signIn(page, 'none');
  await page.goto('/');
  const hrefs = await page.locator('.guide-card h2 a').evaluateAll((a) => a.map((x) => x.getAttribute('href')));
  expect(hrefs.indexOf('https://mo.anantf.com/guide/')).toBe(hrefs.indexOf('/senior-resident') - 1);
  expect(hrefs).not.toContain('/baby-mo');
});
