// The rest of the app shell: Settings and the update prompt (app core's), the iPhone edge swipe back, Preview and a
// conflict drawn in place, and every kind of screen under the real headers with no CSP violation.
import { test, expect, signIn, top, screens, tap, barBack, scrollTo, scrollY, settled, mark, same, otherSave, inMarkdown } from './helpers.mjs';

test.beforeEach(({ page }) => inMarkdown(page));

test('Settings opens from the bar as a screen (core\'s About rows), and Back returns to the guide where it was', async ({ page }) => {
  await signIn(page);
  await page.goto('/leave-and-call');
  await scrollTo(page, 900);
  await mark(page);
  await page.evaluate(() => document.getElementById('bar-settings').click());
  await expect(page).toHaveURL(/\/settings$/);
  await expect(top(page).locator('.ui-settings')).toContainText('Version');
  await expect(top(page).locator('.ui-settings')).toContainText('Check for updates');
  await expect(top(page).locator('.ui-settings')).toContainText('About this app');
  await expect(top(page).locator('.ui-settings'), 'installable, never prompted: no install button').not.toContainText('Install');
  await expect(page).toHaveTitle('Settings · NTF guides');
  await expect(page.locator('#bar-back')).toHaveText('Leave and call requests');
  expect(await same(page), 'same document').toBe(true);
  await barBack(page);
  await expect(page).toHaveURL(/\/leave-and-call$/);
  await expect.poll(() => scrollY(page)).toBe(900);
  await expect(screens(page)).toHaveCount(1);
});

test('Settings loaded cold (a reload, a shared link) is filled in too, and Back goes to the home page', async ({ page }) => {
  await signIn(page);
  await page.goto('/settings');
  await expect(top(page).locator('.ui-settings')).toContainText('Version');
  await expect(page.locator('#bar-back')).toHaveText('Guides');
  await page.reload();
  await expect(top(page).locator('.ui-settings')).toHaveCount(1);
  await barBack(page);
  await expect(page).toHaveURL(/\/$/);
  await expect(top(page)).toContainText('Leave and call requests');
});

// The service worker answers the version; a deploy (a new sw.js) is found by "Check for updates", takes over, and the
// page reloads by itself once that loses nothing.
const version = (page) => top(page).locator('.ui-version .ui-setting-value');
test('update prompt: Settings shows the installed version; Check for updates finds a deploy and the page reloads to it', async ({ page }) => {
  await signIn(page);
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.goto('/settings');
  await expect(version(page)).toHaveText('guides-dev');
  await page.request.get('/~deploy?v=guides-2026-12-08-0123abcd');
  await mark(page);
  await top(page).locator('#ui-check-update, .ui-settings button:has-text("Check")').first().click();
  await expect.poll(() => same(page).catch(() => false), { message: 'the page reloaded to the new version' }).toBe(false);
  await expect(version(page)).toHaveText('2026-12-08 (0123abcd)');
});

test('update prompt: with unsaved text in the editor the reload waits; it happens once the text is saved', async ({ page }) => {
  // the version of the worker controlling the page, asked as app core's update/register.js asks it
  await page.addInitScript(() => {
    window.swVersion = () => new Promise((resolve) => {
      const c = navigator.serviceWorker.controller;
      if (!c) return resolve(null);
      const ch = new MessageChannel();
      ch.port1.onmessage = (e) => resolve(e.data.version);
      c.postMessage({ type: 'update:version' }, [ch.port2]);
      setTimeout(() => resolve(null), 1000);
    });
  });
  await signIn(page);
  await page.goto('/ac/edit');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await top(page).locator('textarea').fill('## First\n\nTyped while a deploy lands.');
  await mark(page);
  await page.request.get('/~deploy?v=guides-2026-12-08-0123abcd');
  // The tab comes back to the front: the check finds the new worker, which takes over, but nothing reloads.
  await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); });
  await expect.poll(() => page.evaluate(() => swVersion()), { message: 'the new worker took over' }).toBe('guides-2026-12-08-0123abcd');
  await page.waitForTimeout(1500);
  expect(await same(page), 'no reload while the box holds unsaved text').toBe(true);
  await expect(top(page).locator('textarea')).toHaveValue('## First\n\nTyped while a deploy lands.');
  await top(page).locator('button[value="save"]').click();
  await expect(top(page)).toContainText('Typed while a deploy lands.');
  // Saved: nothing to lose now; the owed reload goes ahead at the next chance (here: leaving a field).
  await page.evaluate(() => document.dispatchEvent(new FocusEvent('focusout')));
  await expect.poll(() => same(page).catch(() => false)).toBe(false);
  await expect(top(page)).toContainText('Typed while a deploy lands.');
});

test.describe('installed on an iPhone', () => {
  // app-ui's edge swipe runs where iOS gives no back swipe of its own: an app opened from the home screen.
  test.use({
    hasTouch: true, isMobile: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  });
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { get: () => true }));
  });
  // A finger from the left edge across the screen. Chromium's own touch back gesture goes back too (no flag stops it
  // here), so the test checks the app's swipe by its look halfway: the guide moved by the finger, the screen under shown.
  /** @returns the halfway look */
  async function edgeSwipe(page) {
    const cdp = await page.context().newCDPSession(page);
    const at = (x) => [{ x, y: 150, id: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(4) });
    let followed = null;
    for (let x = 20; x <= 300; x += 20) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(x) });
      await page.waitForTimeout(16);
      // halfway: the guide itself moves with the finger, the screen under it showing (the app's swipe, not the browser's)
      if (x === 160) followed = await page.evaluate(() => ({
        swiping: document.getElementById('main').classList.contains('is-swiping'),
        transform: document.querySelector('#main .ui-screen.is-top')?.style.transform ?? '',
        under: [...document.querySelectorAll('#main .ui-screen')].filter((el) => !el.hidden).length,
      }));
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    return followed;
  }
  test('the edge swipe goes back to the home page where it was scrolled, the guide following the finger', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 300 });
    await signIn(page);
    await page.goto('/');
    await scrollTo(page, 120);
    const at = await scrollY(page);
    await mark(page);
    await tap(page, 'a[href="/leave-and-call"]');
    await expect(top(page)).toContainText('Line 6 of part 12');
    await settled(page);
    await scrollTo(page, 700);
    expect(await edgeSwipe(page), 'the guide follows the finger').toEqual({ swiping: true, transform: 'translateX(156px)', under: 2 });
    await expect(page).toHaveURL(/\/$/);
    await expect.poll(() => scrollY(page)).toBe(at);
    expect(await same(page)).toBe(true);
    await expect(screens(page)).toHaveCount(1);
  });
});

