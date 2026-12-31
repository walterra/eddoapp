/**
 * ordito auth screens: login and register.
 *
 * Port of the React Login/Register components (src/components/login.tsx,
 * register.tsx). Fields bind through `createForm` + `@orditojs/ui-components`
 * `field()`; validation rules and messages live in auth_view_schema.ts and
 * match the React UX exactly (one form-level banner message). Submitting
 * calls the auth_state actions; the client gate swaps screens when the
 * token lands. The mode toggle replaces the React authMode state: each
 * mode mounts its own template, so switching resets the banner like the
 * React remount does.
 */

import {
  computed,
  createForm,
  html,
  mount as mountTemplate,
  signal,
  type FormApi,
  type Signal,
  type TemplateResult,
} from '@orditojs/core';
import { button, field } from '@orditojs/ui-components';

import { authState, type AuthState } from './auth_state';
import { ensureAuthStyles } from './auth_styles';
import {
  LOGIN_INVALID_CREDENTIALS_MESSAGE,
  loginFormSchema,
  parseLoginForm,
  parseRegisterForm,
  REGISTER_FALLBACK_MESSAGE,
  registerFormSchema,
  type LoginFormValues,
  type RegisterFormValues,
} from './auth_view_schema';

/** Which auth screen the mount shows. */
export type AuthMode = 'login' | 'register';

/** Dependency overrides for the auth view (tests inject a state stub). */
export interface AuthViewDeps {
  /** The auth state the form submits through (defaults to the singleton). */
  readonly state?: AuthState;
}

/** Internal deps shared by both mode templates. */
interface AuthScreenDeps {
  readonly state: AuthState;
  readonly switchMode: (mode: AuthMode) => void;
}

/** Screen chrome: centered full-viewport wrapper with a card. */
const SCREEN_CLASS =
  'flex min-h-screen items-center justify-center bg-neutral-50 dark:bg-neutral-900';
const CARD_CLASS = 'oc-auth-card w-full max-w-md rounded-lg bg-white p-6 shadow dark:bg-gray-800';
const HEADER_CLASS = 'text-xl font-medium text-neutral-900 dark:text-white';
const SUBHEADER_CLASS = 'mt-1 text-sm text-neutral-600 dark:text-neutral-400';
const TOGGLE_CLASS = 'text-primary-600 hover:underline';
const HINT_CLASS = 'mt-1 text-xs text-neutral-500 dark:text-neutral-400';

/** Renders the error banner paragraph (hidden while the message is empty). */
function errorBanner(banner: { (): string }): TemplateResult {
  return html`<p
    class="oc-auth__error text-error-700 dark:bg-error-900/30 dark:text-error-200 mb-4 rounded-lg p-4 text-sm"
    role="alert"
    hidden=${computed(() => (banner() === '' ? 'true' : undefined))}
  >
    ${computed(() => banner())}
  </p>`;
}

/** Builds the "Create account"/"Sign in" mode-toggle header. */
function modeHeader(copy: ModeHeaderCopy, deps: AuthScreenDeps): TemplateResult {
  return html`<div>
    <h3 class=${HEADER_CLASS}>${copy.title}</h3>
    <p class=${SUBHEADER_CLASS}>
      ${copy.prompt}
      <button type="button" class=${TOGGLE_CLASS} onclick=${() => deps.switchMode(copy.target)}>
        ${copy.actionLabel}
      </button>
    </p>
  </div>`;
}

/** Header copy for the mode-toggle header block. */
interface ModeHeaderCopy {
  readonly title: string;
  readonly prompt: string;
  readonly actionLabel: string;
  readonly target: AuthMode;
}

/**
 * Login remember-me checkbox bound to its signal.
 *
 * Workaround for walterra/ordito#124: field() has no checkbox (boolean)
 * field type, so the control is wired manually outside the form schema.
 */
function onRememberMeChange(target: Signal<boolean>): (event: Event) => void {
  return (event: Event): void => {
    const input = event.target;
    if (input instanceof HTMLInputElement) target.set(input.checked);
  };
}

/**
 * Login submit: validate, call authState.login, banner on failure. Double
 * submits are guarded with a local flag: `button()` takes static options
 * and `field()` exposes no disabled binding, so the button cannot be
 * disabled while authenticating.
 */
function createLoginSubmit(
  form: FormApi<LoginFormValues>,
  rememberMe: Signal<boolean>,
  deps: AuthScreenDeps,
  banner: { set(message: string): void },
): (event: Event) => Promise<void> {
  let submitting = false;
  return async (event: Event): Promise<void> => {
    event.preventDefault();
    if (submitting) return;
    submitting = true;
    try {
      const parsed = parseLoginForm(form.values());
      if (!parsed.ok) {
        banner.set(parsed.errors['']);
        return;
      }
      const success = await deps.state.login(
        parsed.value.username ?? '',
        parsed.value.password ?? '',
        rememberMe(),
      );
      if (!success) banner.set(LOGIN_INVALID_CREDENTIALS_MESSAGE);
    } finally {
      submitting = false;
    }
  };
}

/**
 * Register submit: validate, call authState.register, banner on failure.
 * Guards double submits with the same local flag as the login submit —
 * the kit `button()` has no disabled binding.
 */
