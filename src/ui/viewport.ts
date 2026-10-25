/**
 * Keyboard-aware viewport sizing.
 *
 * The app shell is a fixed-height column (header / disclaimer / scrolling
 * transcript / docked composer). That only works on a phone if "the height"
 * means *the part of the screen you can actually see* — and when the on-screen
 * keyboard opens, that is smaller than the layout viewport.
 *
 * Two mechanisms cover it, deliberately both:
 *
 *  1. `interactive-widget=resizes-content` in the viewport meta. Where it is
 *     honoured (Chrome/Android) the layout viewport itself shrinks when the
 *     keyboard opens, so `100dvh` is already correct and this module changes
 *     nothing.
 *  2. `window.visualViewport`. Everywhere else — notably iOS Safari, which
 *     ignores `interactive-widget` — the layout viewport does *not* shrink,
 *     and the only honest measure of the visible area is the visual viewport.
 *     We publish its height as `--app-block-size`, which the stylesheet uses
 *     in preference to `100dvh`.
 *
 * Pinch-zoom also shrinks the visual viewport, and re-laying the app out
 * because someone zoomed in would fight the reader — so a scale above 1
 * releases the override and lets `100dvh` take over again.
 *
 * The DOM surface is narrowed to `VisualViewportLike` so the whole thing is
 * testable without a browser; jsdom has no visualViewport at all.
 */

/** The slice of VisualViewport this module reads. */
export interface VisualViewportLike {
  height: number;
  scale?: number;
  addEventListener?(type: 'resize' | 'scroll', listener: () => void): void;
  removeEventListener?(type: 'resize' | 'scroll', listener: () => void): void;
}

export const APP_BLOCK_SIZE_PROPERTY = '--app-block-size';

/** Above this the user is zoomed in, so the visual viewport is not "the app". */
const MAX_UNZOOMED_SCALE = 1.05;

export interface ViewportSizerOptions {
  /** Element carrying the custom property; normally <html>. */
  root: HTMLElement;
  /** `window.visualViewport` in a browser, `null` where unsupported. */
  viewport?: VisualViewportLike | null;
  /**
   * Fired after every sync, whether or not the published value changed — the
   * shell has to re-pin its scroll position when the visible area moves, and
   * a keyboard opening on Android changes the layout viewport without ever
   * changing what this module publishes.
   */
  onResize?(): void;
}

export interface ViewportSizer {
  /** Re-read the visual viewport and republish. Called on resize/scroll. */
  sync(): void;
  /** Current published value, or null when the override is released. */
  value(): number | null;
  stop(): void;
}

/**
 * Publishes the visible viewport height as a CSS custom property.
 *
 * With no visual viewport available this is inert by design: the property is
 * never set, and the stylesheet's `100dvh` fallback is what applies. An app
 * that failed to lay out because a browser lacked an optional API would be
 * strictly worse than one that used the older measure.
 */
export function createViewportSizer(options: ViewportSizerOptions): ViewportSizer {
  const { root, onResize } = options;
  const viewport = options.viewport ?? null;
  let published: number | null = null;

  const sync = (): void => {
    if (viewport !== null) {
      const zoomed = (viewport.scale ?? 1) > MAX_UNZOOMED_SCALE;
      const height = Math.round(viewport.height);
      if (zoomed || !Number.isFinite(height) || height <= 0) {
        if (published !== null) {
          root.style.removeProperty(APP_BLOCK_SIZE_PROPERTY);
          published = null;
        }
      } else if (published !== height) {
        published = height;
        root.style.setProperty(APP_BLOCK_SIZE_PROPERTY, `${height}px`);
      }
    }
    onResize?.();
  };

  viewport?.addEventListener?.('resize', sync);
  // iOS scrolls the visual viewport rather than resizing the layout one when
  // the keyboard opens, so 'scroll' is the event that actually fires there.
  viewport?.addEventListener?.('scroll', sync);
  sync();

  return {
    sync,
    value: () => published,
    stop() {
      viewport?.removeEventListener?.('resize', sync);
      viewport?.removeEventListener?.('scroll', sync);
      root.style.removeProperty(APP_BLOCK_SIZE_PROPERTY);
      published = null;
    },
  };
}

/** `window.visualViewport` where it exists, null where it does not. */
export function systemVisualViewport(): VisualViewportLike | null {
  const candidate = (globalThis as { visualViewport?: VisualViewportLike }).visualViewport;
  return candidate ?? null;
}
