/**
 * Views and filters spec: view switching (kanban/table/graph), context,
 * status and tag filters, the search popover, and week navigation.
 * Seeds data through the REST API, authenticates pages via pre-seeded tokens,
 * and drives the real UI with user-visible roles and text.
 */
import { captureScreen, expect, test, type APIRequestContext, type Page } from '../helpers/test';
import { authenticatedPage, createTestUser, seedTodo, type TestUser } from '../helpers/test_data';

/** Returns a local YYYY-MM-DD date offset by the given number of days. */
function localDueDate(daysOffset: number): string {
  const date = new Date();
  date.setDate(date.getDate() + daysOffset);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Computes the ISO week number for a date (matches date-fns getISOWeek). */
function isoWeekLabel(date: Date): string {
  const target = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNumber = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNumber);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  return String(Math.ceil(((target.getTime() - yearStart.getTime()) / 86400000 + 1) / 7));
}

/** Creates an authenticated page at the app root with the filter toolbar ready. */
async function openBoard(
  page: Page,
  request: APIRequestContext,
): Promise<{ page: Page; user: TestUser }> {
  const user = await createTestUser(request);
  await authenticatedPage(page, user);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'View settings' })).toBeVisible();
  return { page, user };
}

/** Clicks a neutral area to dismiss open dropdown overlays. */
async function dismissOverlay(page: Page): Promise<void> {
  await page.mouse.click(8, 8);
}

/** Dev-mode servers compile the lazily loaded view chunks on first hit; the
 * first board render can take much longer than the default expect timeout. */
const LOAD_TIMEOUT_MS = 45_000;

test('kanban view renders seeded todos in context columns', async ({ page, request }) => {
  test.setTimeout(120_000);
  const { user } = await openBoard(page, request);
  await seedTodo(request, user, { title: 'Board alpha item', context: 'work' });
  await seedTodo(request, user, { title: 'Board beta item', context: 'private' });

  await page.reload();

  await expect(page.getByText('Board alpha item')).toBeVisible({ timeout: LOAD_TIMEOUT_MS });
  await expect(page.getByText('Board beta item')).toBeVisible();
  // One kanban column per context, headed by the context name and holding
  // only that context's todo.
  await expect(page.locator('.eddo-w-kanban', { hasText: 'work' })).toHaveCount(1);
  await expect(page.locator('.eddo-w-kanban', { hasText: 'private' })).toHaveCount(1);
  await expect(
    page.locator('.eddo-w-kanban', { hasText: 'Board alpha item' }).first(),
  ).toContainText('work');
  await expect(
    page.locator('.eddo-w-kanban', { hasText: 'Board beta item' }).first(),
  ).toContainText('private');
});

