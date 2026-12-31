/**
 * Todo CRUD through the UI: create via the add-todo popover, complete and
 * uncomplete via the status toggle, edit the title inline (double-click),
 * delete via the row actions menu with confirmation, and create a subtask
 * from a parent row. Board mutations are verified on the kanban board;
 * table interactions run in table view (set through the preferences API).
 */
import { captureScreen, expect, test, type APIRequestContext } from '../helpers/test';
import {
  authenticatedPage,
  createTestUser,
  fixedDateOnly,
  seedTodo,
  type TestUser,
} from '../helpers/test_data';

/** Auth headers for direct REST assertions. */
const authHeaders = (user: TestUser): { headers: Record<string, string> } => ({
  headers: { Authorization: `Bearer ${user.auth.token}` },
});

/** Switches the view mode (and optional table columns) before the page boots. */
async function setViewPreferences(
  request: APIRequestContext,
  user: TestUser,
  viewMode: string,
  tableColumns?: string[],
): Promise<void> {
  const response = await request.put('/api/users/preferences', {
    ...authHeaders(user),
    data: tableColumns ? { viewMode, tableColumns } : { viewMode },
  });
  if (!response.ok()) {
    throw new Error(`Preference update failed: ${response.status()} ${await response.text()}`);
  }
}

/** Fetches todos in a one-week window around today and finds one by title. */
async function findTodoByTitle(
  request: APIRequestContext,
  user: TestUser,
  title: string,
): Promise<Record<string, unknown> | null> {
  const start = fixedDateOnly(-3);
  const end = fixedDateOnly(3);
  const response = await request.get(`/api/todos?start=${start}&end=${end}`, authHeaders(user));
  if (!response.ok()) {
    throw new Error(`Todo list fetch failed: ${response.status()} ${await response.text()}`);
  }
  const body = (await response.json()) as { todos: Array<Record<string, unknown>> };
  return body.todos.find((todo) => todo.title === title) ?? null;
}

/** Reads the persisted completion timestamp for a todo. */
async function fetchedCompleted(
  request: APIRequestContext,
  user: TestUser,
  todoId: string,
): Promise<string | null> {
  const response = await request.get(`/api/todos/${todoId}`, authHeaders(user));
  expect(response.ok()).toBeTruthy();
  return ((await response.json()) as { completed: string | null }).completed;
}

/**
 * Timeout for the first board/table render: Vite lazy-loads and compiles the
 * view module tree on first hit, which can exceed the default 5s expect.
 */
const VIEW_READY_TIMEOUT = 30_000;

/** Opens the add-todo popover through the visible trigger button. */
async function openAddTodoPopover(page: import('@playwright/test').Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByTestId('add-todo').click();
  await expect(page.getByTestId('todo-form').getByLabel('Title')).toBeVisible();
}

interface CrudFixtures {
  page: import('@playwright/test').Page;
  request: APIRequestContext;
}

async function createsTodoOnBoard({ page, request }: CrudFixtures): Promise<void> {
  const user = await createTestUser(request);
  await seedTodo(request, user, { title: 'Seeded board task', context: 'work' });

  await authenticatedPage(page, user);
  await page.goto('/');
  await expect(page.getByText('Seeded board task')).toBeVisible({
    timeout: VIEW_READY_TIMEOUT,
  });

  await openAddTodoPopover(page);
  await captureScreen(page, 'add-todo-popover');
  // The Add button stays disabled until a title is entered.
  await expect(page.getByRole('button', { name: 'Add', exact: true })).toBeDisabled();
  await page.getByTestId('todo-form').getByLabel('Title').fill('Ship release checklist');
  await page.getByTestId('todo-form').getByLabel('Context').fill('work');
  await page.getByRole('button', { name: 'Add', exact: true }).click();

  await expect(page.getByTestId('todo-form').getByLabel('Title')).toBeHidden();
  await expect(page.getByText('Ship release checklist')).toBeVisible({
    timeout: VIEW_READY_TIMEOUT,
  });
  await captureScreen(page, 'created-todo');

  // The created todo persists and carries the chosen context.
  await page.reload();
  await expect(page.getByText('Ship release checklist')).toBeVisible({
    timeout: VIEW_READY_TIMEOUT,
  });
  const created = await findTodoByTitle(request, user, 'Ship release checklist');
  expect(created).not.toBeNull();
  expect(created?.context).toBe('work');
  expect(created?.completed).toBeNull();
}

