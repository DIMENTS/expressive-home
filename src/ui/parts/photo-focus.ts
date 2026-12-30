import { LitElement, css, html, nothing } from 'lit';
import { t as dutch, type Translate } from '../../i18n';
import type { Focus } from '../../layout/types';
import { cropOf, type Size } from '../model/photo-math';
import { SLIDER_SEND_MS, createThrottle } from '../model/slider-math';
import './photo';
import { sharedStyles } from './shared-styles';

/** How far one press of an arrow goes, in percent. */
const STEP = 5;
/** The shape a photo gets while its size is not known: that of most cameras. */
const USUAL = 3 / 2;

const inside = (percent: number): number => Math.min(100, Math.max(0, Math.round(percent)));
const same = (one: Focus, other: Focus): boolean => one[0] === other[0] && one[1] === other[1];

/**
 * A whole photo to point at what has to stay in view: a tap or a drag puts the ring there, and so do the keys. The frame
 * in it is what a narrow screen shows of the photo then. Reports `slide` now and then while it is dragged and `commit` when
 * that is done and for every key, both with { value }.
 */
export class MhPhotoFocus extends LitElement {
  static override properties = {
    t: { attribute: false },
    src: { attribute: false },
    photo: { attribute: false },
    frame: { attribute: false },
    value: { attribute: false },
    held: { state: true },
  };

  declare t: Translate;
  declare src: string | null;
  /** The size of the photo; 0 by 0 while that is not known. */
  declare photo: Size;
  /** The shape in which the photo is seen elsewhere; null: that is not known, and there is only the ring. */
  declare frame: Size | null;
  declare value: Focus;
  /** Where the pointer has it while it is dragged; a value from outside does not move it meanwhile. */
  private declare held: Focus | null;
  /** The pointer that drags it, how far beside the middle of the ring that took it, and where it was then. */
  private grip: { pointer: number; x: number; y: number; from: Focus } | null = null;
  /** A finger came down beside the ring: it can be a tap or the start of scrolling, and only a tap gives a click. */
  private tapping = false;
  private readonly throttle = createThrottle(() => { this.tell('slide'); }, SLIDER_SEND_MS, {
    now: () => Date.now(),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (handle) => { clearTimeout(handle as ReturnType<typeof setTimeout>); },
  });

  constructor() {
    super();
    this.t = dutch;
    this.src = null;
    this.photo = { width: 0, height: 0 };
    this.frame = null;
    this.value = [50, 50];
    this.held = null;
  }

