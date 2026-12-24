// app-wiki's visual editor under this site's CSP: on a guide's edit screen, and on a whole MO topic
// (/edit-mo?mode=topic, over the made-up module in test/mo-fixture.mjs).
import { test as base, expect, signIn, top } from './helpers.mjs';
import { MO_SRC } from '../test/mo-fixture.mjs';

// On top of the shared guard: no console error of any kind, but the ones a test says it expects.
const test = base.extend({
  consoleErrors: [async ({ page }, use) => {
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await use(errors);
    expect(errors, 'no console errors').toEqual([]);
  }, { auto: true }],
});

const visual = (page) => top(page).locator('.wk-ed-content');
const box = (page) => top(page).locator('textarea[data-wiki-editor="topic"]');
const embed = (page, name) => visual(page).locator('.wk-ed-embed', { hasText: name });
const tool = (page, name) => top(page).getByRole('toolbar').getByRole('button', { name, exact: true });
const topicUrl = '/edit-mo?' + new URLSearchParams({ mode: 'topic', page: 'First made-up topic', src: MO_SRC });
/** opened from a link in the page, as a screen of the shell */
const openInShell = (page, href) => page.evaluate((to) => {
  const a = document.createElement('a');
  a.href = to;
  document.querySelector('#main .ui-screen.is-top').append(a);
  a.click();
}, href);
const inlineStyles = (page) => page.evaluate(async () => {
  const html = await (await fetch(location.href)).text();
  return / style=/.test(html);
});

for (const way of ['cold load', 'in the shell']) {
  test(`a guide's edit screen opens in the visual editor and saves (${way})`, async ({ page }) => {
    await signIn(page);
    if (way === 'cold load') await page.goto('/ac/edit');
    else { await page.goto('/ac'); await openInShell(page, '/ac/edit'); }
    await expect(visual(page)).toContainText('Old first text.');
    await expect(top(page).locator('textarea[name="body"]')).toBeHidden();
    expect(await inlineStyles(page)).toBe(false);
    await visual(page).getByText('Old first text.').click();
    await page.keyboard.press('End');
    await page.keyboard.type(' Added in the visual editor.');
    await top(page).locator('button[value="save"]').click();
    await expect(page).toHaveURL(/\/ac$/);
    await expect(top(page)).toContainText('Old first text. Added in the visual editor.');
  });

  test(`a whole MO topic: wrap a block, change the card, keep the locked blocks, submit (${way})`, async ({ page }) => {
    await signIn(page, 'moeditor');
    if (way === 'cold load') await page.goto(topicUrl);
    else { await page.goto('/'); await openInShell(page, topicUrl); }
    await expect(visual(page)).toContainText('Last sample line.');
    await expect(box(page)).toBeHidden();
    await expect(top(page).locator('.wk-ed')).toHaveCount(1);
    await expect(visual(page).locator('.wk-ed-embed')).toHaveCount(3);
    const before = await box(page).inputValue();

    // a locked block has no Delete button, and the key does not take it
    const quiz = embed(page, 'Quiz (1 question)');
    await expect(quiz.getByRole('button', { name: /delete/i })).toHaveCount(0);
    await quiz.locator('.wk-ed-embed-t').click();
    await page.keyboard.press('Delete');
    await expect(top(page).locator('.wk-ed-status')).toContainText('locked block');
    await expect(visual(page).locator('.wk-ed-embed')).toHaveCount(3);
    expect(await box(page).inputValue()).toBe(before);

    await visual(page).getByText('Last sample line.').click();
    await tool(page, 'Wrap in card').click();
    const card = visual(page).locator('.wk-ed-card', { hasText: 'Last sample line.' });
    await card.getByLabel('Card type').selectOption('callout:warn');
    await card.getByLabel('Card title').fill('Mind this');
    await expect(box(page)).toHaveValue(/:::callout warn Mind this\nLast sample line\.\n:::$/);

    await top(page).getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(top(page).locator('#preview ins').first()).toBeVisible();
    await expect(visual(page).locator('.wk-ed-card', { hasText: 'Last sample line.' })).toBeVisible();
    await expect(top(page).locator('.wk-ed')).toHaveCount(1);

    await top(page).getByRole('button', { name: 'Submit edit' }).click();
    await expect(page).toHaveURL(/\/edit-mo\/queue$/);
    await expect(top(page).locator('summary')).toContainText('Topic');
    await expect(top(page).locator('summary')).toContainText('waiting');
    await top(page).locator('summary').click();
    const now = top(page).locator('.guide-mo-text').nth(1);
    await expect(now).toContainText(':::callout warn Mind this');
    for (const id of [4, 5, 6]) await expect(now).toContainText(new RegExp(`:::embed mo-block-${id}-[0-9a-f]{8} `));
  });
}

