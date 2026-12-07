// The guides shell in a browser: app-ui's router with app-wiki's screens over the guides Worker (e2e/server.mjs).
// Back/scroll tests tap the bar's Back in place and open links with el.click(): Playwright's click scrolls its target
// into view first, which would hide a lost scroll.
import { test, expect } from '@playwright/test';

const PROBLEMS = [];
test.beforeEach(async ({ page, request }) => {
  page.setDefaultTimeout(10_000);
  await request.get('/~reset');
  PROBLEMS.length = 0;
  page.on('console', (m) => { if (m.type() === 'error' && /Content Security Policy|Refused to/i.test(m.text())) PROBLEMS.push(m.text()); });
  page.on('pageerror', (e) => PROBLEMS.push(`pageerror: ${e.message}`));
});
test.afterEach(() => { expect(PROBLEMS, 'no CSP violations or page errors').toEqual([]); });

// Signed in through the fake sign-in site, which sets the session cookie as ntf-id would.
const signIn = (page, who = 'consultant') => page.request.get(`/~id/in?as=${who}&return=/`, { maxRedirects: 0 });
const top = (page) => page.locator('#main > .ui-screen.is-top');
const screens = (page) => page.locator('#main > .ui-screen');
// a link tapped where it is (no scroll first)
const tap = (page, sel) => page.evaluate((s) => document.querySelector(`#main > .ui-screen.is-top ${s}`).click(), sel);
const barBack = (page) => page.evaluate(() => document.getElementById('bar-back').click());
const scrollTo = async (page, y) => {
  await page.evaluate((v) => window.scrollTo(0, v), y);
  await page.waitForTimeout(300); // the router keeps the scroll a little after it stops
};
const scrollY = (page) => page.evaluate(() => Math.round(window.scrollY));
// the push or pop slide is over (app-ui rc.149 loses the screen if Forward comes mid-slide: reported for app-ui)
const settled = (page) => expect(page.locator('#main > .ui-screen.is-leaving, #main > .ui-screen.is-entering, #main > .ui-screen.is-under')).toHaveCount(0);
// a mark on the window: still there = no page load happened in between
const mark = (page) => page.evaluate(() => { window.__same = 'yes'; });
const same = (page) => page.evaluate(() => window.__same === 'yes');

test('the shell starts on the server-drawn page and opens the next guide as a screen, no page load', async ({ page }) => {
  await page.goto('/');
  await expect(top(page)).toContainText('Leave and call requests');
  await mark(page);
  await tap(page, 'a[href="/leave-and-call"]');
  await expect(top(page)).toContainText('Line 6 of part 12');
  expect(await same(page), 'same document: the router drew the screen').toBe(true);
  await expect(page).toHaveTitle('Leave and call requests · NTF guides');
  await expect(page.locator('#bar-back')).toHaveText('Guides');
  await expect(screens(page)).toHaveCount(2);
});

test('Back from a guide returns to the home page where it was scrolled, and drops the guide\'s screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 300 });
  await page.goto('/');
  await scrollTo(page, 120);
  const at = await scrollY(page);
  expect(at).toBeGreaterThan(50);
  await mark(page);
  await tap(page, 'a[href="/leave-and-call"]');
  await expect(top(page)).toContainText('Line 6 of part 12');
  expect(await scrollY(page), 'a guide opened by a link starts at the top').toBe(0);
  await scrollTo(page, 900);
  await barBack(page);
  await expect(page).toHaveURL(/\/$/);
  await expect.poll(() => scrollY(page)).toBe(at);
  expect(await same(page)).toBe(true);
  await expect(screens(page)).toHaveCount(1);
  await expect(page.locator('#bar-back')).toHaveText('anantf.com');
});

