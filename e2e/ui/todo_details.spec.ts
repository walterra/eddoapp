/**
 * Todo details flyout: opening a todo, adding notes (with persistence),
 * setting the due date via the table quick-action popover, editing links,
 * blocked-by dependencies, repeat intervals, the unsaved-changes dialog,
 * and deleting a todo from view mode.
 */
import { captureScreen, expect, type Page, test } from '../helpers/test';
import {
  authenticatedPage,
  createTestUser,
  fixedDate,
  fixedNow,
  seedTodo,
  type TestUser,
} from '../helpers/test_data';

/** Formats a UTC date as yyyy-MM-dd (matches the fixed browser timezone). */
function formatDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Registers a test user, retrying transient server warmup errors. */
async function createTestUserWithRetry(
  request: Parameters<typeof createTestUser>[0],
): Promise<TestUser> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      return await createTestUser(request);
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  }
  throw lastError;
}

/** Switches the app to the table view (kanban duplicates the flyout portal). */
async function switchToTableView(page: Page): Promise<void> {
  // Ordito exposes the view-mode switch directly in the filter bar.
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  // The table view is lazy-loaded; the first compile can take a while.
  await expect(page.getByRole('table')).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('Escape');
}

/** Opens a todo's flyout by clicking its title button in the table. */
async function openFlyoutFromTable(page: Page, title: string): Promise<void> {
  await page.getByRole('button', { name: title }).click();
  await expect(page.getByTestId('todo-flyout')).toBeVisible();
  await expect(page.getByText('Todo Details')).toBeVisible();
}

/** Switches the open flyout into edit mode. */
async function switchToEditMode(page: Page): Promise<void> {
  await page.getByTestId('todo-flyout').getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByText('Edit Todo')).toBeVisible();
}

/** Sets up a fresh user + a single seeded todo and opens its flyout. */
async function setupWithTodo(page: Page, request: Parameters<typeof createTestUser>[0]) {
  const user = await createTestUserWithRetry(request);
  const todo = await seedTodo(request, user, { title: 'Detail task', context: 'work' });
  await authenticatedPage(page, user);
  await page.goto('/');
  await switchToTableView(page);
  await openFlyoutFromTable(page, 'Detail task');
  return { user, todo };
}

test('opening a todo shows its details in view mode', async ({ page, request }) => {
  const user = await createTestUserWithRetry(request);
  await seedTodo(request, user, {
    title: 'View mode task',
    context: 'planning',
    description: 'A **rich** description',
    tags: ['alpha'],
  });

  await authenticatedPage(page, user);
  await page.goto('/');
  await switchToTableView(page);
  await expect(page.getByRole('button', { name: 'View mode task' })).toBeVisible();
  await openFlyoutFromTable(page, 'View mode task');

  const drawer = page.getByTestId('todo-flyout');
  await expect(drawer.getByRole('heading', { name: 'View mode task' })).toBeVisible();
  await expect(drawer.getByText('Open')).toBeVisible();
  await expect(drawer.getByText('planning')).toBeVisible();
  // Edit mode fields must not be present in view mode.
  await expect(drawer.getByLabel('Context')).toBeHidden();
  await captureScreen(page, 'todo-details');
});

test('opens details when a table title is activated from the keyboard', async ({
  page,
  request,
}) => {
  const user = await createTestUserWithRetry(request);
  await seedTodo(request, user, { title: 'Keyboard task', context: 'work' });
  await authenticatedPage(page, user);
  await page.goto('/');
  await switchToTableView(page);

  const title = page.getByRole('button', { name: 'Keyboard task', exact: true });
  await title.focus();
  await page.keyboard.press('Enter');

  await expect(page.getByTestId('todo-flyout')).toBeVisible();
  await expect(page.getByText('Todo Details')).toBeVisible();
});

