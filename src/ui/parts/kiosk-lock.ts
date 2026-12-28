import { LitElement, css, html } from 'lit';
import { t as dutch, type Translate } from '../../i18n';
import { HELD_BUZZ_MS, HOLD_MOVE_PX } from './hold-dim';
import { sharedStyles } from './shared-styles';
import './icon';

/** Held this long, the lock asks whether kiosk mode goes off. */
export const KIOSK_HOLD_MS = 5000;
/** In how many steps it fills meanwhile: one a second. */
export const KIOSK_STEPS = 5;

/**
 * The way out of kiosk mode, where Settings stood in the bar: held five seconds it reports `kiosk-held` (for the question);
 * let go sooner it reports `kiosk-hint` (to say how). A key or a screen reader, whose click comes without a press, gets
 * the question at once. Against mistakes, not against intent: what truly closes is the role of the device.
 */
export class MhKioskLock extends LitElement {
  static override properties = {
    t: { attribute: false },
    bar: { type: String, reflect: true },
    holding: { type: Boolean, reflect: true },
  };
  declare t: Translate;
  /** The bar it stands in: the rail at the side, or the bar at the foot of a phone. */
  declare bar: 'rail' | 'nav';
  declare holding: boolean;

  private press: { id: number; x: number; y: number } | null = null;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private filling: ReturnType<typeof setInterval> | null = null;
  /** The click that ends a press is no click of its own. */
  private swallow = false;

  constructor() {
    super();
    this.t = dutch;
    this.bar = 'rail';
    this.holding = false;
  }

  static override styles = [sharedStyles, css`
    :host { display: contents; }
    button {
      all: unset; box-sizing: border-box; cursor: pointer; flex: none; display: grid; justify-items: center; align-content: center; gap: var(--space-4);
      min-width: var(--rail-item-min-width); min-height: var(--rail-item-height); border-radius: var(--shape-lg);
      font-size: var(--type-label-s-size); line-height: var(--type-label-s-line); font-weight: var(--weight-strong); color: var(--rail-item-fg);
      touch-action: manipulation; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent;
      --icon-size: var(--icon-l);
    }
    :host([bar='nav']) button { min-width: var(--nav-bar-item-min); height: var(--nav-bar-height); min-height: 0; padding: 0 var(--space-4); }
    button:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
    .indicator {
      position: relative; overflow: hidden; width: var(--rail-indicator-width); height: var(--rail-indicator-height); border-radius: var(--rail-indicator-radius);
      display: grid; place-items: center; transition: background-color var(--motion-effects);
    }
    button:hover .indicator { background: color-mix(in srgb, currentColor var(--state-hover), transparent); }
    .fill { position: absolute; inset: 0 auto 0 0; width: calc(var(--_part, 0) * 100%); background: var(--kiosk-hold-fill); opacity: 0; pointer-events: none; }
    :host([holding]) .fill { opacity: 1; transition: width var(--kiosk-step) linear; }
    mh-icon { position: relative; }
  `];

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.release(false);
  }

  private report(type: 'kiosk-held' | 'kiosk-hint'): void {
    this.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true }));
  }

  /** Ends the press; the click that follows it is none. */
  private release(swallow: boolean): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers = [];
    if (this.filling !== null) clearInterval(this.filling);
    this.filling = null;
    window.removeEventListener('pointerdown', this.onOther, true);
    if (!this.press) return;
    this.press = null;
    this.swallow = swallow;
    this.holding = false;
    this.style.setProperty('--_part', '0');
  }

  /** Another finger, anywhere, breaks it off. */
  private onOther = (event: PointerEvent): void => {
    if (this.press && event.pointerId !== this.press.id) this.release(true);
  };

  private onDown(event: PointerEvent): void {
    this.swallow = false;
    if (this.press || event.button > 0 || event.isPrimary === false) return;
    this.press = { id: event.pointerId, x: event.clientX, y: event.clientY };
    this.holding = true;
    let step = 1;
    const fill = (): void => this.style.setProperty('--_part', String(Math.min(1, step / KIOSK_STEPS)));
    fill();
    this.filling = setInterval(() => { step += 1; fill(); }, KIOSK_HOLD_MS / KIOSK_STEPS);
    this.timers = [setTimeout(() => {
      navigator.vibrate?.(HELD_BUZZ_MS);
      this.release(true);
      this.report('kiosk-held');
    }, KIOSK_HOLD_MS)];
    window.addEventListener('pointerdown', this.onOther, true);
  }

  private onMove(event: PointerEvent): void {
    if (this.press?.id !== event.pointerId) return;
    if (Math.hypot(event.clientX - this.press.x, event.clientY - this.press.y) > HOLD_MOVE_PX) this.release(true);
  }

  private onUp(event: PointerEvent): void {
    if (this.press?.id !== event.pointerId) return;
    this.release(true);
    this.report('kiosk-hint');
  }

  private onClick(event: MouseEvent): void {
    // the click of a press was dealt with by the press; one without a press is a key or a screen reader
    if (this.swallow || event.detail > 0) { this.swallow = false; return; }
    this.report('kiosk-held');
  }

  override render() {
    return html`<button part="kiosk-lock" aria-label=${this.t('kiosk.lockLabel')}
      @pointerdown=${(e: PointerEvent) => this.onDown(e)} @pointermove=${(e: PointerEvent) => this.onMove(e)} @pointerup=${(e: PointerEvent) => this.onUp(e)}
      @pointercancel=${() => this.release(true)} @click=${(e: MouseEvent) => this.onClick(e)} @contextmenu=${(e: Event) => e.preventDefault()}
      ><span class="indicator"><span class="fill"></span><mh-icon name="lock"></mh-icon></span><span class="name">${this.t('kiosk.lock')}</span></button>`;
  }
}

if (!customElements.get('mh-kiosk-lock')) customElements.define('mh-kiosk-lock', MhKioskLock);

declare global {
  interface HTMLElementTagNameMap { 'mh-kiosk-lock': MhKioskLock }
}
