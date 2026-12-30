import { LitElement, css, html, nothing } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import type { Focus } from '../layout/types';
import { FREE_STATE } from '../theme/css/parts';
import type { Rgba } from '../theme/legible';
import type { LightMap } from '../theme/photo-light';
import { setPhotoGround, spotsOf } from './model/photo-ground';
import { outerLayerStyles } from './parts/outer-layer';
import './parts/photo';
import { sharedStyles } from './parts/shared-styles';

/** A photo behind the page, or behind a section. `src`: null while that is not known, or the photo has to wait. `from`: who chose it, the theme or somebody for this dashboard. */
export interface PagePhoto { src: string | null; focus: Focus; from: 'theme' | 'layout' }

/** What is known of that photo, for who measures the texts on it: the number of its file, and how light it is; null for not (yet). */
export interface KnownPhoto { id: string; light: LightMap | null }

const differs = (now: PagePhoto | null, before: PagePhoto | null | undefined): boolean => now !== before
  && (!now || !before || now.src !== before.src || now.from !== before.from || now.focus.some((at, axis) => at !== before.focus[axis]));

/**
 * What lies under the whole page, as large as the window and cut off there: it stands still while the page moves over it, and
 * nobody hears or touches it. From below: the colour of the page, which the page itself has; a photo; what own CSS draws
 * (`page-backdrop`); and over a photo that is there a veil in the colour of the page. Each is an element of its own. A photo
 * that somebody chose for the dashboard goes before what a theme brings along: own CSS then draws nothing here.
 *
 * With `section` it lies in the box of that section, as large as whoever holds it makes it, and its veil is in the colour of it.
 */
export class MhBackdrop extends LitElement {
  static override properties = {
    free: { attribute: false },
    photo: { attribute: false, hasChanged: differs },
    veil: { attribute: false },
    known: { attribute: false, hasChanged: (now: KnownPhoto | null, before: KnownPhoto | null | undefined) => now?.id !== before?.id || now?.light !== before?.light },
    away: { attribute: false },
    section: { attribute: false },
    came: { state: true },
    attempt: { state: true },
  };

  /** Own CSS draws the page itself. */
  declare free: boolean;
  declare photo: PagePhoto | null;
  /** How strong the veil over the photo is, in percent. */
  declare veil: number;
  /** Null where nothing lies on it that is measured, such as on a card to choose it from. */
  declare known: KnownPhoto | null;
  /** Nobody sees the page: its photo is let go of. */
  declare away: boolean;
  /** The id of the section it lies in; null: under the whole page. */
  declare section: string | null;
  /** The photo is there to be seen. */
  private declare came: boolean;
  /** Counts how often a photo that did not come was asked for again. */
  private declare attempt: number;
  private failed = false;
  /** The photo that is shown, or waited for. */
  private wanted: string | null = null;

  constructor() {
    super();
    this.free = true;
    this.photo = null;
    this.veil = 0;
    this.known = null;
    this.away = false;
    this.section = null;
    this.came = false;
    this.attempt = 0;
  }

