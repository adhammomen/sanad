// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import {
  createThemeController,
  nextPreference,
  readPreference,
  resolveTheme,
  STORAGE_KEY,
  writePreference,
  type DarkModeQuery,
} from './theme';

function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

describe('resolveTheme', () => {
  it('follows the OS when the preference is system', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });

  it('ignores the OS once a theme is chosen explicitly', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });
});

describe('readPreference', () => {
  it('defaults to system with no storage or no stored value', () => {
    expect(readPreference(null)).toBe('system');
    expect(readPreference(fakeStorage())).toBe('system');
  });

  it('reads a stored preference', () => {
    expect(readPreference(fakeStorage({ [STORAGE_KEY]: 'dark' }))).toBe('dark');
  });

  it('falls back to system for a corrupted stored value', () => {
    expect(readPreference(fakeStorage({ [STORAGE_KEY]: 'neon' }))).toBe('system');
  });

  it('survives storage that throws (private browsing)', () => {
    const throwing = {
      getItem() {
        throw new Error('SecurityError');
      },
    };
    expect(readPreference(throwing)).toBe('system');
  });
});

describe('writePreference', () => {
  it('clears the key when going back to system', () => {
    const storage = fakeStorage({ [STORAGE_KEY]: 'dark' });
    writePreference(storage, 'system');
    expect(storage.map.has(STORAGE_KEY)).toBe(false);
  });

  it('swallows storage errors', () => {
    const throwing = {
      setItem() {
        throw new Error('QuotaExceeded');
      },
      removeItem() {
        throw new Error('QuotaExceeded');
      },
    };
    expect(() => writePreference(throwing, 'dark')).not.toThrow();
  });
});

describe('nextPreference', () => {
  it('cycles system → light → dark → system', () => {
    expect(nextPreference('system')).toBe('light');
    expect(nextPreference('light')).toBe('dark');
    expect(nextPreference('dark')).toBe('system');
  });
});

describe('createThemeController', () => {
  function query(matches: boolean): DarkModeQuery & { fire(): void } {
    const listeners: Array<() => void> = [];
    return {
      matches,
      addEventListener: (_type, listener) => void listeners.push(listener),
      fire: () => listeners.forEach((l) => l()),
    };
  }

  it('applies the resolved theme to the root element on creation', () => {
    const root = document.createElement('html');
    createThemeController({ root, storage: fakeStorage(), darkModeQuery: query(true) });
    expect(root.dataset['theme']).toBe('dark');
  });

  it('persists an explicit choice and reports it back', () => {
    const root = document.createElement('html');
    const storage = fakeStorage();
    const onChange = vi.fn();
    const controller = createThemeController({
      root,
      storage,
      darkModeQuery: query(true),
      onChange,
    });

    controller.set('light');

    expect(root.dataset['theme']).toBe('light');
    expect(storage.map.get(STORAGE_KEY)).toBe('light');
    expect(onChange).toHaveBeenLastCalledWith('light', 'light');
  });

  it('reacts to an OS change while following the system', () => {
    const root = document.createElement('html');
    const media = query(false);
    createThemeController({ root, storage: fakeStorage(), darkModeQuery: media });
    expect(root.dataset['theme']).toBe('light');

    media.matches = true;
    media.fire();

    expect(root.dataset['theme']).toBe('dark');
  });

  it('ignores an OS change once the patient picked a theme', () => {
    const root = document.createElement('html');
    const media = query(false);
    const controller = createThemeController({
      root,
      storage: fakeStorage(),
      darkModeQuery: media,
    });
    controller.set('light');

    media.matches = true;
    media.fire();

    expect(root.dataset['theme']).toBe('light');
  });

  it('works with no matchMedia at all', () => {
    const root = document.createElement('html');
    const controller = createThemeController({ root, storage: null, darkModeQuery: null });
    expect(root.dataset['theme']).toBe('light');
    expect(controller.cycle()).toBe('light');
  });
});
