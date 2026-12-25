import { clamp, smooth } from './math';

const IDLE_MS = 1900, EASE_MS = 1600, FOLLOW = 4.2;

/** Pixels a key scrolls by, or null when it is not a scroll key. */
function keyDelta(e: KeyboardEvent): number | null {
  const page = innerHeight * .87;
  switch (e.key) {
    case 'ArrowDown': return 60;
    case 'ArrowUp': return -60;
    case 'PageDown': return page;
    case 'PageUp': return -page;
    case ' ': return e.shiftKey ? -page : page;
    case 'Home': return -Infinity;
    case 'End': return Infinity;
    default: return null;
  }
}
/** The sources list scrolls on its own, and Space presses a focused control. */
const ownsWheel = (t: EventTarget | null): boolean => t instanceof Element && t.closest('details ul') !== null;
const ownsKey = (e: KeyboardEvent): boolean => ownsWheel(e.target) || (e.key === ' ' && e.target instanceof Element && e.target.closest('button, summary, a') !== null);

/**
 * One position, two drivers. The page scrolls by itself until the visitor does; their scroll wins at once,
 * and the page takes over again from wherever they stopped. `position` is the smoothed result the scene follows.
 * Wheel and keys are applied here, not by the browser: its own scroll animation is cancelled by our writes, which swallowed the first press.
 */
export class Scroller {
  position = 0;
  playing: boolean;                      // the visitor's choice (pause button); idle resume only happens while true
  private held = false;                  // finger or mouse button is down
  private lastInput = -Infinity;
  private exact = 0;                     // sub-pixel scroll offset; browsers round window.scrollY
  private wrote = -1;

  constructor(private readonly seconds: number, autoplay: boolean, private readonly onChange: () => void) {
    this.playing = autoplay;
    const input = (): void => { this.lastInput = performance.now(); };
    addEventListener('wheel', e => {
      if (e.ctrlKey || ownsWheel(e.target)) return;            // ctrl + wheel is zoom
      e.preventDefault();
      this.nudge(e.deltaY * (e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 18 : e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? innerHeight : 1));
    }, { passive: false });
    addEventListener('touchstart', () => { this.held = true; input(); }, { passive: true });
    addEventListener('touchmove', input, { passive: true });
    for (const end of ['touchend', 'touchcancel'] as const) addEventListener(end, e => { this.held = e.touches.length > 0; input(); }, { passive: true });
    addEventListener('keydown', e => {
      const delta = keyDelta(e);
      if (delta === null || e.ctrlKey || e.altKey || e.metaKey || ownsKey(e)) return;
      e.preventDefault(); this.nudge(delta);
    });
    // Anything that moved the page and was not us: scrollbar, momentum, find-in-page, assistive tech.
    addEventListener('scroll', () => { if (Math.abs(scrollY - this.wrote) > 1.5) input(); }, { passive: true });
    this.exact = scrollY; this.position = this.range > 0 ? clamp(scrollY / this.range) : 0;
  }

  private get range(): number { return document.documentElement.scrollHeight - innerHeight; }
  /** True while the page is moving itself. */
  get auto(): boolean { return this.playing && !this.held && performance.now() - this.lastInput > IDLE_MS; }

  toggle(): void { this.playing = !this.playing; if (this.playing) this.lastInput = -Infinity; this.onChange(); }

  /** Jump to a point of the dive. */
  seek(p: number, instant = false): void {
    this.write(p * this.range);
    if (instant) this.position = p;
  }

  private nudge(delta: number): void { this.lastInput = performance.now(); this.write(this.exact + delta); }
  private write(y: number): void { this.exact = clamp(y, 0, this.range); scrollTo({ top: this.exact, behavior: 'instant' }); this.wrote = scrollY; }

  /** Advance by dt seconds. */
  step(dt: number): void {
    const range = this.range;
    if (range <= 0) return;
    if (this.auto && this.exact < range) {
      const ease = smooth(0, EASE_MS, performance.now() - this.lastInput - IDLE_MS);
      this.write(this.exact + ease * dt * range / this.seconds);
    } else if (Math.abs(scrollY - this.exact) > 1.5) this.exact = scrollY;      // moved by touch or the scrollbar
    this.position += (clamp(this.exact / range) - this.position) * (1 - Math.exp(-dt * FOLLOW));
  }
}
