/**
 * ordito form schema for the auth screens.
 *
 * Mirrors the React login/register components' validation: every field is
 * a plain string, the boundary parsers reproduce the React validation
 * rules and messages exactly, and the single form-level error message
 * matches the React banner UX (one message, not per-field errors).
 */

import { object, string } from '@orditojs/core';

/** Raw login form values as the form layer holds them. */
export type LoginFormValues = {
  username?: string;
  password?: string;
};

/** Raw register form values as the form layer holds them. */
export type RegisterFormValues = {
  username?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
  telegramId?: string;
};

/** Per-path parse result keyed by form field path ('' = form-level banner). */
export type AuthFormParseResult =
  { ok: true; value: Record<string, string> } | { ok: false; errors: Record<string, string> };

export const LOGIN_MISSING_CREDENTIALS_MESSAGE = 'Please enter both username and password';
export const LOGIN_INVALID_CREDENTIALS_MESSAGE = 'Invalid credentials';
export const REGISTER_ALL_REQUIRED_MESSAGE = 'Please fill in all required fields';
export const REGISTER_USERNAME_RULE_MESSAGE =
  'Username must be 3-20 characters, letters, numbers, and underscores only';
export const REGISTER_EMAIL_RULE_MESSAGE = 'Please enter a valid email address';
export const REGISTER_PASSWORD_MIN_MESSAGE = 'Password must be at least 8 characters long';
export const REGISTER_PASSWORD_MISMATCH_MESSAGE = 'Passwords do not match';
export const REGISTER_TELEGRAM_RULE_MESSAGE = 'Telegram ID must be a valid number';
export const REGISTER_FALLBACK_MESSAGE = 'Registration failed';

/** Username rule: 3-20 chars, letters, numbers, underscores (React form). */
function isUsernameValid(username: string): boolean {
  return username.length >= 3 && username.length <= 20 && /^[a-zA-Z0-9_]+$/.test(username);
}

/** Email rule: the React register form's loose pattern. */
function isEmailValid(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/** Telegram ID is optional; when present it must be all digits. */
function isTelegramIdValid(telegramId: string): boolean {
  return !telegramId || /^\d+$/.test(telegramId);
}

/** The register form's ordered rules; the first failure wins (React order). */
type RegisterRule = (values: RegisterFormValues) => string | null;

const REGISTER_RULES: readonly RegisterRule[] = [
  (v) =>
    !v.username || !v.email || !v.password || !v.confirmPassword
      ? REGISTER_ALL_REQUIRED_MESSAGE
      : null,
  (v) => (!isUsernameValid(v.username ?? '') ? REGISTER_USERNAME_RULE_MESSAGE : null),
  (v) => (!isEmailValid(v.email ?? '') ? REGISTER_EMAIL_RULE_MESSAGE : null),
  (v) => ((v.password ?? '').length < 8 ? REGISTER_PASSWORD_MIN_MESSAGE : null),
  (v) => (v.password !== v.confirmPassword ? REGISTER_PASSWORD_MISMATCH_MESSAGE : null),
  (v) => (!isTelegramIdValid(v.telegramId ?? '') ? REGISTER_TELEGRAM_RULE_MESSAGE : null),
];

/** First failing register rule, in the React form's check order. */
function firstRegisterError(values: RegisterFormValues): string | null {
  for (const rule of REGISTER_RULES) {
    const message = rule(values);
    if (message) return message;
  }
  return null;
}

/** First failing login rule; the React login form only checks presence. */
function firstLoginError(values: LoginFormValues): string | null {
  if (!values.username || !values.password) return LOGIN_MISSING_CREDENTIALS_MESSAGE;
  return null;
}

/** Normalizes a raw record into trimmed-free string fields ('' when absent). */
function normalizeValues(
  raw: Record<string, unknown>,
  keys: readonly string[],
): Record<string, string> {
  const values: Record<string, string> = {};
  for (const key of keys) {
    values[key] = typeof raw[key] === 'string' ? (raw[key] as string) : '';
  }
  return values;
}

const LOGIN_KEYS = ['username', 'password'] as const;
const REGISTER_KEYS = ['username', 'email', 'password', 'confirmPassword', 'telegramId'] as const;

/** Wraps a single validation message into the parse result shape. */
function toParseResult(values: Record<string, string>, error: string | null): AuthFormParseResult {
  if (error) return { ok: false, errors: { '': error } };
  return { ok: true, value: values };
}

/**
 * Login form schema: both fields optional at the schema layer because the
 * React login UX reports missing credentials as one form-level banner, not
 * per-field errors. The parse hook carries the rule.
 */
export const loginFormSchema = object<LoginFormValues>({
  username: string().optional(),
  password: string().optional(),
});

/** Register form schema; rules live in the parse hook (banner UX parity). */
export const registerFormSchema = object<RegisterFormValues>({
  username: string().optional(),
  email: string().optional(),
  password: string().optional(),
  confirmPassword: string().optional(),
  telegramId: string().optional(),
});

/**
 * Boundary parser for the login form: presence rule only, message keyed to
 * the form-level banner path.
 *
 * @param raw unknown payload (form values or external data)
 * @return parsed values, or the missing-credentials message
 */
export function parseLoginForm(raw: unknown): AuthFormParseResult {
  const record = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const values = normalizeValues(record, LOGIN_KEYS);
  return toParseResult(values, firstLoginError(values));
}

/**
 * Boundary parser for the register form: reproduces the React validateForm
 * rules and messages in check order, reported on the banner path.
 *
 * @param raw unknown payload (form values or external data)
 * @return parsed values, or the first failing validation message
 */
export function parseRegisterForm(raw: unknown): AuthFormParseResult {
  const record = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const values = normalizeValues(record, REGISTER_KEYS);
  return toParseResult(values, firstRegisterError(values as RegisterFormValues));
}
