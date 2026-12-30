import { LitElement, css, html, nothing } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import type { Focus } from '../../layout/types';
import type { Area, LightMap } from '../../theme/photo-light';
import { REST_STEP } from '../model/frame-layout';
import { onPhoto, scaleIn, shareOnPhoto } from '../model/photo-math';
import { sharedStyles } from './shared-styles';
import './photo';

/** So long before its turn the next one is fetched and decoded, so that it can fade in on time; until then it takes no memory. */
export const FRAME_AHEAD_MS = 30_000;
/** One that did not come is asked for again after so long: a hub that was away can be back. */
const AGAIN_MS = 30_000;

/** A photo of the frame: where it is, null when the house cannot give it now, and its size, 0 when that is not known. */
export interface FramedPhoto {
  /** Which one it is: the same one can come again from elsewhere, as when the small version stood for it. */
  id: string;
  src: string | null; width: number; height: number;
  /** `cover`: it fills its place, and is cut. `contain`: all of it is seen, with black beside it. */
  fit: 'cover' | 'contain';
  /** The point that stays in view, or where it stands when all of it is seen, in percent; the middle when nothing is said. */
  focus?: Focus;
  /** How light it is in every place; null when nobody can tell, and nothing for as long as that has not been said. */
  light?: LightMap | null;
}
/** What is shown at one time: one photo, or two beside each other. The same key is the same slide. */
export interface FramedSlide { key: string; photos: readonly FramedPhoto[] }

/** A slide on the page. `came`: of each photo whether it is there, null while that is not known. */
interface Layer { id: number; slide: FramedSlide; came: (boolean | null)[]; on: boolean }

const MIDDLE: Focus = [50, 50];
/** So much of a place is all of it: what a sum leaves out is no edge that anybody sees. */
const ALL_OF_IT = 0.999;

/** Where a photo is in its place: all of that, or without the black beside it when it is seen whole. */
function drawnIn({ width, height, fit, focus = MIDDLE }: FramedPhoto, box: DOMRect): DOMRect {
  if (fit === 'cover' || !(width > 0 && height > 0)) return box;
  const scale = scaleIn({ width, height }, box, fit);
  const [wide, high] = [width * scale, height * scale];
  return new DOMRect(box.left + ((box.width - wide) * focus[0]) / 100, box.top + ((box.height - high) * focus[1]) / 100, wide, high);
}

/** The smallest box with all of these in it. */
function around(boxes: readonly DOMRect[]): DOMRect {
  const [left, top] = [Math.min(...boxes.map((box) => box.left)), Math.min(...boxes.map((box) => box.top))];
  return boxes.length > 0 ? new DOMRect(left, top, Math.max(...boxes.map((box) => box.right)) - left, Math.max(...boxes.map((box) => box.bottom)) - top) : new DOMRect();
}
const settled = (came: Layer['came']): boolean => came.every((one) => one !== null);

/**
 * The photos of a photo frame, over the whole of what holds it. `slide` is what is to be seen; it fades in over the one
 * before once it is decoded, and until then that one stays. `next` is fetched just before it is its turn (`until`). It
 * plans nothing itself. `dimmed`: under a veil that is almost black, and nothing is fetched ahead. `shift`: how far it is
 * moved, in steps; it is as much larger than the screen, so no edge of it is seen. Tells `slide-shown` when a slide begins
 * to be seen, when it is the only one, and when its photos come to stand elsewhere.
 */
export class MhPhotoFrame extends LitElement {
  static override properties = {
    slide: { attribute: false },
    next: { attribute: false },
    until: { attribute: false },
    dimmed: { type: Boolean, reflect: true },
    shift: { attribute: false, hasChanged: (one: MhPhotoFrame['shift'], other: MhPhotoFrame['shift']) => one?.x !== other?.x || one?.y !== other?.y },
  };

  declare slide: FramedSlide | null;
  declare next: FramedSlide | null;
  /** When it is the turn of the next, in milliseconds. */
  declare until: number;
  declare dimmed: boolean;
  declare shift: { x: number; y: number } | null;
  /** What is seen, the newest last; after that the one that is coming, if any. */
  private layers: Layer[] = [];
  /** What was asked for last and did not come, and when it is asked for again, unless it is given anew before that. */
  private failed: { slide: FramedSlide; until: number } | null = null;
  private count = 0;
  /** The slide that is seen was given anew: its photos can stand elsewhere. */
  private replaced = false;
  /** When it looks again at what is to be fetched. */
  private timer: { id: ReturnType<typeof setTimeout>; at: number } | null = null;

