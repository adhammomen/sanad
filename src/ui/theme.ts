/**
 * Theme preference handling.
 *
 * Three states, not two: 'system' follows the OS setting and is the
 * default, so a patient who has dark mode on their phone gets it without
 * touching anything. An explicit choice is persisted and wins from then on.
 *
 * The resolution logic is kept as plain functions taking their inputs
 * explicitly (stored value, "does the OS prefer dark") so it is testable
 * without a browser; only `createThemeController` touches the DOM.
 */

export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export const STORAGE_KEY = 'sanad:theme';

/** Toggle order for the single cycling button in the header. */
export const PREFERENCE_CYCLE: readonly ThemePreference[] = ['system', 'light', 'dark'];

export const PREFERENCE_LABEL_AR: Record<ThemePreference, string> = {
  system: 'حسب النظام',
  light: 'فاتح',
  dark: 'داكن',
};

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark';
}

/** Anything unrecognised (or absent, or a storage that throws) → 'system'. */
export function readPreference(storage: Pick<Storage, 'getItem'> | null): ThemePreference {
  if (storage === null) return 'system';
  let raw: string | null;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    return 'system';
  }
  return isThemePreference(raw) ? raw : 'system';
}

export function writePreference(
  storage: Pick<Storage, 'setItem' | 'removeItem'> | null,
  preference: ThemePreference,
): void {
  if (storage === null) return;
  try {
    if (preference === 'system') storage.removeItem(STORAGE_KEY);
    else storage.setItem(STORAGE_KEY, preference);
  } catch {
    // Private-mode storage failures must not break the toggle.
  }
}

export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean,
): ResolvedTheme {
  if (preference === 'system') return systemPrefersDark ? 'dark' : 'light';
  return preference;
}

export function nextPreference(current: ThemePreference): ThemePreference {
  const index = PREFERENCE_CYCLE.indexOf(current);
  return PREFERENCE_CYCLE[(index + 1) % PREFERENCE_CYCLE.length] ?? 'system';
}

/** The minimum of MediaQueryList this module needs; jsdom has no matchMedia. */
export interface DarkModeQuery {
  matches: boolean;
  addEventListener?(type: 'change', listener: () => void): void;
}

export interface ThemeControllerOptions {
  root: HTMLElement;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  darkModeQuery?: DarkModeQuery | null;
  /** Called after every apply, so the UI can relabel the toggle button. */
  onChange?(preference: ThemePreference, resolved: ResolvedTheme): void;
}

export interface ThemeController {
  preference(): ThemePreference;
  resolved(): ResolvedTheme;
  set(preference: ThemePreference): void;
  cycle(): ThemePreference;
}

/**
 * Applies the resolved theme to `data-theme` on the root element and keeps
 * it in sync with the OS while the preference is 'system'.
 */
export function createThemeController(options: ThemeControllerOptions): ThemeController {
  const { root, onChange } = options;
  const storage = options.storage ?? null;
  const query = options.darkModeQuery ?? null;
  let preference = readPreference(storage);

  const apply = (): void => {
    const resolved = resolveTheme(preference, query?.matches ?? false);
    root.dataset['theme'] = resolved;
    onChange?.(preference, resolved);
  };

  query?.addEventListener?.('change', () => {
    if (preference === 'system') apply();
  });

  apply();

  return {
    preference: () => preference,
    resolved: () => resolveTheme(preference, query?.matches ?? false),
    set(next: ThemePreference) {
      preference = next;
      writePreference(storage, next);
      apply();
    },
    cycle() {
      this.set(nextPreference(preference));
      return preference;
    },
  };
}