test('Back from history returns to the long guide where it was scrolled; Forward opens history again', async ({ page }) => {
  await signIn(page);
  await page.goto('/leave-and-call');
  await scrollTo(page, 1500);
  await tap(page, 'a[href="/leave-and-call/history"]');
  await expect(top(page)).toContainText('History');
  await barBack(page);
  await expect(page).toHaveURL(/\/leave-and-call$/);
  await expect.poll(() => scrollY(page)).toBe(1500);
  await settled(page);
  await page.goForward();
  await expect(page).toHaveURL(/\/leave-and-call\/history$/);
  await expect(top(page)).toContainText('History');
});

test('a reload keeps the scroll of the screen under it: Back after a reload lands where it was', async ({ page }) => {
  await signIn(page);
  await page.goto('/leave-and-call');
  await scrollTo(page, 1500);
  await tap(page, 'a[href="/leave-and-call/history"]');
  await expect(top(page)).toContainText('History');
  await page.reload();
  await expect(top(page)).toContainText('History');
  await barBack(page);
  await expect(top(page)).toContainText('Line 6 of part 12');
  await expect.poll(() => scrollY(page)).toBe(1500);
});

test('a cold deep link walks up its trail with Back: version, history, guide, home', async ({ page }) => {
  await signIn(page);
  await page.goto('/leave-and-call/history');
  const href = await page.locator('#main a[href*="/rev/"]').first().getAttribute('href');
  await page.goto(href);
  await expect(page.locator('#bar-back')).toHaveText('History');
  await barBack(page);
  await expect(page).toHaveURL(/\/leave-and-call\/history$/);
  await barBack(page);
  await expect(page).toHaveURL(/\/leave-and-call$/);
  await barBack(page);
  await expect(page).toHaveURL(/\/$/);
});

test('Save lands on the guide with the new text, in the same document', async ({ page }) => {
  await signIn(page);
  await page.goto('/baby-mo');
  await mark(page);
  await tap(page, 'a[href^="/baby-mo/edit"]');
  await expect(top(page).locator('textarea')).toBeVisible();
  await expect(page.locator('#bar-back'), 'Back is named after the guide underneath').toHaveText('Baby MO');
  await top(page).locator('textarea').fill('## First\n\nNew made-up text.');
  await top(page).locator('button[value="save"]').click();
  await expect(top(page)).toContainText('Saved.');
  await expect(top(page)).toContainText('New made-up text.');
  await expect(page).toHaveURL(/\/baby-mo(#[a-z0-9-]*)?$/);
  expect(await same(page)).toBe(true);
});

test('a locked guide sends a signed-out reader to its padlock page, showing none of its text', async ({ page }) => {
  await page.goto('/');
  await tap(page, 'a[href="/resident"]');
  await expect(page).toHaveURL(/\/resident$/);
  await expect(page.locator('#main')).toContainText('Sign in with Google');
  expect(await page.content()).not.toContain('ZQXLOCKEDTEXT');
});

test('locked guide, then Sign out, then Back: none of its text shows', async ({ page }) => {
  await signIn(page, 'resident');
  await page.goto('/');
  await tap(page, 'a[href="/resident"]');
  await expect(top(page)).toContainText('ZQXLOCKEDTEXT');
  await page.evaluate(() => document.getElementById('bar-account').click());
  await expect(page.locator('#bar-account')).toHaveText('Sign in');
  expect(await page.content()).not.toContain('ZQXLOCKEDTEXT');
  // Back through every entry: the signed-out page's own trail (home), then the entries of the signed-in visit
  // (the guide, home). None may show the text: each is drawn again by the server for nobody signed in.
  const seen = [];
  for (let i = 0; i < 3; i++) {
    await page.goBack();
    await page.waitForLoadState('load');
    await page.waitForTimeout(400);
    seen.push(new URL(page.url()).pathname);
    expect(await page.content(), `after Back ${i + 1} at ${page.url()}`).not.toContain('ZQXLOCKEDTEXT');
  }
  expect(seen, 'Back reached the signed-in visit\'s guide entry').toContain('/resident');
});
