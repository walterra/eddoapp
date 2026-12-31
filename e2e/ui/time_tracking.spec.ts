/**
 * Time tracking e2e coverage: starting/stopping timers from kanban todo cards,
 * the running session in the todo flyout, the time-tracking filter (default
 * table view), play-button suppression while any timer runs, and the
 * scheduled-time badge on todo cards.
 */
import { captureScreen, expect, test, type APIRequestContext, type Page } from '../helpers/test';

import type { TestUser, TodoBody } from '../helpers/test_data';
import {
  authenticatedPage,
  createTestUser,
  fixedDateOnly,
  fixedIso,
  seedTodo,
} from '../helpers/test_data';

interface FetchedTodo {
  _id: string;
  active: Record<string, string | null>;
  title: string;
}

const today = (): string => fixedDateOnly();

// Boards render lazily and the shared dev stack can be slow; give content
// assertions more than the 5s default.
const wait = { timeout: 20_000 };

/** Opens the view settings popover and switches to the kanban board view. */
async function switchToKanban(page: Page): Promise<void> {
  // Ordito exposes the view-mode switch directly in the filter bar.
  await page.getByRole('button', { name: 'Kanban', exact: true }).click();
}

/** Card root element for a todo with the given title on the kanban board. */
const todoCard = (page: Page, title: string) =>
  page.getByTestId('todo-card').filter({ hasText: title });

/** Fetches todos due today via the REST API for persistence assertions. */
async function fetchTodos(request: APIRequestContext, user: TestUser): Promise<FetchedTodo[]> {
  const response = await request.get(`/api/todos?start=${today()}&end=${today()}`, {
    headers: { Authorization: `Bearer ${user.auth.token}` },
  });
  expect(response.ok()).toBeTruthy();
  const body = (await response.json()) as { todos: FetchedTodo[] };
  return body.todos;
}

/** Returns the stored active map for the todo with the given title. */
async function activeMapFor(
  request: APIRequestContext,
  user: TestUser,
  title: string,
): Promise<Record<string, string | null>> {
  const todos = await fetchTodos(request, user);
  const todo = todos.find((item) => item.title === title);
  expect(todo, `todo "${title}" should exist`).toBeDefined();
  return todo?.active ?? {};
}

test('starts a timer from the card and persists a running entry', async ({ page, request }) => {
  const user = await createTestUser(request);
  await seedTodo(request, user, { title: 'Timer start todo' });

  await authenticatedPage(page, user);
  await page.goto('/');
  await switchToKanban(page);

  const card = todoCard(page, 'Timer start todo');
  await expect(card).toBeVisible(wait);
  await card.getByTestId('play-button').click();

  await expect(card.getByTestId('pause-button')).toBeVisible();
  await expect(card.getByTestId('pause-button')).toBeEnabled();
  await expect(card.getByTestId('play-button')).toHaveCount(0);

  const active = await activeMapFor(request, user, 'Timer start todo');
  const values = Object.values(active);
  expect(values.length).toBeGreaterThan(0);
  expect(values.some((value) => value === null)).toBeTruthy();
});

test('stops a running timer and closes the entry in storage', async ({ page, request }) => {
  const user = await createTestUser(request);
  await seedTodo(request, user, { title: 'Timer stop todo' });

  await authenticatedPage(page, user);
  await page.goto('/');
  await switchToKanban(page);

  const card = todoCard(page, 'Timer stop todo');
  await expect(card).toBeVisible(wait);
  await card.getByTestId('play-button').click();
  await expect(card.getByTestId('pause-button')).toBeVisible(wait);
  await expect(card.getByTestId('pause-button')).toBeEnabled();

  await card.getByTestId('pause-button').click();

  await expect(card.getByTestId('play-button')).toBeVisible();
  await expect(card.getByTestId('play-button')).toBeEnabled();
  await expect(card.getByTestId('pause-button')).toHaveCount(0);

  const active = await activeMapFor(request, user, 'Timer stop todo');
  const values = Object.values(active);
  expect(values.length).toBeGreaterThan(0);
  expect(values.every((value) => typeof value === 'string')).toBeTruthy();
});