test('Preview is drawn in place, down at the preview; Save after it lands on the guide', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await signIn(page);
  await page.goto('/ac');
  await mark(page);
  await tap(page, 'a[href^="/ac/edit"]');
  await top(page).locator('textarea').fill('## First\n\nA **previewed** made-up line.');
  await top(page).locator('button[value="preview"]').click();
  await expect(top(page).locator('#preview')).toContainText('A previewed made-up line.');
  await expect(top(page).locator('#preview strong')).toHaveText('previewed');
  await expect(page).toHaveURL(/\/ac\/edit(\?section=\d+)?$/);
  expect(await same(page)).toBe(true);
  await expect(screens(page)).toHaveCount(2);
  // down to the preview: its top at the top of the window, or as far as the page scrolls
  expect(await page.evaluate(() => {
    const top = document.getElementById('preview').getBoundingClientRect().top;
    return top <= 1 || window.scrollY + innerHeight >= document.documentElement.scrollHeight - 1 ? 'at the preview' : `${top} below`;
  })).toBe('at the preview');
  expect(await scrollY(page)).toBeGreaterThan(0);
  await expect(top(page).locator('textarea')).toHaveValue('## First\n\nA **previewed** made-up line.');
  await top(page).locator('button[value="save"]').click();
  await expect(top(page)).toContainText('Saved.');
  await expect(page).toHaveURL(/\/ac(#[a-z0-9-]*)?$/);
  expect(await same(page)).toBe(true);
});

test('a conflict is drawn in place with his text kept; Back from it returns to the guide', async ({ page }) => {
  await signIn(page);
  await page.goto('/ac');
  await mark(page);
  await tap(page, 'a[href^="/ac/edit"]');
  await top(page).locator('textarea').fill('## First\n\nMy made-up change ZZMINE.');
  expect((await otherSave(page, 'ac', '## First\n\nTheir made-up change.\n\n## Second\n\nOld second text.')).status()).toBe(200);
  await top(page).locator('button[value="save"]').click();
  await expect(top(page)).toContainText('after you opened it. Nothing was overwritten.');
  expect(await top(page).locator('textarea[name="body"]').inputValue()).toContain('ZZMINE');
  await expect(top(page).locator('.guide-draft-note'), 'his own text, handed back by the server: not "brought back"').toBeHidden();
  await expect(page).toHaveURL(/\/ac\/edit(\?section=\d+)?$/);
  expect(await same(page)).toBe(true);
  expect(await scrollY(page), 'a conflict is read from its top').toBe(0);
  await barBack(page);
  await expect(page).toHaveURL(/\/ac$/);
  await expect(top(page)).toContainText('Their made-up change.');
});

// Every kind of screen, loaded whole and opened in the shell, under the Worker's own headers (CSP and all): the
// fixture fails the test on any CSP violation or page error. Signed in as a consultant (every screen there is) and
// signed out (the sign-in view, whatever the address).
test('every screen, loaded whole and as a part, under the real headers: zero CSP violations', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/leave-and-call/history');
  const signedOut = ['/', '/leave-and-call', '/junior', '/changes', '/leave-and-call/history', '/settings', '/no-such-page', '/leave-and-call/edit'];
  await signIn(page);
  await page.goto('/leave-and-call/history');
  const rev = await page.locator('#main a[href*="/rev/"]').first().getAttribute('href');
  const signedIn = ['/', '/leave-and-call', '/junior', '/ac', '/changes', '/settings', '/leave-and-call/history', rev,
    `${rev}/restore`, '/ac/edit', '/ac/edit?section=1', '/no-such-page'];
  const seen = [];
  for (const url of signedIn) {
    await page.goto(url);
    await expect(top(page)).not.toBeEmpty();
    // the same screen opened by the shell from the home page (a part, drawn in place)
    await page.goto('/');
    await page.evaluate((u) => { const a = document.createElement('a'); a.href = u; document.querySelector('#main .ui-screen.is-top').append(a); a.click(); }, url);
    await expect(page).toHaveURL(new RegExp(`${url.replace(/[?]/g, '\\?')}$`));
    await expect(top(page)).not.toHaveAttribute('aria-busy', 'true');
    await expect(top(page)).not.toBeEmpty();
    seen.push(url);
  }
  await page.goto('/ac/edit');
  await top(page).locator('button[value="preview"]').click();
  await expect(top(page).locator('#preview')).toBeVisible();
  await otherSave(page, 'ac', 'A made-up other save.');
  await top(page).locator('button[value="save"]').click();
  await expect(top(page).locator('.guide-error, .guide-conflict').first()).toBeVisible();
  await page.context().clearCookies();
  for (const url of signedOut) {
    await page.goto(url);
    await expect(page.locator('#signin')).toBeVisible();
  }
  expect(seen.length).toBe(signedIn.length);
});
