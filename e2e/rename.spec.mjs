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
