// @vitest-environment jsdom
/**
 * The visual-viewport sizer. This is the module that keeps the composer above
 * an open keyboard on browsers that ignore `interactive-widget`, so its edge
 * cases (no API at all, pinch-zoom, repeated identical resizes) are worth
 * pinning down without a browser.
 */
import { describe, expect, it } from 'vitest';
import {
  APP_BLOCK_SIZE_PROPERTY,
  createViewportSizer,
  systemVisualViewport,
  type VisualViewportLike,
} from './viewport';

/** A controllable stand-in for window.visualViewport. */
function fakeViewport(height: number, scale = 1) {
  const listeners: Array<() => void> = [];
  const viewport: VisualViewportLike & { height: number; scale: number } = {
    height,
    scale,
    addEventListener(_type, listener) {
      listeners.push(listener);
    },
    removeEventListener(_type, listener) {
      const index = listeners.indexOf(listener);
      if (index >= 0) listeners.splice(index, 1);
    },
  };
  return {
    viewport,
    listenerCount: () => listeners.length,
    resizeTo(next: number, nextScale = viewport.scale) {
      viewport.height = next;
      viewport.scale = nextScale;
      for (const listener of [...listeners]) listener();
    },
  };
}

function root(): HTMLElement {
  return document.createElement('div');
}

describe('createViewportSizer', () => {
  it('publishes the visible height as a custom property', () => {
    const element = root();
    const { viewport } = fakeViewport(844);
    const sizer = createViewportSizer({ root: element, viewport });
    expect(element.style.getPropertyValue(APP_BLOCK_SIZE_PROPERTY)).toBe('844px');
    expect(sizer.value()).toBe(844);
  });

  it('follows the viewport shrinking when the keyboard opens', () => {
    const element = root();
    const fake = fakeViewport(844);
    createViewportSizer({ root: element, viewport: fake.viewport });
    // An on-screen keyboard takes roughly half a phone screen.
    fake.resizeTo(420);
    expect(element.style.getPropertyValue(APP_BLOCK_SIZE_PROPERTY)).toBe('420px');
    fake.resizeTo(844);
    expect(element.style.getPropertyValue(APP_BLOCK_SIZE_PROPERTY)).toBe('844px');
  });

  it('does nothing at all when the browser has no visual viewport', () => {
    const element = root();
    const sizer = createViewportSizer({ root: element, viewport: null });
    // Inert on purpose: the stylesheet's 100dvh fallback must be what wins,
    // rather than the layout collapsing because an optional API is missing.
    expect(element.getAttribute('style')).toBeNull();
    expect(sizer.value()).toBeNull();
  });

  it('releases the override while the user is pinch-zoomed in', () => {
    const element = root();
    const fake = fakeViewport(844);
    createViewportSizer({ root: element, viewport: fake.viewport });
    // Zooming shrinks the visual viewport too — but re-laying the app out
    // because someone zoomed to read something would fight the reader.
    fake.resizeTo(300, 2.5);
    expect(element.style.getPropertyValue(APP_BLOCK_SIZE_PROPERTY)).toBe('');
    fake.resizeTo(844, 1);
    expect(element.style.getPropertyValue(APP_BLOCK_SIZE_PROPERTY)).toBe('844px');
  });

  it('ignores a zero or nonsensical height instead of collapsing the shell', () => {
    const element = root();
    const fake = fakeViewport(844);
    createViewportSizer({ root: element, viewport: fake.viewport });
    fake.resizeTo(0);
    expect(element.style.getPropertyValue(APP_BLOCK_SIZE_PROPERTY)).toBe('');
    fake.resizeTo(Number.NaN);
    expect(element.style.getPropertyValue(APP_BLOCK_SIZE_PROPERTY)).toBe('');
  });

  it('rounds sub-pixel heights, and skips a write when nothing changed', () => {
    const element = root();
    const fake = fakeViewport(843.6);
    const sizer = createViewportSizer({ root: element, viewport: fake.viewport });
    expect(sizer.value()).toBe(844);
    fake.resizeTo(843.8);
    expect(sizer.value()).toBe(844);
    expect(element.style.getPropertyValue(APP_BLOCK_SIZE_PROPERTY)).toBe('844px');
  });

  it('listens on both resize and scroll', () => {
    // iOS Safari scrolls the visual viewport rather than resizing the layout
    // one when the keyboard opens, so 'scroll' is the event that fires there.
    const fake = fakeViewport(844);
    createViewportSizer({ root: root(), viewport: fake.viewport });
    expect(fake.listenerCount()).toBe(2);
  });

  it('unsubscribes and clears the property on stop', () => {
    const element = root();
    const fake = fakeViewport(844);
    const sizer = createViewportSizer({ root: element, viewport: fake.viewport });
    sizer.stop();
    expect(fake.listenerCount()).toBe(0);
    expect(element.style.getPropertyValue(APP_BLOCK_SIZE_PROPERTY)).toBe('');
    expect(sizer.value()).toBeNull();
  });

  it('survives a viewport object with no event support', () => {
    const element = root();
    const sizer = createViewportSizer({ root: element, viewport: { height: 640 } });
    expect(sizer.value()).toBe(640);
    expect(() => sizer.stop()).not.toThrow();
  });
});

describe('systemVisualViewport', () => {
  it('returns null where the API is absent', () => {
    // jsdom has no visualViewport, which is the branch worth pinning: this is
    // what every non-supporting browser hits.
    expect(systemVisualViewport()).toBeNull();
  });
});
