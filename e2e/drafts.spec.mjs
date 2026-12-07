// Unsaved text and the notices, in the browser: the old page script's unit tests (test/script.test.mjs and the page-script
// parts of review4/review5, set aside when public/app.js became the shell, 7 Dec 2026) as browser tests over the shell
// and app-wiki's screens (prefix 'guides', so the keys are the old ones). Made-up text only.
import { test, expect, signIn, top, tap, mark, same, drafts, store, otherSave } from './helpers.mjs';

const ME = 104;
// the fake sign-in site's address (another origin, as id.anantf.com is: e2e/server.mjs)
const ID = `http://127.0.0.1:${Number(process.env.E2E_PORT || 4392)}`; // the consultant in test/helpers.mjs PEOPLE
const box = (page) => top(page).locator('textarea[name="body"]');
const note = (page) => top(page).locator('.guide-draft-note');
const discard = (page) => top(page).locator('[data-discard]');
/** the editor for the whole of baby-mo, opened in the shell from the guide */
async function openEditor(page) {
  await page.goto('/baby-mo');
  await page.evaluate(() => { const a = document.createElement('a'); a.href = '/baby-mo/edit'; document.querySelector('#main .ui-screen.is-top').append(a); a.click(); });
  await expect(box(page)).toBeVisible();
}
const KEY = `guides-draft:${ME}:baby-mo:all`;
const typed = (text) => ({ [KEY]: text });
/** a draft put in this tab's storage, as typing would leave it */
const putDraft = (page, text, base = '1') => page.evaluate(([k, t, b]) => sessionStorage.setItem(k, JSON.stringify({ text: t, base: b })), [KEY, text, base]);

test('a refused save (a conflict), then a later "Saved." for the same page, keeps the draft of the refused save', async ({ page }) => {
  await signIn(page);
  await openEditor(page);
  await box(page).fill('typed ZZ');
  await otherSave(page, 'baby-mo', 'Someone else\'s made-up text.');
  await top(page).locator('button[value="save"]').click();
  await expect(top(page)).toContainText('Nothing was overwritten.');
  expect(await store(page, 'guides-pending'), 'the conflict screen settled the pending mark').toBeNull();
  // Later: another "Saved." for the same page (a reload of an old address, or another save's)
  await page.goto('/baby-mo?saved=9');
  await expect(top(page)).toContainText('Saved.');
  expect(await drafts(page)).toEqual(typed('typed ZZ'));
});

