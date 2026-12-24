// Shared by the browser tests: the reset and the CSP / page-error guard every test runs under, sign-in through the fake
// sign-in site, and taps made in place. Back/scroll tests tap the bar's Back in place and open links with el.click():
// Playwright's click scrolls its target into view first, which would hide a lost scroll.
import { test as base, expect } from '@playwright/test';

// Every test (an automatic fixture, so it holds in every spec file): a fresh database, and no CSP violation (the
// console's and the securitypolicyviolation event's) and no page error by its end.
export const test = base.extend({
  guard: [async ({ page, request }, use) => {
    page.setDefaultTimeout(10_000);
    await request.get('/~reset');
    const problems = [];
    page.on('console', (m) => { if (m.type() === 'error' && /Content Security Policy|Refused to/i.test(m.text())) problems.push(m.text()); });
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    await page.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (e) => {
        console.error(`Refused to load (CSP): ${e.violatedDirective} ${e.blockedURI}`);
      });
    });
    await use(problems);
    expect(problems, 'no CSP violations or page errors').toEqual([]);
  }, { auto: true }],
});
export { expect };

// Signed in through the fake sign-in site, which sets the session cookie as ntf-id would.
export const signIn = (page, who = 'consultant') => page.request.get(`/~id/in?as=${who}&return=/`, { maxRedirects: 0 });
export const top = (page) => page.locator('#main > .ui-screen.is-top');
export const screens = (page) => page.locator('#main > .ui-screen');
// a link tapped where it is (no scroll first)
export const tap = (page, sel) => page.evaluate((s) => document.querySelector(`#main > .ui-screen.is-top ${s}`).click(), sel);
export const barBack = (page) => page.evaluate(() => document.getElementById('bar-back').click());
export const scrollTo = async (page, y) => {
  await page.evaluate((v) => window.scrollTo(0, v), y);
  await page.waitForTimeout(300); // the router keeps the scroll a little after it stops
};
export const scrollY = (page) => page.evaluate(() => Math.round(window.scrollY));
// the push or pop slide is over (a test reads the screens as they rest)
export const settled = (page) => expect(page.locator('#main > .ui-screen.is-leaving, #main > .ui-screen.is-entering, #main > .ui-screen.is-under')).toHaveCount(0);
// a mark on the window: still there = no page load happened in between
export const mark = (page) => page.evaluate(() => { window.__same = 'yes'; });
export const same = (page) => page.evaluate(() => window.__same === 'yes');
// this tab's unsaved texts: { key: text }
export const drafts = (page) => page.evaluate(() => Object.fromEntries(Object.keys(sessionStorage)
  .filter((k) => k.startsWith('guides-draft:')).map((k) => [k, JSON.parse(sessionStorage.getItem(k)).text])));
export const store = (page, k) => page.evaluate((key) => sessionStorage.getItem(key), k);
// someone else saves the page meanwhile (the consultant, through the server; for conflicts)
export const otherSave = (page, slug, text) => page.request.post(`/~edit/${slug}`, { data: text });
// The edit screens open in the plain Markdown box (the mode last picked is kept in the browser), for tests that type into it.
export const inMarkdown = (page) => page.addInitScript(() => {
  try { localStorage.setItem('wk-ed-mode', 'markdown'); } catch { /* a browser's own error page has none */ }
});