test('view settings switch between kanban, table, and graph', async ({ page, request }) => {
  test.setTimeout(180_000);
  const { user } = await openBoard(page, request);
  await seedTodo(request, user, { title: 'Switch alpha item', context: 'work' });
  await seedTodo(request, user, { title: 'Switch beta item', context: 'home' });
  await page.reload();
  await expect(page.getByText('Switch alpha item')).toBeVisible({ timeout: LOAD_TIMEOUT_MS });

  // Switch to table view.
  await page.getByRole('button', { name: 'View settings' }).click();
  await expect(page.getByText('View Mode')).toBeVisible();
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await expect(page.getByRole('columnheader', { name: 'Title' }).first()).toBeVisible({
    timeout: LOAD_TIMEOUT_MS,
  });
  await expect(page.getByRole('columnheader', { name: 'Due Date' }).first()).toBeVisible();
  await expect(page.getByText('Table Columns')).toBeVisible();
  await expect(page.getByText('Switch alpha item')).toBeVisible();
  await expect(page.getByText('Switch beta item')).toBeVisible();
  await captureScreen(page, 'table-view');
  await page.keyboard.press('Escape');

  // Switch to graph view: seeded todos become react-flow nodes carrying the
  // title in their tooltip.
  await page.getByRole('button', { name: 'View settings' }).click();
  await page.getByRole('button', { name: 'Graph', exact: true }).click();
  await expect(page.locator('.react-flow__node').first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[title*="Switch alpha item"]')).toHaveCount(1);
  await expect(page.locator('[title*="Switch beta item"]')).toHaveCount(1);
  await captureScreen(page, 'graph-view');
  await page.keyboard.press('Escape');

  // Switch back to kanban view.
  await page.getByRole('button', { name: 'View settings' }).click();
  await page.getByRole('button', { name: 'Kanban', exact: true }).click();
  await expect(page.getByText('Switch alpha item')).toBeVisible();
  await expect(page.getByText('Switch beta item')).toBeVisible();
});

test('context filter shows only todos from the selected context', async ({ page, request }) => {
  test.setTimeout(120_000);
  const { user } = await openBoard(page, request);
  await seedTodo(request, user, { title: 'Ctx alpha item', context: 'work' });
  await seedTodo(request, user, { title: 'Ctx beta item', context: 'home' });
  await page.reload();
  await expect(page.getByText('Ctx alpha item')).toBeVisible({ timeout: LOAD_TIMEOUT_MS });
  await expect(page.getByText('Ctx beta item')).toBeVisible();

  await page.getByRole('button', { name: 'Context', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Context' })).toBeVisible();
  await page.getByRole('button', { name: 'work', exact: true }).click();
  await dismissOverlay(page);

  // Filter button carries the selection count; only the work todo remains.
  await expect(page.getByRole('button', { name: /Context 1/ })).toBeVisible();
  await expect(page.getByText('Ctx alpha item')).toBeVisible();
  await expect(page.getByText('Ctx beta item')).toBeHidden();
  await captureScreen(page, 'context-filtered');

  // Clearing the filter restores both todos.
  await page.getByRole('button', { name: /Context 1/ }).click();
  await page.getByRole('button', { name: 'Clear all' }).click();
  await dismissOverlay(page);
  await expect(page.getByText('Ctx alpha item')).toBeVisible();
  await expect(page.getByText('Ctx beta item')).toBeVisible();
});

test('status filter separates completed and incomplete todos', async ({ page, request }) => {
  test.setTimeout(120_000);
  const { user } = await openBoard(page, request);
  await seedTodo(request, user, { title: 'Status pending item' });
  await seedTodo(request, user, { title: 'Status done item', completed: new Date().toISOString() });
  await page.reload();
  await expect(page.getByText('Status pending item')).toBeVisible({ timeout: LOAD_TIMEOUT_MS });
  await expect(page.getByText('Status done item')).toBeVisible();

  // Completed only.
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await page.getByRole('button', { name: 'Completed', exact: true }).click();
  await expect(page.getByText('Status done item')).toBeVisible();
  await expect(page.getByText('Status pending item')).toBeHidden();

  // Incomplete only.
  await page.getByRole('button', { name: 'Completed', exact: true }).click();
  await page.getByRole('button', { name: 'Incomplete', exact: true }).click();
  await expect(page.getByText('Status pending item')).toBeVisible();
  await expect(page.getByText('Status done item')).toBeHidden();

  // Back to all.
  await page.getByRole('button', { name: 'Incomplete', exact: true }).click();
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(page.getByText('Status pending item')).toBeVisible();
  await expect(page.getByText('Status done item')).toBeVisible();
});

test('tag filter narrows todos to the selected tag', async ({ page, request }) => {
  test.setTimeout(120_000);
  const { user } = await openBoard(page, request);
  await seedTodo(request, user, { title: 'Tag alpha item', tags: ['alpha-tag'] });
  await seedTodo(request, user, { title: 'Tag beta item', tags: ['beta-tag'] });
  await page.reload();
  await expect(page.getByText('Tag alpha item')).toBeVisible({ timeout: LOAD_TIMEOUT_MS });
  await expect(page.getByText('Tag beta item')).toBeVisible();

  await page.getByRole('button', { name: 'Tags', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Tags' })).toBeVisible();
  await page.getByRole('button', { name: 'alpha-tag', exact: true }).click();
  await dismissOverlay(page);

  await expect(page.getByRole('button', { name: /Tags 1/ })).toBeVisible();
  await expect(page.getByText('Tag alpha item')).toBeVisible();
  await expect(page.getByText('Tag beta item')).toBeHidden();

  await page.getByRole('button', { name: /Tags 1/ }).click();
  await page.getByRole('button', { name: 'Clear all' }).click();
  await dismissOverlay(page);
  await expect(page.getByText('Tag alpha item')).toBeVisible();
  await expect(page.getByText('Tag beta item')).toBeVisible();
});

test('search popover finds a seeded todo by title', async ({ page, request }) => {
  test.setTimeout(120_000);
  const { user } = await openBoard(page, request);
  const seeded = await seedTodo(request, user, { title: 'Search needle item' });

  // Search runs against Elasticsearch, which the UI e2e stack does not run.
  // Serve the search endpoint from a canned response matching the seeded
  // todo so the popover UI itself is exercised deterministically.
  await page.route('**/api/search/todos', (route) =>
    route.fulfill({
      json: {
        query: 'needle',
        total: 1,
        results: [
          {
            _score: 12.3,
            completed: null,
            context: 'work',
            description: '',
            due: seeded.due,
            tags: [],
            title: 'Search needle item',
            todoId: seeded._id,
          },
        ],
      },
    }),
  );

  await page.getByRole('button', { name: 'Search todos' }).click();
  const searchInput = page.getByPlaceholder('Search todos... (⌘K)');
  await expect(searchInput).toBeVisible();
  await expect(page.getByText('Type at least 2 characters to search')).toBeVisible();

  // A single character does not trigger a search.
  await searchInput.fill('n');
  await expect(page.getByText('Type at least 2 characters to search')).toBeVisible();

  await searchInput.fill('needle');
  // The result item's accessible name includes context and due; the table
  // behind the popover also shows the title, so scope to the fuller name.
  const resultButton = page.getByRole('button', { name: /^Search needle item work/ });
  await expect(resultButton).toBeVisible();
  await expect(page.getByText('1 result • Powered by ES|QL')).toBeVisible();
  await captureScreen(page, 'search-results');

  // Selecting a result opens the todo flyout with the real todo.
  await resultButton.click();
  await expect(page.getByRole('heading', { name: 'Search needle item' }).first()).toBeVisible();
});

test('search popover surfaces search failures', async ({ page, request }) => {
  test.setTimeout(120_000);
  const { user } = await openBoard(page, request);
  await seedTodo(request, user, { title: 'Search error item' });

  await page.route('**/api/search/todos', (route) =>
    route.fulfill({
      json: { error: 'Search index unavailable' },
      status: 500,
    }),
  );

  await page.getByRole('button', { name: 'Search todos' }).click();
  await page.getByPlaceholder('Search todos... (⌘K)').fill('error');
  await expect(page.getByText('Search index unavailable')).toBeVisible();
});

test('week navigation hides and reveals todos outside the current week', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const { user } = await openBoard(page, request);
  await seedTodo(request, user, { title: 'This week item', due: localDueDate(0) });
  await seedTodo(request, user, { title: 'Last week item', due: localDueDate(-7) });
  await page.reload();

  // The default time range is the current ISO week.
  const currentLabel = `CW${isoWeekLabel(new Date())}`;
  const previousLabel = `CW${isoWeekLabel(new Date(Date.now() - 7 * 86_400_000))}`;
  await expect(page.getByRole('button', { name: currentLabel })).toBeVisible();
  await expect(page.getByText('This week item')).toBeVisible({ timeout: LOAD_TIMEOUT_MS });
  await expect(page.getByText('Last week item')).toBeHidden();

  // Navigate one week back: the older todo appears, the current one disappears.
  await page.getByRole('button', { name: 'Previous period' }).click();
  await expect(page.getByRole('button', { name: previousLabel })).toBeVisible();
  await expect(page.getByText('Last week item')).toBeVisible();
  await expect(page.getByText('This week item')).toBeHidden();

  // Clicking the period label returns to the current week.
  await page.getByRole('button', { name: previousLabel }).click();
  await expect(page.getByRole('button', { name: currentLabel })).toBeVisible();
  await expect(page.getByText('This week item')).toBeVisible();
  await expect(page.getByText('Last week item')).toBeHidden();
});
