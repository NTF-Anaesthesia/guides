// The guides shell in a browser: app-ui's router with app-wiki's screens over the guides Worker (e2e/server.mjs).
// Back/scroll tests tap the bar's Back in place and open links with el.click(): Playwright's click scrolls its target
// into view first, which would hide a lost scroll.
import { test, expect, signIn, top, screens, tap, barBack, scrollTo, scrollY, settled, mark, same, inMarkdown } from './helpers.mjs';

test.beforeEach(({ page }) => inMarkdown(page));

test('the shell starts on the server-drawn page and opens the next guide as a screen, no page load', async ({ page }) => {
  await signIn(page);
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
  await signIn(page);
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
  await page.goto('/ac');
  await mark(page);
  await tap(page, 'a[href^="/ac/edit"]');
  await expect(top(page).locator('textarea')).toBeVisible();
  await expect(page.locator('#bar-back'), 'Back is named after the guide underneath').toHaveText('AC guide');
  await top(page).locator('textarea').fill('## First\n\nNew made-up text.');
  await top(page).locator('button[value="save"]').click();
  await expect(top(page)).toContainText('Saved.');
  await expect(top(page)).toContainText('New made-up text.');
  await expect(page).toHaveURL(/\/ac(#[a-z0-9-]*)?$/);
  expect(await same(page)).toBe(true);
});

test('a locked guide sends a member below the level to its padlock page, showing none of its text', async ({ page }) => {
  await signIn(page, 'none');
  await page.goto('/');
  await tap(page, 'a[href="/junior"]');
  await expect(page).toHaveURL(/\/junior$/);
  await expect(page.locator('#main')).toContainText('Use another Google account');
  expect(await page.content()).not.toContain('ZQXLOCKEDTEXT');
});

test('locked guide, then Sign out, then Back: none of its text shows', async ({ page }) => {
  await signIn(page, 'resident');
  await page.goto('/');
  await tap(page, 'a[href="/junior"]');
  await expect(top(page)).toContainText('ZQXLOCKEDTEXT');
  await page.evaluate(() => document.getElementById('bar-account').click());
  await expect(page.locator('#signin')).toBeVisible();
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
  expect(seen, 'Back reached the signed-in visit\'s guide entry').toContain('/junior');
});

test('a screen sliding in while its part loads covers the whole window, not just the top of it', async ({ page }) => {
  // The next screen fills in when its part arrives; on a slow network it slid in empty at 60vh (app-ui's screens.css
  // before rc.152), so the page underneath showed below it. Since rc.151 the router waits a moment for the part, then
  // slides the screen in anyway, busy: every frame from the tap until the part arrives, a new screen that shows is full height.
  await signIn(page);
  await page.goto('/');
  await expect(top(page)).toContainText('Leave and call requests');
  await page.route('**/_part/**', async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue(); });
  const frames = await page.evaluate(() => new Promise((done) => {
    const old = document.querySelector('#main > .ui-screen.is-top'), out = [], t0 = performance.now();
    old.querySelector('a[href="/leave-and-call"]').click();
    const look = () => {
      for (const el of document.querySelectorAll('#main > .ui-screen:is(.is-entering, .is-busy, .is-top)')) {
        const r = el.getBoundingClientRect();
        if (el === old || !r.height) continue;   // not showing yet (the router's short wait, before it slides in)
        out.push({ bottom: r.bottom, inner: window.innerHeight, empty: !el.textContent.trim(), cls: el.className });
      }
      if (performance.now() - t0 < 1200) requestAnimationFrame(look); else done(out);
    };
    requestAnimationFrame(look);
    setTimeout(() => done(out), 3000);   // ends even if frames stop (a hidden window)
  }));
  expect(frames.some((f) => f.empty), 'a new screen showed while its part had not arrived yet').toBe(true);
  for (const f of frames) expect(f.bottom, `the new screen reaches the foot of the window (${f.cls})`).toBeGreaterThanOrEqual(f.inner);
  await expect(top(page)).toContainText('Line 6 of part 12');
  await settled(page);
});

test('while a slow part loads, the empty screen shows core\'s loading ring, spinning', async ({ page }) => {
  // guides links app-ui's screens.css alone (no theme.css or ui.css): before rc.153 the ring's border read --text, which
  // only theme.css sets, so the whole border dropped (style none) and nothing showed; its keyframes were in ui.css.
  await signIn(page);
  await page.goto('/');
  await expect(top(page)).toContainText('Leave and call requests');
  await page.route('**/_part/**', async (route) => { await new Promise((r) => setTimeout(r, 2000)); await route.continue(); });
  await page.evaluate(() => document.querySelector('#main > .ui-screen.is-top a[href="/ac"]').click());
  // the router waits a moment for the part (the screen busy but hidden), then slides it in still busy
  await page.waitForFunction(() => document.querySelector('#main > .ui-screen.is-busy:not([hidden])')?.getBoundingClientRect().height);
  await page.waitForTimeout(400);   // the ring fades in after a beat
  const ring = await page.evaluate(() => {
    const s = document.querySelector('#main > .ui-screen.is-busy');
    const st = s && getComputedStyle(s, '::before');
    return st && { empty: !s.textContent.trim(), content: st.content, style: st.borderTopStyle, width: st.borderTopWidth,
      two: st.borderTopColor !== st.borderLeftColor, spin: /spin/.test(st.animationName), shown: Number(st.opacity) > 0 };
  });
  expect(ring).toEqual({ empty: true, content: '""', style: 'solid', width: '3px', two: true, spin: true, shown: true });
  await expect(top(page)).toContainText('Old second text');
  await settled(page);
});

test('a short screen sliding away (Back) covers the whole window while it slides', async ({ page }) => {
  // Back from a short guide: the screen leaving slid as a 60vh box, the page under it showing below; core fills the
  // window for a screen sliding away since rc.154 (guides kept its own rule for it until then).
  await signIn(page);
  await page.goto('/');
  await expect(top(page)).toContainText('Leave and call requests');
  await page.evaluate(() => scrollTo(0, 300));
  await page.evaluate(() => document.querySelector('#main > .ui-screen.is-top a[href="/ac"]').click());
  await expect(top(page)).toContainText('Old second text');
  await settled(page);
  const o = await page.evaluate(() => new Promise((done) => {
    const s = document.querySelector('#main > .ui-screen.is-top');
    document.getElementById('bar-back').click();   // the bar's Back, clicked in place
    setTimeout(() => {
      const r = s.getBoundingClientRect();
      done({ leaving: s.classList.contains('is-leaving'), bottom: Math.round(r.bottom), inner: innerHeight });
    }, 60);
  }));
  expect(o.leaving, 'mid-slide').toBe(true);
  expect(o.bottom, 'the screen leaving reaches the foot of the window').toBeGreaterThanOrEqual(o.inner);
  await settled(page);
});