async function rejectsInvalidDueDate({ page, request }: CrudFixtures): Promise<void> {
  const user = await createTestUser(request);

  await authenticatedPage(page, user);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Add todo' }).first()).toBeVisible({
    timeout: VIEW_READY_TIMEOUT,
  });

  await openAddTodoPopover(page);
  await page.getByTestId('todo-form').getByLabel('Title').fill('Bad date task');
  await page.getByTestId('todo-form').getByLabel('Due date').fill('not-a-date');
  await page.getByRole('button', { name: 'Add', exact: true }).click();

  await expect(page.getByText('Failed to complete operation. Please try again.')).toBeVisible();
  await expect(page.getByText('Bad date task')).toBeHidden();
  expect(await findTodoByTitle(request, user, 'Bad date task')).toBeNull();

  await page
    .getByTestId('todo-form')
    .getByLabel('Due date')
    .fill(fixedDateOnly());
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('Bad date task')).toBeVisible();
  const created = await findTodoByTitle(request, user, 'Bad date task');
  expect(created).not.toBeNull();
}

async function completesAndUncompletesTodo({ page, request }: CrudFixtures): Promise<void> {
  const user = await createTestUser(request);
  const seeded = await seedTodo(request, user, { title: 'Finish quarterly report' });
  await setViewPreferences(request, user, 'table');

  await authenticatedPage(page, user);
  await page.goto('/');

  await expect(page.getByRole('columnheader', { name: 'Title' })).toBeVisible({
    timeout: VIEW_READY_TIMEOUT,
  });
  const row = page.getByTestId('todo-table-row').filter({ hasText: 'Finish quarterly report' });
  await row.getByTitle('Mark complete').click();
  await expect(row.getByTitle('Mark incomplete')).toBeVisible();
  await expect.poll(() => fetchedCompleted(request, user, seeded._id)).not.toBeNull();

  await page.reload();
  await expect(
    page
      .getByTestId('todo-table-row')
      .filter({ hasText: 'Finish quarterly report' })
      .getByTitle('Mark incomplete'),
  ).toBeVisible({ timeout: VIEW_READY_TIMEOUT });

  const completedRow = page
    .getByTestId('todo-table-row')
    .filter({ hasText: 'Finish quarterly report' });
  await completedRow.getByTitle('Mark incomplete').click();
  await expect(completedRow.getByTitle('Mark complete')).toBeVisible();
  await expect.poll(() => fetchedCompleted(request, user, seeded._id)).toBeNull();
}

async function editsTitleInline({ page, request }: CrudFixtures): Promise<void> {
  const user = await createTestUser(request);
  const seeded = await seedTodo(request, user, { title: 'Draft outline' });
  await setViewPreferences(request, user, 'table');

  await authenticatedPage(page, user);
  await page.goto('/');

  await expect(page.getByRole('button', { name: 'Draft outline', exact: true })).toBeVisible({
    timeout: VIEW_READY_TIMEOUT,
  });
  const titleButton = page.getByRole('button', { name: 'Draft outline', exact: true });
  await titleButton.dblclick();
  // While editing, the cell renders an input; the row has no text to match on.
  const titleInput = page.getByTestId('todo-title-input');
  await titleInput.fill('Renamed: Draft outline v2');
  await titleInput.press('Enter');

  await expect(page.getByRole('button', { name: 'Renamed: Draft outline v2' })).toBeVisible();
  expect(
    (
      (await (await request.get(`/api/todos/${seeded._id}`, authHeaders(user))).json()) as Record<
        string,
        unknown
      >
    ).title,
  ).toBe('Renamed: Draft outline v2');

  await page.reload();
  await expect(page.getByRole('button', { name: 'Renamed: Draft outline v2' })).toBeVisible({
    timeout: VIEW_READY_TIMEOUT,
  });
  await expect(page.getByRole('button', { name: 'Draft outline', exact: true })).toHaveCount(0);
}

async function cancelsInlineTitleEdit({ page, request }: CrudFixtures): Promise<void> {
  const user = await createTestUser(request);
  const seeded = await seedTodo(request, user, { title: 'Unchanged title' });
  await setViewPreferences(request, user, 'table');

  await authenticatedPage(page, user);
  await page.goto('/');

  await expect(page.getByRole('button', { name: 'Unchanged title', exact: true })).toBeVisible({
    timeout: VIEW_READY_TIMEOUT,
  });
  await page.getByRole('button', { name: 'Unchanged title', exact: true }).dblclick();
  const titleInput = page.getByTestId('todo-title-input');
  await titleInput.fill('Discarded edit');
  await titleInput.press('Escape');

  await expect(page.getByRole('button', { name: 'Unchanged title', exact: true })).toBeVisible();
  await expect(page.getByText('Discarded edit')).toHaveCount(0);
  expect(
    (
      (await (await request.get(`/api/todos/${seeded._id}`, authHeaders(user))).json()) as Record<
        string,
        unknown
      >
    ).title,
  ).toBe('Unchanged title');
}

