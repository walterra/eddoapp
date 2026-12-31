/**
 * Authentication flow e2e tests: registration, login, invalid credentials,
 * duplicate accounts, input validation (client and server side), logout, and
 * session persistence across reloads. Extends the smoke coverage of the
 * login screen with real auth behavior.
 */
import { captureScreen, expect, test, type Page } from '../helpers/test';
import { createTestUser, type TestUser } from '../helpers/test_data';

const LOGGED_IN_BUTTON = 'Logout';
const LOGIN_HEADING = 'Sign in to Eddo App';

/**
 * Creates a test user, retrying on transient server failures. The shared
 * e2e stack carries traffic from parallel suites, so registration can 500
 * occasionally; a short retry keeps this spec deterministic.
 */
async function createTestUserWithRetry(
  request: Parameters<typeof createTestUser>[0],
): Promise<TestUser> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await createTestUser(request);
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
    }
  }
  throw lastError;
}

/** Builds a unique username (3-20 chars, letters/numbers, starts with a letter). */
function uniqueUsername(prefix: string): string {
  return `${prefix}${Date.now().toString(36)}${crypto.getRandomValues(new Uint16Array(1))[0]}`
    .slice(0, 20)
    .toLowerCase();
}

/** Opens the register form from the login screen. */
async function goToRegister(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'Create account' }).first().click();
  await expect(page.getByRole('heading', { name: 'Create your Eddo App account' })).toBeVisible();
}

/** Submits the register form with the given field values. */
async function submitRegister(
  page: Page,
  fields: { username: string; email: string; password: string; confirmPassword?: string },
): Promise<void> {
  await page.getByLabel('Username').fill(fields.username);
  await page.getByLabel('Email').fill(fields.email);
  await page.getByLabel(/^Password/).fill(fields.password);
  await page.getByLabel('Confirm Password').fill(fields.confirmPassword ?? fields.password);
  await page.getByRole('button', { name: 'Create account' }).click();
}

/** Logs in through the login form and returns once the app shell rendered. */
async function loginThroughUi(page: Page, username: string, password: string): Promise<void> {
  await page.goto('/');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('button', { name: LOGGED_IN_BUTTON })).toBeVisible({
    timeout: 15_000,
  });
}

/** Reads the stored auth token (parsed) or null when absent. */
async function storedToken(page: Page): Promise<Record<string, unknown> | null> {
  const raw = await page.evaluate(() => window.localStorage.getItem('authToken'));
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
}

test('registers a new user through the register form and lands in the app', async ({
  page,
  request,
}) => {
  // Probe that the shared stack can write users before driving the UI flow.
  await createTestUserWithRetry(request);

  const username = uniqueUsername('e2eui');
  const email = `${username}@e2e.test`;
  const password = 'E2e-register-1';

  await goToRegister(page);
  await submitRegister(page, { username, email, password });

  await expect(page.getByRole('button', { name: LOGGED_IN_BUTTON })).toBeVisible({
    timeout: 15_000,
  });
  await captureScreen(page, 'registered-board');
  const token = await storedToken(page);
  expect(token?.username).toBe(username);
  expect(typeof token?.token).toBe('string');
});

test('logs in with valid credentials through the login form', async ({ page, request }) => {
  const user = await createTestUserWithRetry(request);

  await loginThroughUi(page, user.username, user.password);

  const token = await storedToken(page);
  expect(token?.username).toBe(user.username);
  expect(typeof token?.token).toBe('string');
  await expect(page.getByRole('heading', { name: LOGIN_HEADING })).toHaveCount(0);
});

test('shows an error and stores no session for a wrong password', async ({ page, request }) => {
  const user = await createTestUserWithRetry(request);

  await page.goto('/');
  await page.getByLabel('Username').fill(user.username);
  await page.getByLabel('Password').fill('wrong-password-1');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();

  await expect(page.getByText('Invalid credentials')).toBeVisible();
  await expect(page.getByRole('heading', { name: LOGIN_HEADING })).toBeVisible();
  await captureScreen(page, 'invalid-credentials');
  expect(await storedToken(page)).toBeNull();
});

test('shows an error and stores no session for an unknown user', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Username').fill(uniqueUsername('e2enobody'));
  await page.getByLabel('Password').fill('E2e-password-1');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();

  await expect(page.getByText('Invalid credentials')).toBeVisible();
  expect(await storedToken(page)).toBeNull();
});

