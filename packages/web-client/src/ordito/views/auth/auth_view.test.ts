/**
 * Tests for the ordito auth view: login/register rendering, validation
 * banners matching the React messages, submit wiring into the auth state,
 * the remember-me flag, and the mode toggle.
 */

import { computed, signal } from '@orditojs/core';
import { userEvent, waitFor } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuthState, AuthToken } from './auth_state';
import { mountAuthView } from './auth_view';

/** Auth state stub: signals plus vi.fn actions. */
function stubState(): AuthState {
  return {
    token: signal<AuthToken | null>(null),
    isAuthenticated: computed(() => false),
    isAuthenticating: signal(false),
    login: vi.fn().mockResolvedValue(true),
    register: vi.fn().mockResolvedValue({ success: true }),
    logout: vi.fn(),
    hydrate: vi.fn(),
    checkTokenExpiration: vi.fn().mockReturnValue(false),
    dispose: vi.fn(),
  };
}

let state: AuthState;
let container: HTMLElement;

function mountView(): void {
  container = document.createElement('div');
  document.body.append(container);
  const dispose = mountAuthView(container, { state });
  mountedDisposers.push(dispose);
}

const mountedDisposers: Array<() => void> = [];

/** Text of the form-level error banner. */
function bannerText(): string {
  return container.querySelector('.oc-auth__error')?.textContent?.trim() ?? '';
}

/** Button whose text matches, or undefined. */
function buttonByText(text: string): HTMLButtonElement | undefined {
  for (const button of container.querySelectorAll('button')) {
    if (button.textContent?.trim() === text) return button as HTMLButtonElement;
  }
  return undefined;
}

/** Input inside the field wrapper labeled with the given text. */
function inputByLabel(label: string): HTMLInputElement {
  for (const wrapper of container.querySelectorAll('.oc-field')) {
    if (wrapper.querySelector('.oc-field__label')?.textContent?.startsWith(label)) {
      return wrapper.querySelector('input') as HTMLInputElement;
    }
  }
  throw new Error(`no field labeled "${label}"`);
}

/**
 * Submits via a dispatched cancelable submit event: requestSubmit applies
 * native constraint validation (a type="email" input would block the event
 * before the handler), while the React tests submit via fireEvent for the
 * same reason.
 */
function submitForm(): void {
  const form = container.querySelector('form') as HTMLFormElement;
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
}

beforeEach(() => {
  state = stubState();
});

afterEach(() => {
  for (const dispose of mountedDisposers.splice(0)) dispose();
  container?.remove();
});

describe('login screen', () => {
  it('renders the header, fields, checkbox and submit button', () => {
    mountView();

    expect(container.textContent).toContain('Sign in to Eddo App');
    expect(inputByLabel('Username')).toBeTruthy();
    expect(inputByLabel('Password')).toBeTruthy();
    expect(container.querySelector('input[type="checkbox"]')).toBeTruthy();
    expect(buttonByText('Sign in')).toBeTruthy();
    expect(buttonByText('Create account')).toBeTruthy();
  });

  it('blocks an empty submit with the React message', async () => {
    mountView();

    submitForm();
    await waitFor(() => expect(bannerText()).toBe('Please enter both username and password'));

    expect(state.login).not.toHaveBeenCalled();
  });

  it('calls login with the form values and rememberMe=false', async () => {
    mountView();

    await userEvent.type(inputByLabel('Username'), 'testuser');
    await userEvent.type(inputByLabel('Password'), 'password123');
    submitForm();

    await waitFor(() => expect(state.login).toHaveBeenCalledWith('testuser', 'password123', false));
    expect(bannerText()).toBe('');
  });

  it('passes rememberMe=true when the checkbox is checked', async () => {
    mountView();

    await userEvent.type(inputByLabel('Username'), 'testuser');
    await userEvent.type(inputByLabel('Password'), 'password123');
    const checkbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change', { bubbles: true }));
    submitForm();

    await waitFor(() => expect(state.login).toHaveBeenCalledWith('testuser', 'password123', true));
  });

  it('shows "Invalid credentials" when login fails', async () => {
    vi.mocked(state.login).mockResolvedValue(false);
    mountView();

    await userEvent.type(inputByLabel('Username'), 'testuser');
    await userEvent.type(inputByLabel('Password'), 'wrong');
    submitForm();

    await waitFor(() => expect(bannerText()).toBe('Invalid credentials'));
  });
});