test('flyout shows the running session while tracking', async ({ page, request }) => {
  const user = await createTestUser(request);
  await seedTodo(request, user, { title: 'Flyout session todo' });

  await authenticatedPage(page, user);
  await page.goto('/');
  await switchToKanban(page);

  const card = todoCard(page, 'Flyout session todo');
  await expect(card).toBeVisible(wait);
  await card.getByTestId('play-button').click();
  await expect(card.getByTestId('pause-button')).toBeVisible(wait);

  await card.getByTestId('todo-card-title').click();

  // The card's flyout opens as a portal drawer; both card and global flyout
  // contexts can mount a drawer, so scope to the last one.
  const flyout = page.getByTestId('todo-flyout').last();
  await expect(flyout.getByText('Time Tracking')).toBeVisible(wait);
  await flyout.getByRole('button', { name: /Total/ }).click();

  await expect(flyout.getByText('Active', { exact: true })).toBeVisible(wait);
  await expect(flyout.getByText('In progress')).toBeVisible(wait);
  await expect(flyout.getByText(/Start:/)).toBeVisible(wait);
  await captureScreen(page, 'running-flyout');
});

test('time tracking filter shows only matching todos', async ({ page, request }) => {
  const user = await createTestUser(request);
  await seedTodo(request, user, {
    active: { [fixedIso()]: null },
    title: 'Tracked seed todo',
  });
  await seedTodo(request, user, { title: 'Idle seed todo' });

  await authenticatedPage(page, user);
  await page.goto('/');

  await expect(page.getByText('Tracked seed todo')).toBeVisible(wait);
  await expect(page.getByText('Idle seed todo')).toBeVisible(wait);

  await page.getByRole('button', { name: 'Tracking: all' }).first().click();
  await page.getByRole('button', { name: 'Tracking: active' }).click();

  await expect(page.getByRole('button', { name: 'Tracking: active' })).toBeVisible();
  await expect(page.getByText('Tracked seed todo')).toBeVisible(wait);
  await expect(page.getByText('Idle seed todo')).toBeHidden(wait);

  await page.getByRole('button', { name: 'Tracking: active' }).click();
  await page.getByRole('button', { name: 'Tracking: inactive' }).click();

  await expect(page.getByRole('button', { name: 'Tracking: inactive' })).toBeVisible();
  await expect(page.getByText('Idle seed todo')).toBeVisible(wait);
  await expect(page.getByText('Tracked seed todo')).toBeHidden(wait);

  await page.getByRole('button', { name: 'Tracking: inactive' }).click();
  await page.getByRole('button', { name: 'Tracking: all' }).click();

  await expect(page.getByText('Tracked seed todo')).toBeVisible(wait);
  await expect(page.getByText('Idle seed todo')).toBeVisible(wait);
});

test('scheduled time badge renders on the card and in the flyout', async ({ page, request }) => {
  const user = await createTestUser(request);
  await seedTodo(request, user, {
    scheduledTime: '09:30',
    title: 'Standup planned',
  } as Partial<TodoBody>);
  await seedTodo(request, user, { title: 'Unscheduled todo' });

  await authenticatedPage(page, user);
  await page.goto('/');
  await switchToKanban(page);

  const card = todoCard(page, 'Standup planned');
  await expect(card).toBeVisible(wait);

  const badge = page.locator('[title^="Scheduled in"]');
  await expect(badge).toHaveCount(1, wait);
  await expect(badge).toHaveText('09:30');

  await card.getByTestId('todo-card-title').click();

  // Scope to the flyout drawer: two TodoViewFields instances can mount.
  const flyout = page.getByTestId('todo-flyout').last();
  await expect(flyout.getByText('Scheduled Time')).toBeVisible(wait);
  await expect(flyout.getByText('09:30')).toBeVisible(wait);
  await captureScreen(page, 'scheduled-flyout');
});

test('hides the play button on other cards while a timer runs', async ({ page, request }) => {
  const user = await createTestUser(request);
  await seedTodo(request, user, { title: 'Tracker alpha' });
  await seedTodo(request, user, { title: 'Tracker beta' });

  await authenticatedPage(page, user);
  await page.goto('/');
  await switchToKanban(page);

  const alphaCard = todoCard(page, 'Tracker alpha');
  const betaCard = todoCard(page, 'Tracker beta');
  await expect(alphaCard).toBeVisible(wait);
  await expect(betaCard).toBeVisible(wait);

  await alphaCard.getByTestId('play-button').click();
  await expect(alphaCard.getByTestId('pause-button')).toBeVisible(wait);

  // While any timer runs, non-tracked cards drop their play button entirely.
  await expect(betaCard.getByTestId('play-button')).toHaveCount(0);
  await expect(betaCard.getByTestId('pause-button')).toHaveCount(0);
});
