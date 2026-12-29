// The renamed guides in the shell (migration 0009): heading links, and an editor left open across the rename.
import { test, expect, signIn, top, inMarkdown } from './helpers.mjs';

test.beforeEach(({ page }) => inMarkdown(page));

test('a link inside the wiki to a heading on a renamed guide lands on that heading', async ({ page, request }) => {
  await request.post('/~edit/ac', { data: '[To part five](/junior#part-5)' });
  await signIn(page);
  await page.goto('/ac');
  await page.getByRole('link', { name: 'To part five' }).click();
  await expect(page).toHaveURL(/\/work(#part-5)?$/);
  await expect(top(page).locator('#part-5')).toBeInViewport();
});

test('Save from an editor opened before the rename says nothing was saved and keeps the text', async ({ page }) => {
  await signIn(page);
  // The editor as it was drawn under the old address.
  await page.route((u) => u.pathname === '/junior/edit', async (route) => {
    const res = await route.fetch({ url: route.request().url().replace('/junior/', '/work/') });
    await route.fulfill({ response: res, body: (await res.text()).replace(/(\/|data-draft=")work(?=\/edit|:)/g, '$1junior') });
  });
  await page.goto('/junior/edit');
  const box = () => top(page).locator('textarea[name="body"]');
  await box().fill('Made-up text typed before the rename.');
  await top(page).locator('button[value="save"]').click();

  await expect(page).toHaveURL(/\/work$/);
  const note = top(page).locator('.guide-moved');
  await expect(note).toContainText('your save did not go through');
  await note.getByRole('link', { name: 'Open the editor' }).click();
  await expect(box()).toHaveValue('Made-up text typed before the rename.');
  await top(page).locator('button[value="save"]').click();
  await expect(top(page)).toContainText('Made-up text typed before the rename.');
  await expect(top(page).locator('.guide-moved')).toHaveCount(0);
});

test('a parent-relative link from a saved version to a heading on a renamed guide lands on that heading', async ({ page, request }) => {
  await request.post('/~edit/ac', { data: '[To part five](../../junior#part-5)' });
  await signIn(page);
  await page.goto('/ac/history');
  await top(page).locator('a[href^="/ac/rev/"]').first().click();
  await page.getByText('This version as a page').click();
  await page.getByRole('link', { name: 'To part five' }).click();
  await expect(page).toHaveURL(/\/work(#part-5)?$/);
  await expect(top(page).locator('#part-5')).toBeInViewport();
});

test('a heading link on an old address still sends a non-member home', async ({ page, request }) => {
  await request.post('/~edit/leave-and-call', { data: '[To part five](/junior#part-5)' });
  await signIn(page, 'none');
  await page.goto('/leave-and-call');
  await page.getByRole('link', { name: 'To part five' }).click();
  await expect(page).toHaveURL(/:\d+\/(#part-5)?$/);
  await expect(top(page).locator('.guide-cards')).toBeVisible();
  await expect(page.locator('.guide-locked')).toHaveCount(0);
});

test('someone who can no longer edit after the rename can still get the text they typed', async ({ page }) => {
  await signIn(page, 'resident');
  // The editor as this resident had it before the rename: a senior's, drawn under the old address for the resident.
  await page.route((u) => u.pathname === '/junior/edit', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const res = await route.fetch({
      url: route.request().url().replace('/junior/', '/work/'),
      headers: { ...route.request().headers(), cookie: '__Secure-ntf_sid=tok-senior' },
    });
    await route.fulfill({
      response: res,
      body: (await res.text()).replace(/(\/|data-draft=")work(?=\/edit|:)/g, '$1junior').replace(/data-member="\d+"/, 'data-member="102"'),
    });
  });
  await page.goto('/junior/edit');
  await top(page).locator('textarea[name="body"]').fill('Made-up text typed by a resident.');
  await top(page).locator('button[value="save"]').click();

  await expect(page).toHaveURL(/\/work$/);
  const kept = top(page).locator('.guide-kept');
  await expect(kept).toContainText('you can no longer edit it');
  await expect(kept.locator('textarea')).toHaveValue('Made-up text typed by a resident.');
  await expect(kept.locator('textarea')).not.toBeEditable();
  await expect(top(page).locator('.guide-moved')).toHaveCount(0);
  // still there on a later visit: a reload, and in the page from home
  await page.reload();
  await expect(kept.locator('textarea')).toHaveValue('Made-up text typed by a resident.');
  await page.goto('/');
  await page.locator('a[href="/work"]').click();
  await expect(kept.locator('textarea')).toHaveValue('Made-up text typed by a resident.');
});