  constructor() {
    super();
    this.slide = null;
    this.next = null;
    this.until = 0;
    this.dimmed = false;
    this.shift = null;
  }

  static override styles = [sharedStyles, css`
    :host { position: absolute; inset: 0; display: block; overflow: clip; pointer-events: none; background: var(--frame-bg); }
    .photos { position: absolute; inset: calc(-1 * var(--rest-shift)); transform: translate(calc(var(--_x) * var(--rest-shift)), calc(var(--_y) * var(--rest-shift))); }
    .layer { position: absolute; inset: 0; background: var(--frame-bg); opacity: 0; }
    .layer.on { opacity: 1; transition: opacity var(--frame-crossfade); }
    .two > mh-photo { right: 50%; }
    .two > mh-photo:last-child { right: 0; left: 50%; }
    @media (orientation: portrait) {
      .two > mh-photo { right: 0; bottom: 50%; }
      .two > mh-photo:last-child { bottom: 0; left: 0; top: 50%; }
    }
    .veil { position: absolute; inset: 0; background: var(--frame-shade); opacity: 0; transition: opacity var(--motion-effects); }
    :host([dimmed]) .veil { opacity: var(--frame-alarm-veil); }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    document.addEventListener('visibilitychange', this.look);
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    document.removeEventListener('visibilitychange', this.look);
    this.unwind();
  }

  private readonly look = (): void => this.requestUpdate();

  private unwind(): void {
    if (this.timer !== null) clearTimeout(this.timer.id);
    this.timer = null;
  }

  private lookAt(at: number): void {
    if (this.timer !== null && this.timer.at <= at) return;
    this.unwind();
    this.timer = { id: setTimeout(this.look, at - Date.now()), at };
  }

  /** Somebody can see it: only then something is fetched. */
  private get seen(): boolean {
    return this.isConnected && document.visibilityState !== 'hidden';
  }

  protected override willUpdate(): void {
    this.unwind();
    const { slide, next, seen } = this;
    const shown = slide ? this.layers.filter(({ on }) => on) : [];
    const top = shown.at(-1);
    const there = top !== undefined && top.slide.key === slide?.key;
    if (there && top.slide !== slide) {
      top.slide = slide!;
      this.replaced = true;
    }
    let wanted = there ? null : slide;
    if (next && slide && next.key !== slide.key && !this.dimmed && seen) {
      const from = this.until - FRAME_AHEAD_MS;
      if (from > Date.now()) this.lookAt(from);
      // what is to be seen now comes first
      else wanted ??= next;
    }
    const coming = wanted && this.comes(wanted);
    if (coming && coming.slide === slide && settled(coming.came)) coming.on = true;
    this.layers = coming ? [...shown, coming] : shown;
  }

  /** The layer of a slide that is not seen yet; null when none of its photos came, or when nobody can see it now. */
  private comes(slide: FramedSlide): Layer | null {
    if (slide === this.failed?.slide && Date.now() < this.failed.until) {
      if (this.seen) this.lookAt(this.failed.until);
      return null;
    }
    const known = this.layers.find(({ on, slide: { key } }) => !on && key === slide.key);
    if (!known && !this.seen) return null;
    const layer = known ?? { id: this.count += 1, slide, came: slide.photos.map(({ src }) => (src ? null : false)), on: false };
    layer.slide = slide;
    if (layer.came.some((one) => one !== false)) return layer;
    this.failed = { slide, until: Date.now() + AGAIN_MS };
    if (this.seen) this.lookAt(this.failed.until);
    return null;
  }

  private came(layer: Layer, at: number, ok: boolean): void {
    layer.came[at] = ok;
    this.requestUpdate();
  }

  /** How far the photos are moved on the page now, in steps. */
  private moved = { x: 0, y: 0 };
  /** The layers that were seen after the last time it was drawn. */
  private readonly drawn = new WeakSet<Layer>();

  protected override updated(): void {
    const { x, y } = this.shift ?? { x: 0, y: 0 };
    this.style.setProperty('--_x', String(x));
    this.style.setProperty('--_y', String(y));
    this.moved = { x, y };
    if (this.replaced) this.tell();
    this.replaced = false;
    for (const [at, layer] of this.layers.entries()) {
      if (!layer.on || this.drawn.has(layer)) continue;
      this.drawn.add(layer);
      void this.fade(layer, this.shadowRoot!.querySelectorAll('.layer')[at]!);
    }
  }

  /** Until a layer is all there what lies under it is seen; after that nothing of it is, and it goes. */
  private async fade(layer: Layer, element: Element): Promise<void> {
    this.tell();
    const running = typeof element.getAnimations === 'function' ? element.getAnimations() : [];
    await Promise.allSettled(running.map(({ finished }) => finished));
    const at = this.layers.indexOf(layer);
    if (at < 0) return;
    // the next can have been due while this one was still coming
    this.requestUpdate();
    if (at < 1) return;
    this.layers = this.layers.slice(at);
    await this.updateComplete;
    this.tell();
  }

  private tell(): void {
    this.dispatchEvent(new CustomEvent('slide-shown'));
  }

  /**
   * The slides that are seen now, the newest last: more than one while that one fades in. Of each what of its photos lies
   * under a place of the window, and whether that is all of the place: beside a photo, and where one did not come, it is black.
   * It is as with nothing moved, so that the same place always has the same under it.
   */
  shown(place: DOMRect): { slide: FramedSlide; spots: { photo: FramedPhoto; area: Area }[]; whole: boolean; box: DOMRect }[] {
    const drawn = [...this.shadowRoot?.querySelectorAll('.layer') ?? []];
    return this.layers.flatMap(({ on, slide, came }, layer) => {
      if (!on || !drawn[layer]) return [];
      const parts = slide.photos.flatMap((photo, at) => {
        const { left, top, width, height } = drawn[layer]!.children[at]!.getBoundingClientRect();
        const box = new DOMRect(left - this.moved.x * REST_STEP, top - this.moved.y * REST_STEP, width, height);
        const known = box.width > 0 && box.height > 0;
        if (came[at] === false || (known && (place.right <= box.left || place.left >= box.right || place.bottom <= box.top || place.top >= box.bottom))) return [];
        const part = known
          ? { x: (place.left - box.left) / box.width, y: (place.top - box.top) / box.height, width: place.width / box.width, height: place.height / box.height }
          : { x: 0, y: 0, width: 1, height: 1 };
        const area = onPhoto(part, photo, box, photo.focus ?? MIDDLE, photo.fit);
        return area ? [{ photo, area, box: drawnIn(photo, box), share: shareOnPhoto(part, photo, box, photo.focus ?? MIDDLE, photo.fit) }] : [];
      });
      return [{ slide, spots: parts.map(({ photo, area }) => ({ photo, area })), whole: parts.reduce((sum, { share }) => sum + share, 0) > ALL_OF_IT, box: around(parts.map(({ box }) => box)) }];
    });
  }

  private renderLayer(layer: Layer) {
    const { slide: { photos }, came, on } = layer;
    // one after the other: two large ones that are decoded at the same moment are what a wall tablet hitches on
    return html`<div class="layer ${photos.length > 1 ? 'two' : ''} ${on ? 'on' : ''}">${photos.map((photo, at) => html`<mh-photo eager
      .src=${settled(came.slice(0, at)) ? photo.src : null} .focusPoint=${photo.focus ?? MIDDLE} fit=${photo.fit}
      @photo-shown=${() => this.came(layer, at, true)} @photo-failed=${() => this.came(layer, at, false)}></mh-photo>`)}</div>`;
  }

  override render() {
    if (!this.slide) return nothing;
    return html`<div class="photos">${repeat(this.layers, ({ id }) => id, (layer) => this.renderLayer(layer))}</div><div class="veil"></div>`;
  }
}

if (!customElements.get('mh-photo-frame')) customElements.define('mh-photo-frame', MhPhotoFrame);

declare global {
  interface HTMLElementTagNameMap { 'mh-photo-frame': MhPhotoFrame }
}
