/**
 * Shared e2e helpers: test user provisioning, todo seeding, and authenticated
 * page setup. Every test creates its own user (unique username/email) so
 * parallel runs and shared CouchDB instances stay isolated.
 */
import type { APIRequestContext, BrowserContext, Page } from '@playwright/test';

export interface AuthToken {
  token: string;
  username: string;
  userId: string;
  expiresIn: string;
}

export interface TestUser {
  username: string;
  password: string;
  email: string;
  auth: AuthToken;
}

export interface TodoBody {
  active: Record<string, string | null>;
  completed: string | null;
  context: string;
  description: string;
  due: string;
  link: string | null;
  repeat: number | null;
  tags: string[];
  title: string;
  version: 'alpha4';
}

const TEST_PASSWORD = 'E2e-test-password-1';

/** Fixed UTC time shared by the browser clock and Node-side todo fixtures. */
export const FIXED_NOW_ISO = '2026-01-15T12:00:00.000Z';
const FIXED_NOW_MS = Date.parse(FIXED_NOW_ISO);
const DAY_MS = 24 * 60 * 60 * 1000;

/** Returns a new Date at the fixed test time. */
export function fixedNow(): Date {
  return new Date(FIXED_NOW_MS);
}

/** Returns a new Date offset from the fixed test time by whole days. */
export function fixedDate(offsetDays = 0): Date {
  return new Date(FIXED_NOW_MS + offsetDays * DAY_MS);
}

/** Returns a fixed YYYY-MM-DD date offset by whole days. */
export function fixedDateOnly(offsetDays = 0): string {
  return fixedDate(offsetDays).toISOString().slice(0, 10);
}

/** Returns a fixed ISO timestamp offset by milliseconds. */
export function fixedIso(offsetMs = 0): string {
  return new Date(FIXED_NOW_MS + offsetMs).toISOString();
}

let userCounter = 0;

/** Builds a unique test username (max 20 chars, min 3). */
function uniqueUsername(): string {
  userCounter += 1;
  return `e2e${Date.now().toString(36)}${userCounter}${
    crypto.getRandomValues(new Uint16Array(1))[0]
  }`
    .slice(0, 20)
    .toLowerCase();
}

/** Registers a fresh user via the auth API; returns credentials and token. */
export async function createTestUser(request: APIRequestContext): Promise<TestUser> {
  const username = uniqueUsername();
  const email = `${username}@e2e.test`;
  const response = await request.post('/auth/register', {
    data: { username, email, password: TEST_PASSWORD, rememberMe: true },
  });
  if (!response.ok()) {
    throw new Error(`Test user registration failed: ${await response.text()}`);
  }
  const auth = (await response.json()) as AuthToken;
  return { username, password: TEST_PASSWORD, email, auth };
}

/** Builds a minimal valid todo body with overrides. */
export function makeTodoBody(overrides: Partial<TodoBody> = {}): TodoBody {
  return {
    active: {},
    completed: null,
    context: 'work',
    description: '',
    due: fixedDateOnly(),
    link: null,
    repeat: null,
    tags: [],
    title: 'Seeded todo',
    version: 'alpha4',
    ...overrides,
  };
}

/** Creates a todo for the user via the REST API; returns the created document. */
export async function seedTodo(
  request: APIRequestContext,
  user: TestUser,
  body: Partial<TodoBody> = {},
): Promise<{ _id: string } & TodoBody> {
  const response = await request.post('/api/todos', {
    headers: { Authorization: `Bearer ${user.auth.token}` },
    data: makeTodoBody(body),
  });
  if (!response.ok()) {
    throw new Error(`Todo seeding failed: ${response.status()} ${await response.text()}`);
  }
  return (await response.json()) as { _id: string } & TodoBody;
}

/** Stores the auth token in localStorage before the app boots. */
export async function authenticateContext(context: BrowserContext, user: TestUser): Promise<void> {
  await context.addInitScript(
    ([key, value]) => {
      window.localStorage.setItem(key, value);
    },
    ['authToken', JSON.stringify(user.auth)],
  );
}

/** Creates an authenticated page for the user (token pre-seeded, no login UI). */
export async function authenticatedPage(page: Page, user: TestUser): Promise<void> {
  await authenticateContext(page.context(), user);
}