test('surfaces the server error when the username is already taken', async ({ page, request }) => {
  const existing = await createTestUserWithRetry(request);

  await goToRegister(page);
  await submitRegister(page, {
    username: existing.username,
    email: `${uniqueUsername('e2eother')}@e2e.test`,
    password: 'E2e-register-1',
  });

  await expect(page.getByText('Username already exists')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Create your Eddo App account' })).toBeVisible();
  expect(await storedToken(page)).toBeNull();
});

test('surfaces the server error when the email is already registered', async ({
  page,
  request,
}) => {
  const existing = await createTestUserWithRetry(request);

  await goToRegister(page);
  await submitRegister(page, {
    username: uniqueUsername('e2enew'),
    email: existing.email,
    password: 'E2e-register-1',
  });

  await expect(page.getByText('Email already registered')).toBeVisible();
  expect(await storedToken(page)).toBeNull();
});

test('blocks registration with invalid input before hitting the server', async ({ page }) => {
  await goToRegister(page);
  const validEmail = `${uniqueUsername('e2evalid')}@e2e.test`;
  const validPassword = 'E2e-register-1';

  // Too short username -> client-side validation message.
  await submitRegister(page, { username: 'ab', email: validEmail, password: validPassword });
  await expect(
    page.getByText('Username must be 3-20 characters, letters, numbers, and underscores only'),
  ).toBeVisible();

  // Malformed email -> the browser's native type=email validation blocks submit.
  await submitRegister(page, {
    username: uniqueUsername('e2eui'),
    email: 'not-an-email',
    password: validPassword,
  });
  const emailValidationMessage = await page
    .getByLabel('Email')
    .evaluate((el) => (el as HTMLInputElement).validationMessage);
  expect(emailValidationMessage.length).toBeGreaterThan(0);

  // Too short password -> client-side validation message.
  await submitRegister(page, {
    username: uniqueUsername('e2eui'),
    email: validEmail,
    password: 'short',
  });
  await expect(page.getByText('Password must be at least 8 characters long')).toBeVisible();

  // Mismatched confirmation -> client-side validation message.
  await submitRegister(page, {
    username: uniqueUsername('e2eui'),
    email: validEmail,
    password: validPassword,
    confirmPassword: 'Different-1',
  });
  await expect(page.getByText('Passwords do not match')).toBeVisible();

  // Nothing was submitted for a real account: no token stored, still on form.
  expect(await storedToken(page)).toBeNull();
});

test('surfaces the server error when the password is weak but passes client checks', async ({
  page,
}) => {
  await goToRegister(page);

  // Passes client rules (8+ chars, matches confirmation) but fails server
  // strength rules (no uppercase, no special character).
  await submitRegister(page, {
    username: uniqueUsername('e2eweak'),
    email: `${uniqueUsername('e2eweak')}@e2e.test`,
    password: 'weakpassword1',
  });

  await expect(page.getByText('Password must contain at least one uppercase letter')).toBeVisible();
  await expect(
    page.getByText('Password must contain at least one special character'),
  ).toBeVisible();
  expect(await storedToken(page)).toBeNull();
});

test('logout returns to the login screen, removes the token, and stays logged out', async ({
  page,
  request,
}) => {
  const user = await createTestUserWithRetry(request);
  await loginThroughUi(page, user.username, user.password);

  await page.getByRole('button', { name: LOGGED_IN_BUTTON }).click();

  await expect(page.getByRole('heading', { name: LOGIN_HEADING })).toBeVisible();
  expect(await storedToken(page)).toBeNull();

  await page.reload();
  await expect(page.getByRole('heading', { name: LOGIN_HEADING })).toBeVisible();
  await expect(page.getByRole('button', { name: LOGGED_IN_BUTTON })).toHaveCount(0);
});

test('reload keeps a logged-in user authenticated via the stored token', async ({
  page,
  request,
}) => {
  const user = await createTestUserWithRetry(request);
  await loginThroughUi(page, user.username, user.password);

  await page.reload();

  await expect(page.getByRole('button', { name: LOGGED_IN_BUTTON })).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByRole('heading', { name: LOGIN_HEADING })).toHaveCount(0);
  const token = await storedToken(page);
  expect(token?.username).toBe(user.username);
});
