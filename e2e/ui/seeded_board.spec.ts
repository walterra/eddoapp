/**
 * Exemplar authenticated flow: seeds todos via the REST API and verifies the
 * kanban board renders them. Serves as the pattern for feature specs:
 * create a test user, seed data via API, authenticate the page, then drive
 * the UI.
 */
import { expect, test } from '@playwright/test';
import { authenticatedPage, createTestUser, seedTodo } from '../helpers/test_data';

test('board renders seeded todos', async ({ page, request }) => {
  const user = await createTestUser(request);
  await seedTodo(request, user, { title: 'Seed alpha', context: 'work' });
  await seedTodo(request, user, { title: 'Seed beta', context: 'private' });

  await authenticatedPage(page, user);
  await page.goto('/');

  await expect(page.getByText('Seed alpha')).toBeVisible();
  await expect(page.getByText('Seed beta')).toBeVisible();
});