test('adds a note, saves it, and persists it after reload', async ({ page, request }) => {
  const { todo, user } = await setupWithTodo(page, request);

  const drawer = page.getByTestId('todo-flyout');
  await switchToEditMode(page);

  await expect(
    drawer.getByText('No notes yet. Add notes to track progress and decisions.'),
  ).toBeVisible();

  // Open the note composer; the form's Add Note button starts disabled.
  await drawer.getByRole('button', { name: 'Add Note' }).click();
  const composer = drawer.getByPlaceholder('Add a note... (supports Markdown)');
  await expect(composer).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Add Note' })).toBeDisabled();

  await composer.fill('E2E note: verified the flyout');
  await drawer.getByRole('button', { name: 'Add Note' }).click();

  // The note is listed in edit mode.
  await expect(drawer.getByText('Notes (1)')).toBeVisible();
  await expect(drawer.getByText('E2E note: verified the flyout')).toBeVisible();
  await expect(composer).toBeHidden();

  // Save switches back to view mode with the note rendered read-only.
  await drawer.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Todo Details')).toBeVisible();
  await expect(drawer.getByText('Notes (1)')).toBeVisible();
  await expect(drawer.getByText('E2E note: verified the flyout')).toBeVisible();
  await captureScreen(page, 'note-saved');

  // Reload: the note survives and shows in view mode.
  await page.reload();
  await openFlyoutFromTable(page, 'Detail task');
  await expect(page.getByTestId('todo-flyout').getByText('Notes (1)')).toBeVisible();
  await expect(
    page.getByTestId('todo-flyout').getByText('E2E note: verified the flyout'),
  ).toBeVisible();

  // The note is stored on the server document.
  const response = await request.get(`/api/todos/${todo._id}`, {
    headers: { Authorization: `Bearer ${user.auth.token}` },
  });
  expect(response.ok()).toBeTruthy();
  const body = (await response.json()) as { notes?: Array<{ content: string }> };
  expect(body.notes?.some((note) => note.content === 'E2E note: verified the flyout')).toBe(true);
});

test('cancels an empty note composer without adding a note', async ({ page, request }) => {
  await setupWithTodo(page, request);

  const drawer = page.getByTestId('todo-flyout');
  await switchToEditMode(page);
  await drawer.getByRole('button', { name: 'Add Note' }).click();

  const composer = drawer.getByPlaceholder('Add a note... (supports Markdown)');
  await composer.fill('typed but not added');
  await drawer.locator('.border-blue-200').getByRole('button', { name: 'Cancel' }).click();

  await expect(composer).toBeHidden();
  await expect(
    drawer.getByText('No notes yet. Add notes to track progress and decisions.'),
  ).toBeVisible();
});

test('sets a due date via the table due-date popover quick actions', async ({ page, request }) => {
  const user = await createTestUserWithRetry(request);
  await seedTodo(request, user, { title: 'Due task' });

  await authenticatedPage(page, user);
  await page.goto('/');
  await switchToTableView(page);
  await expect(page.getByRole('button', { name: 'Due task' })).toBeVisible();

  const today = formatDateOnly(fixedNow());
  const dueTrigger = page.getByTitle('Change due date', { exact: true });
  await expect(dueTrigger).toHaveText(today);

  // Escape dismisses the menu without changing the date.
  await dueTrigger.click();
  await expect(page.getByRole('button', { name: /Tomorrow/ })).toBeVisible();
  await captureScreen(page, 'due-date-quick-actions');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /Tomorrow/ })).toBeHidden();
  await expect(dueTrigger).toHaveText(today);

  // Tomorrow quick action updates the due date immediately.
  const tomorrow = fixedDate(1);
  await dueTrigger.click();
  await page.getByRole('button', { name: /Tomorrow/ }).click();

  await expect(dueTrigger).toHaveText(formatDateOnly(tomorrow));
  await expect(page.getByRole('button', { name: /Tomorrow/ })).toBeHidden();

  // The flyout reflects the new due date too.
  await openFlyoutFromTable(page, 'Due task');
  const drawer = page.getByTestId('todo-flyout');
  await expect(drawer.getByText('Due Date')).toBeVisible();
  await expect(drawer.getByText(formatDateOnly(tomorrow))).toBeVisible();
});