function createRegisterSubmit(
  form: FormApi<RegisterFormValues>,
  deps: AuthScreenDeps,
  banner: { set(message: string): void },
): (event: Event) => Promise<void> {
  let submitting = false;
  return async (event: Event): Promise<void> => {
    event.preventDefault();
    if (submitting) return;
    submitting = true;
    try {
      const parsed = parseRegisterForm(form.values());
      if (!parsed.ok) {
        banner.set(parsed.errors['']);
        return;
      }
      const telegramId = parsed.value.telegramId
        ? parseInt(parsed.value.telegramId, 10)
        : undefined;
      const result = await deps.state.register(
        parsed.value.username ?? '',
        parsed.value.email ?? '',
        parsed.value.password ?? '',
        telegramId,
      );
      if (!result.success) banner.set(result.error || REGISTER_FALLBACK_MESSAGE);
    } finally {
      submitting = false;
    }
  };
}

/** The five register fields with labels, placeholders and hints. */
function registerFields(form: FormApi<RegisterFormValues>): TemplateResult {
  return html`<div class="space-y-4">
    ${field({
      form,
      name: 'username',
      label: 'Username *',
      placeholder: 'Enter your username',
      control: { autocomplete: 'username' },
    })}
    <p class=${HINT_CLASS}>3-20 characters, letters, numbers, and underscores only</p>
    ${field({
      form,
      name: 'email',
      label: 'Email *',
      type: 'email',
      placeholder: 'Enter your email',
      control: { autocomplete: 'email' },
    })}
    ${field({
      form,
      name: 'password',
      label: 'Password *',
      type: 'password',
      placeholder: 'Enter your password',
      control: { autocomplete: 'new-password' },
    })}
    <p class=${HINT_CLASS}>Minimum 8 characters</p>
    ${field({
      form,
      name: 'confirmPassword',
      label: 'Confirm Password *',
      type: 'password',
      placeholder: 'Confirm your password',
      control: { autocomplete: 'new-password' },
    })}
    ${field({
      form,
      name: 'telegramId',
      label: 'Telegram ID (optional)',
      placeholder: 'Enter your Telegram ID',
    })}
    <p class=${HINT_CLASS}>Optional: Link your Telegram account for bot integration</p>
  </div>`;
}

/** Builds the login screen template. */
function loginScreen(deps: AuthScreenDeps): TemplateResult {
  const form = createForm(loginFormSchema, {
    url: '/auth/login',
    method: 'POST',
    parse: parseLoginForm,
  });
  const rememberMe = signal<boolean>(false);
  const errorMessage = signal<string>('');
  return html`<div class=${SCREEN_CLASS}>
    <div class=${CARD_CLASS}>
      <form class="space-y-6" onsubmit=${createLoginSubmit(form, rememberMe, deps, errorMessage)}>
        ${modeHeader(
          {
            title: 'Sign in to Eddo App',
            prompt: "Don't have an account?",
            actionLabel: 'Create account',
            target: 'register',
          },
          deps,
        )}
        ${errorBanner(errorMessage)}
        ${field({
          form,
          name: 'username',
          label: 'Username',
          control: { autocomplete: 'username' },
        })}
        ${field({
          form,
          name: 'password',
          label: 'Password',
          type: 'password',
          control: { autocomplete: 'current-password' },
        })}
        <div class="flex items-center gap-2">
          <input type="checkbox" id="rememberMe" onchange=${onRememberMeChange(rememberMe)} />
          <label for="rememberMe">Remember me</label>
        </div>
        ${button({ children: 'Sign in', type: 'submit', variant: 'primary', class: 'w-full' })}
      </form>
    </div>
  </div>`;
}

/** Builds the register screen template. */
function registerScreen(deps: AuthScreenDeps): TemplateResult {
  const form = createForm(registerFormSchema, {
    url: '/auth/register',
    method: 'POST',
    parse: parseRegisterForm,
  });
  const errorMessage = signal<string>('');
  return html`<div class=${SCREEN_CLASS}>
    <div class=${CARD_CLASS}>
      <form class="space-y-6" onsubmit=${createRegisterSubmit(form, deps, errorMessage)}>
        ${modeHeader(
          {
            title: 'Create your Eddo App account',
            prompt: 'Already have an account?',
            actionLabel: 'Sign in',
            target: 'login',
          },
          deps,
        )}
        ${errorBanner(errorMessage)} ${registerFields(form)}
        ${button({
          children: 'Create account',
          type: 'submit',
          variant: 'primary',
          class: 'w-full',
        })}
      </form>
    </div>
  </div>`;
}

/**
 * Mounts the auth view (login screen with a register toggle) into a
 * container. Mode switches dispose and remount the active template, so the
 * banner and form values reset like the React remount.
 *
 * @param container the element the screen renders into
 * @param deps optional state overrides
 * @return dispose function tearing down the active template
 */
export function mountAuthView(container: Element, deps: AuthViewDeps = {}): () => void {
  ensureAuthStyles();
  const state = deps.state ?? authState;
  let disposeCurrent: (() => void) | undefined;
  const switchMode = (mode: AuthMode): void => {
    disposeCurrent?.();
    container.replaceChildren();
    const screen =
      mode === 'register'
        ? registerScreen({ state, switchMode })
        : loginScreen({ state, switchMode });
    disposeCurrent = mountTemplate(screen, container);
  };
  switchMode('login');
  return (): void => {
    disposeCurrent?.();
    disposeCurrent = undefined;
  };
}