  static override styles = [sharedStyles, css`
    /* the ring of the focus around it is not cut off at the top of a window */
    :host { display: block; padding-block: var(--space-2); }
    .area {
      position: relative; box-sizing: border-box; width: min(100%, calc(var(--photo-preview-height) * var(--_ratio))); aspect-ratio: var(--_ratio); margin-inline: auto;
      cursor: crosshair; touch-action: manipulation; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
      border-radius: var(--photo-preview-radius); background: var(--c-surface-container-high);
    }
    .area:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
    .cut { position: absolute; inset: 0; overflow: hidden; border-radius: inherit; }
    .frame {
      position: absolute; box-sizing: border-box; left: calc(var(--_left) * 1%); top: calc(var(--_top) * 1%); width: calc(var(--_wide) * 1%); height: calc(var(--_high) * 1%); pointer-events: none;
      border: calc(var(--photo-focus-ring) / 2) solid var(--photo-focus-fg); border-radius: var(--shape-sm); background: color-mix(in srgb, var(--photo-focus-fg) var(--state-hover), transparent);
      box-shadow: 0 0 0 calc(var(--photo-focus-ring) / 4) var(--photo-focus-edge), inset 0 0 0 calc(var(--photo-focus-ring) / 4) var(--photo-focus-edge);
    }
    /* it stays whole at the edge; a finger on it takes it along and does not scroll */
    .ring {
      position: absolute; box-sizing: border-box; width: var(--photo-focus-size); height: var(--photo-focus-size); touch-action: none; cursor: grab;
      left: clamp(0px, calc(var(--_x) - var(--photo-focus-size) / 2), calc(100% - var(--photo-focus-size)));
      top: clamp(0px, calc(var(--_y) - var(--photo-focus-size) / 2), calc(100% - var(--photo-focus-size)));
      border: var(--photo-focus-ring) solid var(--photo-focus-fg); border-radius: var(--shape-full);
      box-shadow: 0 0 0 calc(var(--photo-focus-ring) / 2) var(--photo-focus-edge), inset 0 0 0 calc(var(--photo-focus-ring) / 2) var(--photo-focus-edge);
    }
  `];

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.throttle.cancel();
    [this.grip, this.held, this.tapping] = [null, null, false];
  }

  private get at(): Focus {
    return this.held ?? this.value;
  }

  private tell(type: 'slide' | 'commit'): void {
    this.dispatchEvent(new CustomEvent<{ value: Focus }>(type, { detail: { value: this.at }, bubbles: true, composed: true }));
  }

  private put(value: Focus): void {
    if (same(value, this.value)) return;
    this.value = value;
    this.tell('commit');
  }

  /** The place on the photo under the pointer, or null while the photo has no size. */
  private under(event: MouseEvent, beside = { x: 0, y: 0 }): Focus | null {
    const { left, top, width, height } = this.renderRoot.querySelector('.area')!.getBoundingClientRect();
    if (width <= 0 || height <= 0) return null;
    return [inside(((event.clientX - beside.x - left) / width) * 100), inside(((event.clientY - beside.y - top) / height) * 100)];
  }

  private move(to: Focus | null): void {
    if (to === null || same(to, this.at)) return;
    this.held = to;
    this.throttle.push(0);
  }

  private onDown(event: PointerEvent): void {
    this.tapping = false;
    if (event.button > 0 || !event.isPrimary || this.grip) return;
    const ring = (event.target as Element).closest('.ring');
    const area = event.currentTarget as HTMLElement;
    if (!ring && (event.pointerType === 'touch' || event.pointerType === 'pen')) { this.tapping = true; return; }
    try { area.setPointerCapture(event.pointerId); } catch { /* not every environment supports capture */ }
    const { left, top, width, height } = area.getBoundingClientRect();
    const [x, y] = this.value;
    this.grip = { pointer: event.pointerId, x: ring ? event.clientX - left - (x / 100) * width : 0, y: ring ? event.clientY - top - (y / 100) * height : 0, from: this.value };
    this.held = this.value;
    this.move(this.under(event, this.grip));
  }

  private onMove(event: PointerEvent): void {
    if (this.grip?.pointer === event.pointerId) this.move(this.under(event, this.grip));
  }

  private onEnd(event: PointerEvent): void {
    const { grip } = this;
    if (grip?.pointer !== event.pointerId) return;
    // what the browser takes away has no place of its own
    const to = (event.type === 'pointerup' ? this.under(event, grip) : null) ?? this.at;
    this.throttle.cancel();
    [this.grip, this.held, this.value] = [null, null, to];
    if (!same(to, grip.from)) this.tell('commit');
  }

  private onClick(event: MouseEvent): void {
    if (!this.tapping) return;
    this.tapping = false;
    const to = this.under(event);
    if (to) this.put(to);
  }

  private onKey(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey || this.grip) return;
    const [x, y] = this.value;
    const to = ({
      ArrowLeft: [x - STEP, y], ArrowRight: [x + STEP, y], ArrowUp: [x, y - STEP], ArrowDown: [x, y + STEP],
      Home: [0, y], End: [100, y], PageUp: [x, 0], PageDown: [x, 100],
    } as Partial<Record<string, Focus>>)[event.key];
    if (!to) return;
    event.preventDefault();
    this.put([inside(to[0]), inside(to[1])]);
  }

  /** The part of the photo that is seen elsewhere, in percent; null where that is not known. */
  private get crop(): readonly [name: string, percent: number][] | null {
    const { photo, frame } = this;
    if (!frame || photo.width <= 0 || photo.height <= 0) return null;
    const { x, y, width, height } = cropOf(photo, frame, this.at);
    return [['--_left', x * 100], ['--_top', y * 100], ['--_wide', width * 100], ['--_high', height * 100]];
  }

  protected override updated(): void {
    const { photo: { width, height }, at: [x, y], style } = this;
    // through the CSSOM: the content security policy allows no style attribute
    style.setProperty('--_ratio', String(width > 0 && height > 0 ? width / height : USUAL));
    style.setProperty('--_x', `${x}%`);
    style.setProperty('--_y', `${y}%`);
    for (const [name, percent] of this.crop ?? []) style.setProperty(name, String(percent));
  }

  override render() {
    const { t, at: [x, y] } = this;
    return html`<div class="area" role="slider" tabindex="0" aria-label=${t('backdrop.focusLabel')} aria-valuemin="0" aria-valuemax="100" aria-valuenow=${x} aria-valuetext=${t('backdrop.focusAt', { x, y })}
      @pointerdown=${(event: PointerEvent) => { this.onDown(event); }} @pointermove=${(event: PointerEvent) => { this.onMove(event); }} @pointerup=${(event: PointerEvent) => { this.onEnd(event); }}
      @pointercancel=${(event: PointerEvent) => { this.onEnd(event); }} @click=${(event: MouseEvent) => { this.onClick(event); }} @keydown=${(event: KeyboardEvent) => { this.onKey(event); }}>
      <div class="cut"><mh-photo .src=${this.src}></mh-photo>${this.crop ? html`<span class="frame"></span>` : nothing}</div><span class="ring"></span></div>`;
  }
}

if (!customElements.get('mh-photo-focus')) customElements.define('mh-photo-focus', MhPhotoFocus);

declare global {
  interface HTMLElementTagNameMap { 'mh-photo-focus': MhPhotoFocus }
}