  static override styles = [sharedStyles, outerLayerStyles, css`
    :host { position: fixed; inset: 0; z-index: var(--layer-page-backdrop); overflow: clip; pointer-events: none; }
    .veil { position: absolute; inset: 0; background: var(--page-bg); opacity: var(--_veil); transition: opacity var(--motion-effects); }
    /* the two are seen through together: a section that can be seen through covers too little by itself */
    .veil > .own { position: absolute; inset: 0; background: var(--section-bg); transition: background-color var(--motion-effects); }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    this.setAttribute('aria-hidden', 'true');
    this.tellGround();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    setPhotoGround(this, null);
  }

  /** A photo that did not come may do so now, such as when the hub is there again. */
  askAgain(): void {
    if (this.failed) this.attempt += 1;
    this.failed = false;
  }

  /** The photo that the texts lie on, also while it is on its way or nobody sees the page: they are to be read once it is there. */
  private get ground(): KnownPhoto | null {
    return this.photo === null || this.photo.src === null || this.failed ? null : this.known;
  }

  /** The colours of the photo itself, without its veil, that can be the worst behind a text: none without a photo, null while nobody knows them. */
  photoGrounds(): readonly Rgba[] | null {
    const { ground } = this;
    return ground === null ? [] : ground.light && spotsOf(ground.light);
  }

  private tellGround(): void {
    const { ground, section } = this;
    // the same photo under the same veil is another ground in another section: that has colours of its own
    setPhotoGround(this, ground && `${ground.id} ${this.veil}${ground.light ? ' light' : ''}${section === null ? '' : ` in ${section}`}`);
  }

  protected override willUpdate(): void {
    const wanted = this.away ? null : this.photo?.src ?? null;
    if (wanted !== this.wanted) this.came = this.failed = false;
    this.wanted = wanted;
  }

  protected override updated(): void {
    this.shadowRoot!.querySelector<HTMLElement>('.veil')?.style.setProperty('--_veil', `${this.veil / 100}`);
    this.tellGround();
  }

  private told(came: boolean, src: string): void {
    if (src !== this.wanted) return;
    this.came = came;
    this.failed = !came;
    this.tellGround();
  }

  override render() {
    const { photo, section } = this;
    return html`${photo ? keyed(this.attempt, html`<mh-photo ?eager=${section === null} .src=${photo.src} .focusPoint=${photo.focus} ?away=${this.away}
        @photo-shown=${(event: CustomEvent<{ src: string }>) => this.told(true, event.detail.src)} @photo-failed=${(event: CustomEvent<{ src: string }>) => this.told(false, event.detail.src)}></mh-photo>`) : nothing}
      ${this.free && photo?.from !== 'layout' ? html`<div class="outer" part=${`page-backdrop ${FREE_STATE}`}></div>` : nothing}
      ${!photo ? nothing : section === null ? html`<div class="veil" ?hidden=${!this.came}></div>` : html`<div class="veil" ?hidden=${!this.came}><div class="own"></div></div>`}`;
  }
}

/** How much longer than it takes a fade is waited for, as a part of that time: it only starts with the next picture that is drawn. */
const PATIENCE = 1.2;

/** A time such as `1.2s` at the beginning of a token, in milliseconds; 0 for anything else. */
function timeOf(token: string): number {
  const [, amount, unit] = /^\s*([\d.]+)(m?s)\b/.exec(token) ?? [];
  return amount === undefined ? 0 : Number(amount) * (unit === 's' ? 1000 : 1) || 0;
}

/** What takes the layer away of a page that is fading. */
const fading = new WeakMap<Document, () => void>();

/**
 * Lets the page go over from the background it had into the one it has now, by one layer with the old one that fades away:
 * right above the colour of the page, and under a photo, a drawing and everything else. The background of a page runs over its
 * whole height and moves along with it, and so does this. `before`: that background as it was drawn, read before the change.
 * Gives back what takes the layer away at once. Whether to fade at all is for the caller to say, such as not with less movement.
 */
export function fadePage(doc: Document, before: string): () => void {
  fading.get(doc)?.();
  const root = doc.documentElement;
  const takes = timeOf(getComputedStyle(root).getPropertyValue('--motion-live'));
  if (takes === 0) return () => {};
  const { height } = root.getBoundingClientRect();
  const layer = doc.createElement('div');
  layer.setAttribute('aria-hidden', 'true');
  layer.style.background = before;
  Object.assign(layer.style, {
    position: 'absolute', top: '0', left: '0', right: '0', zIndex: 'var(--layer-page-backdrop)', pointerEvents: 'none',
    // it is drawn anew for every height of the page, also below one that is lower than the window
    height: `${height}px`, paddingBottom: `${Math.max(0, root.clientHeight - height)}px`, backgroundOrigin: 'content-box',
    opacity: '1', transition: 'opacity var(--motion-live)',
  });
  // the first in the page, for of two at the same depth the last lies on top
  doc.body.prepend(layer);
  // drawn whole once, or there is nothing to fade from
  void layer.offsetHeight;
  layer.style.opacity = '0';
  const clear = (): void => {
    clearTimeout(timer);
    layer.remove();
    if (fading.get(doc) === clear) fading.delete(doc);
  };
  // a page that nobody sees may never tell that it is done
  const timer = setTimeout(clear, takes * PATIENCE);
  layer.addEventListener('transitionend', clear);
  fading.set(doc, clear);
  return clear;
}

if (!customElements.get('mh-backdrop')) customElements.define('mh-backdrop', MhBackdrop);

declare global {
  interface HTMLElementTagNameMap { 'mh-backdrop': MhBackdrop }
}