describe('mode toggle', () => {
  it('switches to register and back, resetting the banner', async () => {
    mountView();

    submitForm();
    await waitFor(() => expect(bannerText()).toBe('Please enter both username and password'));
    await userEvent.click(buttonByText('Create account')!);

    expect(container.textContent).toContain('Create your Eddo App account');
    expect(bannerText()).toBe('');
    expect(inputByLabel('Confirm Password')).toBeTruthy();

    await userEvent.click(buttonByText('Sign in')!);
    expect(container.textContent).toContain('Sign in to Eddo App');
  });
});

describe('register screen', () => {
  async function openRegister(): Promise<void> {
    mountView();
    await userEvent.click(buttonByText('Create account')!);
  }

  it('blocks an empty submit with the required-fields message', async () => {
    await openRegister();

    submitForm();
    await waitFor(() => expect(bannerText()).toBe('Please fill in all required fields'));
    expect(state.register).not.toHaveBeenCalled();
  });

  it('enforces the username rule', async () => {
    await openRegister();
    await fillRegister({ username: 'ab' });

    submitForm();
    await waitFor(() =>
      expect(bannerText()).toBe(
        'Username must be 3-20 characters, letters, numbers, and underscores only',
      ),
    );
  });

  it('enforces the email rule', async () => {
    await openRegister();
    await fillRegister({ email: 'not-an-email' });

    submitForm();
    await waitFor(() => expect(bannerText()).toBe('Please enter a valid email address'));
  });

  it('enforces the password minimum', async () => {
    await openRegister();
    await fillRegister({ password: 'short', confirmPassword: 'short' });

    submitForm();
    await waitFor(() => expect(bannerText()).toBe('Password must be at least 8 characters long'));
  });

  it('enforces password confirmation', async () => {
    await openRegister();
    await fillRegister({ password: 'longenough', confirmPassword: 'different' });

    submitForm();
    await waitFor(() => expect(bannerText()).toBe('Passwords do not match'));
  });

  it('enforces the Telegram ID rule', async () => {
    await openRegister();
    await fillRegister({ telegramId: 'abc' });

    submitForm();
    await waitFor(() => expect(bannerText()).toBe('Telegram ID must be a valid number'));
  });

  it('calls register with numeric telegramId on success', async () => {
    await openRegister();
    await fillRegister({ telegramId: '12345' });

    submitForm();

    await waitFor(() =>
      expect(state.register).toHaveBeenCalledWith(
        'testuser',
        'test@example.com',
        'password123',
        12345,
      ),
    );
  });

  it('shows the server error when registration fails', async () => {
    vi.mocked(state.register).mockResolvedValue({
      success: false,
      error: 'Username already exists',
    });
    await openRegister();
    await fillRegister({});

    submitForm();

    await waitFor(() => expect(bannerText()).toBe('Username already exists'));
  });

  /** Types the valid base values plus overrides into the register form. */
  async function fillRegister(overrides: Partial<Record<string, string>>): Promise<void> {
    const values = {
      username: 'testuser',
      email: 'test@example.com',
      password: 'password123',
      confirmPassword: 'password123',
      telegramId: '',
      ...overrides,
    };
    await userEvent.type(inputByLabel('Username'), values.username);
    await userEvent.type(inputByLabel('Email'), values.email);
    await userEvent.type(inputByLabel('Password'), values.password);
    await userEvent.type(inputByLabel('Confirm Password'), values.confirmPassword);
    if (values.telegramId) {
      await userEvent.type(inputByLabel('Telegram ID'), values.telegramId);
    }
  }
});
