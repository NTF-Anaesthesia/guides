import { expect, signIn, test, top } from './helpers.mjs';

test('an MO editor previews and sends an edit, then an admin approves it', async ({ page }) => {
  await signIn(page, 'moeditor');
  const query = new URLSearchParams({ page: 'sample-topic', src: 'sections.0.text', quote: 'Original words' });
  await page.goto('/edit-mo?' + query);
  await top(page).getByRole('textbox', { name: 'New text' }).fill('Revised words');
  await top(page).getByRole('textbox', { name: 'Private note (optional)' }).fill('Synthetic private note');
  await top(page).getByRole('button', { name: 'Preview diff' }).click();
  await expect(top(page).locator('ins')).toContainText('Revised words');
  await expect(top(page).getByRole('textbox', { name: 'Private note (optional)' })).toHaveValue('Synthetic private note');
  await top(page).getByRole('button', { name: 'Submit edit' }).click();
  await expect(page).toHaveURL(/\/edit-mo\/queue$/);
  await expect(top(page).locator('summary')).toContainText('waiting');
  await expect(top(page).getByRole('button', { name: 'Approve' })).toHaveCount(0);

  await signIn(page, 'admin');
  await page.goto('/');
  await top(page).getByRole('link', { name: 'MO edit queue' }).click();
  await top(page).locator('summary').click();
  await expect(top(page)).toContainText('Synthetic private note');
  await top(page).getByRole('button', { name: 'Approve' }).click();
  await expect(top(page).locator('summary')).toContainText('approved');
});

test('a field edit the handbook would refuse is named, with the text kept', async ({ page }) => {
  await signIn(page, 'moeditor');
  await page.goto('/edit-mo?' + new URLSearchParams({ page: 'sample-topic', src: 'sections.0.text', quote: 'Original words' }));
  const box = top(page).getByRole('textbox', { name: 'New text' });
  await box.fill('Call 91234567.');
  for (const name of ['Preview diff', 'Submit edit']) {
    await top(page).getByRole('button', { name }).click();
    await expect(top(page).locator('#preview')).toHaveCount(name === 'Preview diff' ? 1 : 0);
    await expect(top(page).getByRole('alert')).toContainText('looks like a phone number');
    await expect(box).toHaveValue('Call 91234567.');
  }
  await box.fill('MAP <baseline');
  await top(page).getByRole('button', { name: 'Submit edit' }).click();
  await expect(page).toHaveURL(/\/edit-mo\/queue$/);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the MO form can preview and submit through normal browser navigation', async ({ page }) => {
    await signIn(page, 'moeditor');
    const query = new URLSearchParams({ page: 'sample-topic', src: 'sections.0.text', quote: 'Original words' });
    await page.goto('/edit-mo?' + query);
    await page.getByRole('textbox', { name: 'New text' }).fill('Revised words');
    await page.getByRole('button', { name: 'Preview diff' }).click();
    await expect(page.locator('ins')).toContainText('Revised words');
    await page.getByRole('button', { name: 'Submit edit' }).click();
    await expect(page).toHaveURL(/\/edit-mo\/queue$/);
    await expect(page.locator('summary')).toContainText('waiting');
  });
});
