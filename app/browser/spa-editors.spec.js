import { test, expect } from '@playwright/test';
import { button, createTask, link, login, unique } from './spa-support.js';

test('task and checklist editors preserve focus, drafts and Markdown', async ({
  page,
}) => {
  await login(page);
  const task = await createTask(page);
  const child = await createTask(page, { parent_id: task.id });
  await page.goto('/tasks/' + task.id);
  const progress = page.getByRole('progressbar', { name: 'Sub-task completion' });
  await expect(progress).toHaveAttribute('max', '1');
  const heading = button(page, task.title);
  await heading.click();
  const titleEditor = page.locator('[data-brief-form][data-edit-field="title"]');
  await expect(titleEditor.getByLabel('Task description')).toHaveCount(0);
  await expect(titleEditor.getByLabel('Task title')).toHaveAttribute('autocorrect', 'on');
  await titleEditor.getByLabel('Task title').fill('Unsubmitted title');
  await titleEditor.getByLabel('Task title').press('Escape');
  await expect(heading).toBeFocused();

  const addDescription = button(page, 'Add description');
  await addDescription.click();
  const editor = page.locator('[data-brief-form][data-edit-field="description"]');
  const description = editor.getByLabel('Task description');
  await expect(description).toHaveAttribute('autocorrect', 'on');
  await expect(editor.getByLabel('Task title')).toHaveCount(0);
  await expect(heading).toBeVisible();
  await description.fill('Dinner');
  await description.selectText();
  await description.press('Control+b');
  await expect(description).toHaveValue('**Dinner**');
  await description.press('Escape');
  await expect(addDescription).toBeFocused();
  await addDescription.click();
  await expect(description).toBeFocused();
  await expect(description).toHaveValue('**Dinner**');
  await description.press('Control+Enter');
  await expect(page.locator('[data-saved-description] strong')).toHaveText('Dinner');
  await heading.click();
  await expect(titleEditor.getByLabel('Task title')).toHaveValue('Unsubmitted title');
  await expect(
    titleEditor.getByText('This task changed while you were editing.'),
  ).toHaveCount(0);
  await titleEditor.getByLabel('Task title').press('Escape');
  const revised = unique();
  await link(page, child.title).click({ button: 'right' });
  const title = page.locator('.inline-task-editor').getByLabel('Task title');
  await title.fill(revised);
  await title.press('Enter');
  await expect(link(page, revised)).toBeVisible();
  await page.reload();
  await expect(link(page, revised)).toBeVisible();
  await expect(page.locator('[data-saved-description] strong')).toHaveText('Dinner');
});

test('on narrow screens a comment can be resumed, posted and edited from the menu', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 690 });
  await login(page);
  const task = await createTask(page);
  await page.goto('/tasks/' + task.id);
  await page.getByText('Add comment', { exact: true }).click();
  const comment = page.getByLabel('Add a comment');
  await comment.fill('Bring a napkin');
  await comment.press('Escape');
  const resume = page.locator('.discussion-composer summary');
  await expect(resume).toBeFocused();
  await resume.click();
  await expect(comment).toHaveValue('Bring a napkin');
  await comment.press('Control+Enter');
  const posted = page.locator('[data-comment-rendered]');
  await expect(posted).toHaveText('Bring a napkin');
  const menu = page.getByRole('button', { name: /Actions for comment/ });
  await menu.click();
  await button(page, 'Edit comment').click();
  const editor = page.getByRole('textbox', { name: 'Edit comment' });
  await expect(editor).toBeFocused();
  await editor.fill('Bring napkins');
  await editor.selectText();
  await button(page, 'Italic').click();
  await expect(editor).toHaveValue('*Bring napkins*');
  await button(page, 'Edit').click();
  await expect(posted.locator('em')).toHaveText('Bring napkins');
  await expect(menu).toBeFocused();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
});

test('saving a description preserves a literal title with date or priority notation', async ({
  page,
}) => {
  await login(page);
  const task = await createTask(page);
  await page.goto('/tasks/' + task.id);
  await button(page, task.title).click();
  const title = 'Feedback tomorrow !!';
  const form = page.locator('[data-brief-form]');
  await form.getByLabel('Task title').fill(title);
  await button(form, 'Use literal text').click();
  await button(form, 'Save').click();
  await expect(button(page, title)).toBeVisible();
  await button(page, 'Add description').click();
  await form.getByLabel('Task description').fill('Keep the original wording.');
  await button(form, 'Save').click();
  await expect(page.locator('[data-saved-description]')).toContainText(
    'Keep the original wording.',
  );
  await page.reload();
  await expect(button(page, title)).toBeVisible();
});

test('smart notation stays in place and selects the source shortcut in both task editors', async ({
  page,
}) => {
  await login(page);
  const task = await createTask(page);
  await page.goto('/tasks/' + task.id);
  for (const [trigger, selector] of [
    ['[data-child-composer]', '[data-child-form]'],
    ['[data-edit-title]', '[data-brief-form]'],
  ]) {
    await page.locator(trigger).click();
    const form = page.locator(selector);
    const title = form.locator('[name="title"]');
    await title.fill('a');
    await page.evaluate(() => document.fonts.ready);
    const before = await form.evaluate((el) => el.offsetHeight);
    await title.fill('a !!');
    const token = button(form, 'P1 · High');
    await expect(token).toBeVisible();
    expect(await form.evaluate((el) => el.offsetHeight)).toBe(before);
    await expect(form.locator('.notation')).not.toHaveText(/^a\s/);
    await token.click();
    await expect(title).toBeFocused();
    expect(
      await title.evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd)),
    ).toBe('!!');
    await page.keyboard.insertText('!!!');
    await expect(button(form, 'P0 · Highest')).toBeVisible();
    await button(form, 'Use literal text').click();
    await expect(title).toHaveValue('a !!!');
    await expect(form.locator('.notation-token')).toHaveCount(0);
    await button(form, 'Interpret notation').click();
    await expect(button(form, 'P0 · Highest')).toBeVisible();
    await title.press('Escape');
    await expect(form).toHaveCount(0);
  }
});