async function deletesTodoAfterConfirmation({ page, request }: CrudFixtures): Promise<void> {
  const user = await createTestUser(request);
  const doomed = await seedTodo(request, user, { title: 'Doomed task' });
  await seedTodo(request, user, { title: 'Kept task' });
  await setViewPreferences(request, user, 'table');

  await authenticatedPage(page, user);
  await page.goto('/');

  await expect(page.getByTestId('todo-table-row').filter({ hasText: 'Doomed task' })).toBeVisible({
    timeout: VIEW_READY_TIMEOUT,
  });
  const doomedRow = page.getByTestId('todo-table-row').filter({ hasText: 'Doomed task' });

  // Cancel keeps the todo.
  await doomedRow.getByTestId('row-actions').click();
  await page.getByRole('menuitem', { name: 'Delete todo', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Delete todo' })).toBeVisible();
  await captureScreen(page, 'delete-confirmation');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(doomedRow).toBeVisible();

  // Confirm deletes it.
  await doomedRow.getByTestId('row-actions').click();
  await page.getByRole('menuitem', { name: 'Delete todo', exact: true }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();

  await expect(doomedRow).toHaveCount(0);
  await expect(page.getByText('Kept task')).toBeVisible();
  const afterDelete = await request.get(`/api/todos/${doomed._id}`, authHeaders(user));
  expect(afterDelete.ok()).toBeFalsy();
}

async function createsSubtaskFromRowActions({ page, request }: CrudFixtures): Promise<void> {
  const user = await createTestUser(request);
  const parent = await seedTodo(request, user, { title: 'Launch epic', context: 'work' });
  await setViewPreferences(request, user, 'table', ['status', 'title', 'subtasks']);

  await authenticatedPage(page, user);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');

  await expect(page.getByTestId('todo-table-row').filter({ hasText: 'Launch epic' })).toBeVisible({
    timeout: VIEW_READY_TIMEOUT,
  });
  const parentRow = page.getByTestId('todo-table-row').filter({ hasText: 'Launch epic' });
  await parentRow.getByTestId('row-actions').click();
  await page.getByRole('menuitem', { name: 'Create subtask', exact: true }).click();

  // Subtask form inherits the parent context and hides the parent field.
  await expect(page.getByTestId('todo-form').getByLabel('Title')).toBeVisible();
  await expect(page.getByTestId('todo-form').getByLabel('Parent ID')).toHaveCount(0);
  expect(await page.getByTestId('todo-form').getByLabel('Context').inputValue()).toBe('work');
  await page.getByTestId('todo-form').getByLabel('Title').fill('Draft launch announcement');
  await page.getByRole('button', { name: 'Add', exact: true }).click();

  const subtaskTrigger = parentRow.getByTitle('0 of 1 subtasks completed');
  await expect(subtaskTrigger).toBeVisible();
  await subtaskTrigger.click();
  const subtasksPopover = page.getByTestId('subtasks-popover');
  await expect(subtasksPopover.getByText('Draft launch announcement')).toBeVisible();
  await expect(subtasksPopover.getByText('0/1 completed')).toBeVisible();

  // The child todo is linked to the parent through the API.
  const childrenResponse = await request.get(
    `/api/todos/children?parents=${parent._id}`,
    authHeaders(user),
  );
  expect(childrenResponse.ok()).toBeTruthy();
  const children = ((await childrenResponse.json()) as { todos: Array<Record<string, unknown>> })
    .todos;
  expect(children).toHaveLength(1);
  expect(children[0]?.title).toBe('Draft launch announcement');
  expect(children[0]?.parentId).toBe(parent._id);
}

test.describe('todo CRUD', () => {
  test('creates a todo through the add popover and shows it on the board', createsTodoOnBoard);
  test(
    'add popover rejects an invalid due date and recovers after fixing it',
    rejectsInvalidDueDate,
  );
  test('completes and uncompletes a todo, persisting across reload', completesAndUncompletesTodo);
  test('edits a todo title inline and keeps the change after reload', editsTitleInline);
  test('Escape cancels an inline title edit without changing the todo', cancelsInlineTitleEdit);
  test(
    'deletes a todo after confirmation and keeps it when cancelled',
    deletesTodoAfterConfirmation,
  );
  test(
    'creates a subtask from the row actions menu and lists it under the parent',
    createsSubtaskFromRowActions,
  );
});