test('a save that went through clears its draft and takes "Saved." out of the address; a restore notice never clears one', async ({ page }) => {
  await signIn(page);
  await openEditor(page);
  await box(page).fill('## First\n\nSaved made-up text.');
  expect(await drafts(page)).toEqual(typed('## First\n\nSaved made-up text.'));
  await top(page).locator('button[value="save"]').click();
  await expect(top(page)).toContainText('Saved.');
  expect(await drafts(page)).toEqual({});
  expect(await store(page, 'guides-pending')).toBeNull();
  await expect(page).toHaveURL(/\/baby-mo(#[a-z0-9-]+)?$/); // "?saved=" left the address, the #heading kept
  // A restore's notice (no data-done): the draft and its mark stay as they were.
  await putDraft(page, 'typed');
  await page.evaluate((k) => sessionStorage.setItem('guides-pending', k), KEY);
  await page.goto('/baby-mo?restored=9');
  await expect(top(page)).toContainText('Restored.');
  expect(await drafts(page)).toEqual(typed('typed'));
});

test('tapping Sign out keeps drafts (cancelled: still kept) until a page with nobody signed in shows', async ({ page }) => {
  await signIn(page);
  await page.goto('/baby-mo');
  await putDraft(page, 'typed');
  // The sign-out site does not answer (he cancels, or closes it): the tap alone drops nothing.
  await page.route('**/signout*', (r) => r.fulfill({ status: 204 })); // 204: the browser stays on the page
  await page.evaluate(() => document.getElementById('bar-account').click());
  await page.waitForTimeout(300);
  expect(await drafts(page), 'kept on the tap').toEqual(typed('typed'));
  expect(await store(page, 'guides-signout')).toBe('1');
  await page.goto('/baby-mo');
  await expect(page.locator('#bar-account')).toHaveText('Sign out');
  expect(await drafts(page), 'kept after a cancel, still signed in').toEqual(typed('typed'));
  // For real this time: the next page has nobody signed in, and the drafts go.
  await page.unroute('**/signout*');
  await page.evaluate(() => document.getElementById('bar-account').click());
  await expect(page.locator('#bar-account')).toHaveText('Sign in');
  expect(await drafts(page)).toEqual({});
});

test('"Use another Google account" counts as a Sign out tap: drafts kept on the tap', async ({ page }) => {
  await signIn(page, 'none');
  await page.goto('/resident');
  await page.evaluate((k) => sessionStorage.setItem(k, JSON.stringify({ text: 'typed', base: '1' })), 'guides-draft:101:baby-mo:all');
  await page.route('**/signout*', (r) => r.fulfill({ status: 204 })); // 204: the browser stays on the page
  await page.evaluate(() => [...document.querySelectorAll('#main a')].find((a) => /another Google account/.test(a.textContent)).click());
  await page.waitForTimeout(300);
  expect(await store(page, 'guides-signout')).toBe('1');
  expect(Object.keys(await drafts(page))).toEqual(['guides-draft:101:baby-mo:all']);
});

test('a session that ran out (no Sign out tapped) keeps the drafts through a signed-out page; another member clears them', async ({ page, context }) => {
  await signIn(page);
  await page.goto('/baby-mo');
  await putDraft(page, 'typed');
  await context.clearCookies();
  await page.goto('/baby-mo');
  await expect(page.locator('#bar-account')).toHaveText('Sign in');
  expect(await drafts(page)).toEqual(typed('typed'));
  await signIn(page, 'resident');
  await page.goto('/baby-mo');
  await expect(page.locator('#bar-account')).toHaveText('Sign out');
  expect(await drafts(page), 'another member signed in').toEqual({});
});

test('sign-in links carry the #section the reader came for, also inside "Use another Google account"', async ({ page }) => {
  /** where the tapped link was going (the sign-in site is stopped before it loads) */
  const follow = async (find) => {
    let to = '';
    await page.route(`${ID}/**`, (r) => { to = r.request().url(); return r.fulfill({ status: 204 }); });
    await page.evaluate(find);
    await expect.poll(() => to).not.toBe('');
    await page.unroute(`${ID}/**`);
    return new URL(to);
  };
  await page.goto('/resident#part-3');
  const signin = await follow(() => [...document.querySelectorAll('#main a')].find((a) => /Sign in with Google/.test(a.textContent)).click());
  expect(signin.searchParams.get('return')).toMatch(/\/resident#part-3$/);
  await signIn(page, 'none');
  await page.goto('/');  // (the same address with another # would not load the page again)
  await page.goto('/resident#part-3');
  const sw = await follow(() => [...document.querySelectorAll('#main a')].find((a) => /another Google account/.test(a.textContent)).click());
  const inner = new URL(sw.searchParams.get('return')).searchParams.get('return');
  expect(inner).toMatch(/\/resident#part-3$/);
  // No #section: the link goes as the server drew it.
  await page.context().clearCookies();
  await page.goto('/resident');
  const drawn = await page.locator('#main a:has-text("Sign in with Google")').getAttribute('href');
  const plain = await follow(() => [...document.querySelectorAll('#main a')].find((a) => /Sign in with Google/.test(a.textContent)).click());
  expect(plain.href).toBe(drawn);
});

test('"Throw it away" drops the brought-back text and puts the saved text back', async ({ page }) => {
  await signIn(page);
  await page.goto('/baby-mo');
  await putDraft(page, 'old typed', '1');
  await openEditor(page);
  await expect(box(page)).toHaveValue('old typed');
  await expect(note(page)).toBeVisible();
  await discard(page).click();
  await expect(box(page)).toHaveValue(/^## First\n\nOld first text\./);
  expect(await top(page).locator('input[name="base_rev"]').inputValue()).toBe(await top(page).locator('input[name="base_rev"]').evaluate((el) => el.defaultValue));
  expect(await drafts(page)).toEqual({});
});

test('"Throw it away" can be undone with the same button until he types; the button and its focus stay', async ({ page }) => {
  await signIn(page);
  await page.goto('/baby-mo');
  await putDraft(page, 'old typed', '1');
  await openEditor(page);
  await discard(page).click();
  await expect(note(page), 'the note and its button stay, so the focus is not lost').toBeVisible();
  await expect(discard(page)).toHaveText('Bring it back');
  await expect(discard(page)).toBeFocused();
  await discard(page).click();
  await expect(box(page)).toHaveValue('old typed');
  expect(await drafts(page), 'kept again').toEqual(typed('old typed'));
  await expect(discard(page)).toHaveText('Throw it away');
  // Thrown away, then he types: the put-away copy goes and the note hides.
  await discard(page).click();
  await box(page).press('End');
  await box(page).type(' plus ZZ');
  await expect(note(page)).toBeHidden();
  expect((await drafts(page))[KEY]).toMatch(/plus ZZ$/);
});

test('the notice and the brought-back note are put into their live regions after they are drawn', async ({ page }) => {
  // Every text put into a live region once the page is there (from DOMContentLoaded, so the server's own drawing does
  // not count; a region that already held its words when it appeared is often not read out).
  await page.addInitScript(() => {
    window.__said = [];
    const watch = new MutationObserver((list) => {
      for (const m of list) {
        const el = /** @type {Element} */ (m.target.nodeType === 1 ? m.target : m.target.parentElement);
        const region = el?.closest?.('.guide-notice, [data-draft-text]');
        if (region && m.type === 'childList' && m.addedNodes.length) window.__said.push(region.textContent);
      }
    });
    document.addEventListener('DOMContentLoaded', () => watch.observe(document, { subtree: true, childList: true, characterData: true }));
  });
  await signIn(page);
  await page.goto('/baby-mo');
  await putDraft(page, 'old typed', '1');
  await openEditor(page);
  await expect.poll(() => page.evaluate(() => window.__said)).toContain('Your unsaved text from earlier in this tab was brought back.');
  await page.goto('/baby-mo?saved=9');
  await expect(top(page).locator('.guide-notice')).toHaveText('Saved.');
  await expect.poll(() => page.evaluate(() => window.__said)).toContain('Saved.');
});

test('a signed-in page brought back whole by the browser (back/forward cache) is loaded afresh; an open page signed out is not', async ({ page }) => {
  const kept = (p) => p.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await page.goto('/baby-mo');
  await mark(page);
  await kept(page);
  await page.waitForTimeout(500);
  expect(await same(page), 'signed out, open page: left as it is').toBe(true);
  await signIn(page);
  await page.goto('/baby-mo');
  await mark(page);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false })));
  await page.waitForTimeout(300);
  expect(await same(page), 'an ordinary pageshow changes nothing').toBe(true);
  await kept(page);
  await expect.poll(() => same(page).catch(() => false)).toBe(false);
  // the editor too, not only read pages
  await openEditor(page);
  await mark(page);
  await kept(page);
  await expect.poll(() => same(page).catch(() => false)).toBe(false);
});

/** POSTs to the editor's part, counted */
function posts(page) {
  const sent = [];
  page.on('request', (r) => { if (r.method() === 'POST' && /\/_part\/baby-mo\/edit/.test(r.url())) sent.push(r.url()); });
  return sent;
}

test('Save while offline sends nothing, marks nothing as sent, and says the text is kept', async ({ page, context }) => {
  await signIn(page);
  await openEditor(page);
  const sent = posts(page);
  await box(page).fill('## First\n\nOffline made-up text.');
  await context.setOffline(true);
  await top(page).locator('button[value="save"]').click();
  await expect(top(page).locator('.guide-offline')).toContainText(/offline.*kept in this tab/);
  expect(sent).toEqual([]);
  expect(await store(page, 'guides-pending')).toBeNull();
  expect(await top(page).locator('form.guide-edit').evaluate((f) => f.dataset.sent ?? null)).toBeNull();
  expect(await drafts(page)).toEqual(typed('## First\n\nOffline made-up text.'));
  await context.setOffline(false);
});

test('offline Save: the first tap is held with "Tap Save again to try anyway"; the second tap goes out', async ({ page, context }) => {
  await signIn(page);
  await openEditor(page);
  const sent = posts(page);
  await box(page).fill('## First\n\nOffline made-up text.');
  await context.setOffline(true);
  await top(page).locator('button[value="save"]').click();
  await expect(top(page).locator('.guide-offline')).toContainText('Tap Save again to try anyway');
  await top(page).locator('button[value="save"]').click();
  await expect.poll(() => sent.length, { message: 'the second tap is sent' }).toBe(1);
  // (really offline: it fails, says so, and the text stays)
  await expect(top(page).locator('.guide-offline')).toContainText('did not reach the site');
  await expect(box(page)).toHaveValue('## First\n\nOffline made-up text.');
  await context.setOffline(false);
});

test('offline Save, then back online: the next tap is sent at once (the warning does not hold it) and saves', async ({ page, context }) => {
  // app-wiki reads "back online" at the next tap (no window listener per form, 7 Dec 2026), where the old page
  // script cleared the mark on the window's online event; what he sees is the same.
  await signIn(page);
  await openEditor(page);
  const sent = posts(page);
  await box(page).fill('## First\n\nBack online made-up text.');
  await context.setOffline(true);
  await top(page).locator('button[value="save"]').click();
  await expect(top(page).locator('.guide-offline')).toContainText('Tap Save again');
  await context.setOffline(false);
  await top(page).locator('button[value="save"]').click();
  await expect(top(page)).toContainText('Saved.');
  expect(sent.length).toBe(1);
  expect(await drafts(page)).toEqual({});
});
