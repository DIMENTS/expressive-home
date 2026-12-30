import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import type { Focus } from '../../layout/types';
import { sharedStyles } from './shared-styles';

/**
 * Up to the height of a screen above and below the window a photo is held: then it is there before somebody scrolls to it.
 * In what scrolls by itself, such as a window over the page, up to the height of that. A browser that does not know this
 * margin loads a photo there once it comes into view.
 */
const NEAR = '100% 0px';

/** One for the whole page; there while a photo is watched. */
let observer: IntersectionObserver | null = null;
const watched = new Map<Element, (near: boolean) => void>();

/** Says of an element whether it is near the window, now and each time that changes. Returns how to stop. */
export function watchNear(element: Element, told: (near: boolean) => void): () => void {
  if (typeof IntersectionObserver !== 'function') {
    told(true);
    return () => {};
  }
  observer ??= new IntersectionObserver((entries) => {
    // what was seen before somebody stopped watching can still come in
    for (const { target, isIntersecting } of entries) watched.get(target)?.(isIntersecting);
  }, { rootMargin: NEAR, scrollMargin: NEAR });
  watched.set(element, told);
  observer.observe(element);
  return () => {
    watched.delete(element);
    observer?.unobserve(element);
    if (watched.size > 0) return;
    observer?.disconnect();
    observer = null;
  };
}

/** Waits until a picture can be drawn at once; an older browser only says when it is loaded. False: it cannot be shown. */
const decoded = (img: HTMLImageElement): Promise<boolean> => (typeof img.decode === 'function'
  ? img.decode().then(() => true, () => false)
  : new Promise((resolve) => {
    img.onload = () => resolve(true);
    img.onerror = () => resolve(false);
  }));

/**
 * One photo behind something: it fills whatever holds it, and nobody hears or touches it. It is seen only once it is
 * decoded, so nothing hitches, and it is let go of where nobody sees it, as a large one takes some 10 MB: while it is
 * `away`, off the page, or more than the height of a screen out of view. `eager`: it fills the screen, so it is always in
 * view. Tells `photo-shown` each time it is there and `photo-failed` when it cannot be, both with the `src` it is about.
 */
export class MhPhoto extends LitElement {
  static override properties = {
    src: { attribute: false },
    focusPoint: { attribute: false },
    fit: { type: String, reflect: true },
    away: { type: Boolean },
    eager: { type: Boolean },
    here: { state: true },
    near: { state: true },
    held: { state: true },
    shown: { state: true },
  };

  declare src: string | null;
  /** The point that stays in view where the photo does not fit, in percent; `focus` is what every element does. */
  declare focusPoint: Focus;
  declare fit: 'cover' | 'contain';
  declare away: boolean;
  declare eager: boolean;
  /** On the page. */
  private declare here: boolean;
  private declare near: boolean;
  /** The photo the browser has now, or is getting. */
  private declare held: string | null;
  private declare shown: boolean;
  /** Counts each time another photo is held, or none: what comes in of one before that is late. */
  private turn = 0;
  private stop: (() => void) | null = null;

  constructor() {
    super();
    this.src = null;
    this.focusPoint = [50, 50];
    this.fit = 'cover';
    this.away = false;
    this.eager = false;
    this.here = false;
    this.near = false;
    this.held = null;
    this.shown = false;
  }

  static override styles = [sharedStyles, css`
    :host { position: absolute; inset: 0; display: block; overflow: clip; pointer-events: none; }
    img { display: block; width: 100%; height: 100%; object-fit: cover; object-position: var(--_x) var(--_y); opacity: 0; }
    :host([fit="contain"]) img { object-fit: contain; }
    /* only when it comes: one that goes makes place at once, so that nothing is seen of the next while it loads */
    img.shown { opacity: 1; transition: opacity var(--motion-effects); }
  `];

  // what is only moved is off the page and on it again before anything is drawn, and stays as it is
  override connectedCallback(): void {
    super.connectedCallback();
    this.here = true;
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.here = false;
  }

  protected override willUpdate(): void {
    if (this.here && !this.eager) this.stop ??= watchNear(this, (near) => { this.near = near; });
    else {
      this.stop?.();
      this.stop = null;
      this.near = false;
    }
    const held = this.here && !this.away && (this.eager || this.near) ? this.src || null : null;
    if (held === this.held) return;
    // the element of the one before goes, but would fetch and keep its photo until it is cleaned up
    this.picture?.removeAttribute('src');
    this.held = held;
    this.shown = false;
    this.turn += 1;
  }

  protected override updated(changed: PropertyValues): void {
    const img = this.picture!;
    if (changed.has('focusPoint') || changed.has('held')) {
      const [x, y] = this.focusPoint;
      img.style.setProperty('--_x', `${x}%`);
      img.style.setProperty('--_y', `${y}%`);
    }
    if (changed.has('held') && this.held !== null) void this.load(img, this.held);
  }

  private get picture(): HTMLImageElement | null {
    return this.shadowRoot!.querySelector('img');
  }

  private async load(img: HTMLImageElement, src: string): Promise<void> {
    const { turn } = this;
    const ok = await decoded(img);
    if (turn !== this.turn) return;
    this.shown = ok;
    await this.updateComplete;
    if (turn === this.turn) this.dispatchEvent(new CustomEvent(ok ? 'photo-shown' : 'photo-failed', { detail: { src } }));
  }

  override render() {
    // an element of its own for each: one that has a photo already may answer for that one while the next is coming
    return keyed(this.turn, html`<img class=${this.shown ? 'shown' : ''} alt="" draggable="false" decoding="async" src=${this.held ?? nothing}>`);
  }
}

if (!customElements.get('mh-photo')) customElements.define('mh-photo', MhPhoto);

declare global {
  interface HTMLElementTagNameMap { 'mh-photo': MhPhoto }
}
