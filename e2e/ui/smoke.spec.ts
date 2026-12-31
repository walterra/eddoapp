/**
 * UI e2e smoke tests: verify the app boots end to end (Vite dev server ->
 * web-api -> CouchDB testcontainer) and the auth entry points render.
 */
import { expect, test } from '../helpers/test';

test('api health endpoint responds', async ({ page }) => {
  const response = await page.goto('/health');
  expect(response?.ok()).toBeTruthy();
  const body = await page.locator('body').textContent();
  expect(JSON.parse(body ?? '{}')).toMatchObject({ status: 'ok' });
});

test('login screen renders', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Sign in to Eddo App' })).toBeVisible();
  await expect(page.getByLabel('Username')).toBeVisible();
  await expect(page.getByLabel('Password')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
});

test('navigates from login to register', async ({ page }) => {
  await page.goto('/');

  await page.getByRole('button', { name: 'Create account' }).click();

  await expect(page.getByRole('heading', { name: 'Create your Eddo App account' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
});