test('sets and then edits a link on a todo', async ({ page, request }) => {
  await setupWithTodo(page, request);

  const drawer = page.getByTestId('todo-flyout');
  await switchToEditMode(page);

  await drawer.getByLabel('Link', { exact: true }).fill('https://example.com/first');
  await drawer.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Todo Details')).toBeVisible();

  await expect(drawer.getByRole('link', { name: 'https://example.com/first' })).toBeVisible();

  // Edit the link again.
  await drawer.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByText('Edit Todo')).toBeVisible();
  await drawer.getByLabel('Link', { exact: true }).fill('https://example.com/second');
  await drawer.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Todo Details')).toBeVisible();

  await expect(drawer.getByRole('link', { name: 'https://example.com/second' })).toBeVisible();
  await expect(drawer.getByRole('link', { name: 'https://example.com/first' })).toBeHidden();
});

test('marks a todo blocked by another and shows the dependency', async ({ page, request }) => {
  const user = await createTestUserWithRetry(request);
  const blocker = await seedTodo(request, user, { title: 'Blocker task' });
  await seedTodo(request, user, { title: 'Dependent task' });

  await authenticatedPage(page, user);
  await page.goto('/');
  await switchToTableView(page);
  await openFlyoutFromTable(page, 'Dependent task');

  const drawer = page.getByTestId('todo-flyout');
  await switchToEditMode(page);

  // The add button is disabled while no ID is entered.
  const blockerInput = drawer.getByLabel('Add blocker ID');
  await expect(blockerInput).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Add blocker', exact: true })).toBeDisabled();

  await blockerInput.fill(blocker._id);
  await drawer.getByRole('button', { name: 'Add blocker', exact: true }).click();

  // The blocker is listed with its resolved title.
  await expect(drawer.getByText('Blocker task')).toBeVisible();

  await drawer.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Todo Details')).toBeVisible();

  // View mode shows the blocked-by section with the blocker.
  await expect(drawer.getByText('Blocked By (1 task)')).toBeVisible();
  const blockerButton = drawer.getByRole('button', { name: /Blocker task/ });
  await expect(blockerButton).toBeVisible();

  // Clicking the blocker navigates the flyout to it.
  await blockerButton.click();
  await expect(drawer.getByRole('heading', { name: 'Blocker task' })).toBeVisible();
});

test('sets a repeat interval on a todo', async ({ page, request }) => {
  await setupWithTodo(page, request);

  const drawer = page.getByTestId('todo-flyout');
  await switchToEditMode(page);

  await drawer.getByLabel('Repeat', { exact: true }).fill('3');
  await drawer.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Todo Details')).toBeVisible();

  await expect(drawer.getByText('Every 3 days')).toBeVisible();

  // Reload and confirm the interval persisted.
  await page.reload();
  await openFlyoutFromTable(page, 'Detail task');
  await expect(page.getByTestId('todo-flyout').getByText('Every 3 days')).toBeVisible();
});

test('unsaved changes dialog keeps edits or discards them', async ({ page, request }) => {
  const { todo } = await setupWithTodo(page, request);

  const drawer = page.getByTestId('todo-flyout');
  await switchToEditMode(page);
  await drawer.getByLabel('Todo', { exact: true }).fill('Discarded title');

  // Cancel with changes opens the unsaved-changes dialog.
  await drawer.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('heading', { name: 'Unsaved Changes' })).toBeVisible();
  await captureScreen(page, 'unsaved-changes');

  // Keep Editing returns to the form with the edit intact.
  await page.getByRole('button', { name: 'Keep Editing' }).click();
  await expect(page.getByText('Edit Todo')).toBeVisible();
  await expect(drawer.getByLabel('Todo', { exact: true })).toHaveValue('Discarded title');

  // Discard drops the edit and returns to view mode with the original title.
  await drawer.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByText('Todo Details')).toBeVisible();
  await expect(drawer.getByRole('heading', { name: todo.title })).toBeVisible();
});

test('deletes a todo from view mode', async ({ page, request }) => {
  const user = await createTestUserWithRetry(request);
  await seedTodo(request, user, { title: 'Doomed task' });
  const keeper = await seedTodo(request, user, { title: 'Kept task' });

  await authenticatedPage(page, user);
  await page.goto('/');
  await switchToTableView(page);
  await openFlyoutFromTable(page, 'Doomed task');

  await page.getByTestId('todo-flyout').getByRole('button', { name: 'Delete' }).click();

  // The flyout closes and the todo disappears from the table.
  await expect(page.getByTestId('todo-flyout')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Doomed task' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Kept task' })).toBeVisible();
  expect(keeper._id).toBeTruthy();
});