test('a locked block taken out in Markdown mode stops the form and is named', async ({ page }) => {
  await signIn(page, 'moeditor');
  await page.goto(topicUrl);
  await top(page).getByRole('button', { name: 'Markdown', exact: true }).click();
  const text = await box(page).inputValue();
  await box(page).fill(text.replace(/:::embed mo-block-4.*\n:::\n/, ''));
  await top(page).getByRole('button', { name: 'Submit edit' }).click();
  await expect(top(page).locator('.wk-ed-status')).toContainText(/:::embed mo-block-4-[0-9a-f]{8} Quiz \(1 question\)/);
  await expect(page).toHaveURL(/mode=topic/);
  await box(page).fill(text);
  await top(page).getByRole('button', { name: 'Submit edit' }).click();
  await expect(page).toHaveURL(/\/edit-mo\/queue$/);
});

test('a refusal from the server keeps the text in the visual editor, to put right and send', async ({ page, consoleErrors }) => {
  await signIn(page, 'admin');
  await page.goto(topicUrl);
  await visual(page).getByText('Last sample line.').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' See https://example.com/new');
  await top(page).getByRole('button', { name: 'Submit edit' }).click();
  await expect(top(page).getByRole('alert')).toContainText('Remove any new HTTP or HTTPS links.');
  await expect(visual(page)).toContainText('Last sample line. See https://example.com/new');
  // the browser itself logs the 400
  expect(consoleErrors.splice(0).filter((m) => !/status of 400/.test(m))).toEqual([]);
  await visual(page).getByText('Last sample line.').click({ clickCount: 3 }); // the whole paragraph
  await page.keyboard.type('Last sample line, put right.');
  await expect(box(page)).toHaveValue(/\n\nLast sample line, put right\.$/);
  await top(page).getByRole('button', { name: 'Submit edit' }).click();
  await expect(page).toHaveURL(/\/edit-mo\/queue$/);
  await expect(top(page).locator('summary')).toContainText('approved');
});

for (const way of ['cold load', 'in the shell']) {
  test(`a whole MO topic: only the handbook's formatting and cards, and a drawn preview (${way})`, async ({ page }) => {
    await signIn(page, 'moeditor');
    if (way === 'cold load') await page.goto(topicUrl);
    else { await page.goto('/'); await openInShell(page, topicUrl); }
    await expect(visual(page)).toContainText('Last sample line.');
    const bar = top(page).getByRole('toolbar');
    for (const name of ['Bold', 'Heading 2', 'Bullet list', 'Table']) await expect(tool(page, name)).toBeVisible();
    for (const act of ['italic', 'strike', 'blockquote', 'h3']) await expect(bar.locator(`[data-act="${act}"]`)).toHaveCount(0);
    for (const name of ['Italic', 'Strikethrough', 'Quote', 'Heading 3']) await expect(tool(page, name)).toHaveCount(0);

    // neither the shortcut nor typed Markdown makes italics
    await visual(page).getByText('Last sample line.').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Control+i');
    await page.keyboard.type(' More words.');
    await expect(visual(page).locator('em')).toHaveCount(0);

    await tool(page, 'Add a card').click();
    const picker = top(page).getByRole('group', { name: 'Insert a card' });
    await expect(picker.getByRole('button', { name: 'Card', exact: true })).toHaveCount(0);
    await picker.getByRole('button', { name: 'Callout: At NTFGH', exact: true }).click();
    await page.keyboard.type('Made-up local words.');
    const card = visual(page).locator('.wk-ed-card', { hasText: 'Made-up local words.' });
    await expect(card.getByLabel('Card type').locator('option')).toHaveText([
      'Callout: Note', 'Callout: Tip', 'Callout: Caution', 'Callout: Stop', 'Callout: At NTFGH', 'Callout: Key point', 'Details', 'Steps',
    ]);
    await expect(box(page)).toHaveValue(/:::callout local\nMade-up local words\.\n:::$/);

    await top(page).getByRole('button', { name: 'Preview', exact: true }).click();
    const preview = top(page).locator('#preview');
    const drawn = preview.locator('.wk-callout--local', { hasText: 'Made-up local words.' });
    await expect(drawn).toBeVisible();
    await expect(drawn.locator('.wk-callout-t')).toHaveText('At NTFGH');
    expect(await drawn.evaluate((el) => getComputedStyle(el).borderLeftStyle), 'wiki.css reaches the card').not.toBe('none');
    await expect(preview.locator('.wk-embed')).toHaveCount(3);
    await expect(preview.locator('ins').first()).toBeVisible();
    await expect(preview.locator('[style]')).toHaveCount(0);
    await expect(top(page).getByRole('alert')).toHaveCount(0);
  });
}

test('Steps cards have no title box in a topic', async ({ page }) => {
  await signIn(page, 'moeditor');
  await page.goto(topicUrl);
  await tool(page, 'Add a card').click();
  await top(page).getByRole('group', { name: 'Insert a card' }).getByRole('button', { name: 'Steps', exact: true }).click();
  await page.keyboard.type('Only step');
  const card = visual(page).locator('.wk-ed-card', { hasText: /^/ }).filter({ has: page.locator('ol') });
  await expect(card).toHaveCount(1);
  await expect(card.getByLabel('Card title')).toBeHidden();
});

test('Preview says what the handbook would refuse, beside the drawn text; putting it right clears it', async ({ page }) => {
  await signIn(page, 'moeditor');
  await page.goto(topicUrl);
  await visual(page).getByText('Last sample line.').click({ clickCount: 3 });
  await page.keyboard.type('Run it at 10 mL/hr.');
  await top(page).getByRole('button', { name: 'Preview', exact: true }).click();
  const alert = top(page).locator('#preview').getByRole('alert');
  await expect(alert).toContainText('use /h not /hr');
  await expect(alert).toBeInViewport();
  await expect(visual(page)).toContainText('Run it at 10 mL/hr.');
  await visual(page).getByText('Run it at 10 mL/hr.').click({ clickCount: 3 });
  await page.keyboard.type('Run it at 10 mL/h.');
  await top(page).getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(top(page).locator('#preview')).toContainText('Run it at 10 mL/h.');
  await expect(top(page).getByRole('alert')).toHaveCount(0);
});

test('a wiki edit screen calls the local callout At NTFGH too', async ({ page }) => {
  await signIn(page);
  await page.goto('/ac/edit');
  await tool(page, 'Add a card').click();
  await expect(top(page).getByRole('group', { name: 'Insert a card' }).getByRole('button', { name: 'Callout: At NTFGH' })).toBeVisible();
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('a topic edit goes through the plain Markdown box', async ({ page }) => {
    await signIn(page, 'moeditor');
    await page.goto(topicUrl);
    const plain = page.locator('textarea[data-wiki-editor="topic"]');
    await plain.fill((await plain.inputValue()).replace('Last sample line.', 'Plain edit.'));
    await page.getByRole('button', { name: 'Submit edit' }).click();
    await expect(page).toHaveURL(/\/edit-mo\/queue$/);
    await expect(page.locator('summary')).toContainText('Topic');
  });
});
