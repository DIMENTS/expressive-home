import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { t as dutch, type Translate } from '../../i18n';
import { FREE_STATE } from '../../theme/css/parts';
import type { Mode } from '../../theme/types';
import type { IconName } from '../icons/icons';
import { trapFocus } from './focus-trap';
import { noteScroll } from './hold-dim';
import { outerLayerStyles } from './outer-layer';
import { keptLetters, sharedStyles } from './shared-styles';
import { observeSheetDrag } from './sheet-drag';
import type { MhButton } from './button';
import './button';
import './icon';

/**
 * The window over the page with a section, a whole dashboard or a room in it: in the middle of a large screen, from
 * below on a phone. A modal dialog named after its heading, with the alarms (`alarms`) under its head and what it shows
 * in the slot. Each section stands straight in that slot, or it cannot be given the colours of the window. The focus
 * moves in and stays in. Escape, the close button, a tap beside it and, on a phone, sweeping it down by its top ask to
 * close (`close`); the arrow of one opened from another asks to go back (`back`). Whoever opened it sets `open`; what
 * lies under it can be used again before that is drawn, or the focus cannot return there. Own CSS can draw what lies behind
 * what is in it (`backdrop`), under its head and its alarms. What is in it goes on to the edge of the screen on a phone when
 * it leaves the safe edges free by itself (`flush`).
 */
export class MhPopup extends LitElement {
  static override properties = {
    t: { attribute: false },
    open: { type: Boolean, reflect: true },
    phone: { type: Boolean, reflect: true },
    size: { type: String, reflect: true },
    mode: { type: String, reflect: true },
    heading: { type: String },
    icon: { type: String },
    sub: { type: String },
    canBack: { type: Boolean },
    backdrop: { type: Boolean, reflect: true },
    flush: { type: Boolean, reflect: true },
    announcement: { state: true },
  };

  /** The texts, in the language of the app; Dutch until the app sets it. */
  declare t: Translate;
  declare open: boolean;
  /** From below, over the whole width; otherwise in the middle. */
  declare phone: boolean;
  /** How wide it may become in the middle: a whole dashboard or a room more than one section. */
  declare size: 'section' | 'board';
  /** In the dark a shade says too little about where the window ends: a thin line does. */
  declare mode: Mode;
  declare heading: string;
  declare icon: IconName | '';
  /** The line under the name: where it comes from and what goes on in it. */
  declare sub: string;
  /** Opened from another one: an arrow leads back to it. */
  declare canBack: boolean;
  /** Own CSS draws something behind what is in it. */
  declare backdrop: boolean;
  /** What is in it is one whole that leaves the safe edges of the screen free by itself. */
  declare flush: boolean;
  protected declare announcement: string;
  private releaseFocus: (() => void) | null = null;
  private stopDrag: (() => void) | null = null;

  constructor() {
    super();
    this.t = dutch;
    this.open = false;
    this.phone = false;
    this.size = 'section';
    this.mode = 'light';
    this.heading = '';
    this.icon = '';
    this.sub = '';
    this.canBack = false;
    this.backdrop = false;
    this.flush = false;
    this.announcement = '';
    this.addEventListener('keydown', (event) => {
      // a menu or a question in it that used the key says so
      if (!this.open || event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      this.ask('close');
    });
  }

  static override styles = [sharedStyles, outerLayerStyles, css`
    :host { display: contents; --_bg: var(--c-surface-container-low); }
    /* it, the window and what scrolls in it leave the page under them where it is */
    .scrim {
      position: fixed; inset: 0; z-index: var(--layer-popup-scrim); background: var(--popup-scrim); opacity: 0; pointer-events: none;
      overflow: auto; overscroll-behavior: contain; touch-action: none; transition: opacity var(--motion-effects);
    }
    :host([open]) .scrim { opacity: 1; pointer-events: auto; }
    /* where the window can be: beside it a tap reaches what is dimmed */
    .place {
      position: fixed; z-index: var(--layer-popup); display: flex; align-items: center; justify-content: center; pointer-events: none;
      inset: max(var(--sheet-margin), env(safe-area-inset-top)) max(var(--sheet-margin), env(safe-area-inset-right)) max(var(--sheet-margin), env(safe-area-inset-bottom)) max(var(--sheet-margin), env(safe-area-inset-left));
    }
    .panel {
      display: flex; flex-direction: column; width: min(100%, var(--popup-max-width)); max-height: min(100%, var(--popup-sheet-max-height)); overflow: hidden; overscroll-behavior: contain;
      background: var(--_bg); color: var(--c-on-surface); border-radius: var(--sheet-radius); box-shadow: var(--shadow-overlay); outline: none;
      transform: scale(var(--dialog-enter-scale)); opacity: 0; visibility: hidden;
      transition: transform var(--motion-spatial), opacity var(--motion-effects), visibility 0s linear var(--duration-spatial);
    }
    :host([mode="dark"]:not([phone])) .panel { outline: var(--popup-edge-width) solid var(--popup-edge); }
    :host([size="board"]) .panel { width: min(100%, var(--popup-board-max-width)); }
    /* no transform once it is there: what lies over everything is placed on the screen, not in the window */
    :host([open]) .panel {
      transform: none; opacity: 1; visibility: visible; pointer-events: auto;
      transition: transform var(--motion-spatial), opacity var(--motion-effects), visibility 0s;
    }
    /* what is in the window is drawn as on the page */
    .top { flex: none; ${keptLetters} }
    .grab { display: none; }
    .head {
      display: flex; align-items: center; gap: var(--space-12); padding: var(--space-20) var(--space-16) var(--space-12) var(--space-24);
      --icon-button-size: var(--target-min);
    }
    .icon-box {
      flex: none; width: var(--sheet-icon-box); height: var(--sheet-icon-box); display: grid; place-items: center;
      background: var(--c-primary); color: var(--c-on-primary); clip-path: var(--shape-cookie);
    }
    /* the arrow itself stands where the icon would, and the room of its target in the margin */
    .back { margin-inline-start: calc(var(--space-12) * -1); }
    .titles { flex: 1; min-width: 0; }
    h2 {
      margin: 0; font-size: var(--type-title-size); line-height: var(--type-title-line); font-weight: var(--weight-strong);
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    .sub { font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    /* from edge to edge, as it moves sideways; what is above and below it is for the targets and the focus ring in it */
    slot[name="alarms"]::slotted(*) {
      flex: none; margin: calc(var(--space-6) * -1) 0 var(--space-6); padding: var(--space-6) var(--space-24); scroll-padding-inline: var(--space-24);
    }
    /* what is under the head; something can lie behind what scrolls in it */
    .content { position: relative; display: flex; flex-direction: column; min-height: 0; }
    .body {
      position: relative; display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; gap: var(--section-gap);
      min-height: 0; overflow: hidden auto; overscroll-behavior: contain; padding: 0 var(--space-12) var(--space-12);
    }
    .outer + .body { z-index: var(--layer-box-hit); }
    /*
     * A theme chooses the letters of a section to go with its own page, and this is a window: without a frame they take
     * the colours that go with it, and what is seen through a tile that cannot be reached is the section, as with one.
     * A section with a colour of its own sets these on itself.
     */
    slot:not([name])::slotted(mh-section[frameless]) {
      --section-fg: var(--c-on-surface) !important; --section-count-fg: var(--c-on-surface-variant) !important;
      --tile-unavailable-bg: color-mix(in srgb, var(--tile-fg) var(--state-hover), var(--section-bg)) !important;
    }

    :host([phone]) .place { inset: 0; align-items: flex-end; }
    :host([phone]) .panel {
      width: 100%; padding-bottom: env(safe-area-inset-bottom); border-radius: var(--sheet-radius) var(--sheet-radius) 0 0;
      /* the overshoot of its movement lifts it off the edge: it goes on below the window */
      box-shadow: 0 var(--space-40) 0 var(--_bg), var(--shadow-overlay);
    }
    :host([phone]:not([open])) .panel { transform: translateY(100%); opacity: 1; }
    :host([phone]) .panel[data-dragging] { transform: translateY(var(--_drag, 0)); transition: none; }
    :host([phone]) .top { touch-action: none; cursor: grab; }
    :host([phone]) .grab { display: block; width: var(--sheet-grab-width); height: var(--sheet-grab-height); margin: var(--space-10) auto 0; border-radius: var(--shape-full); background: var(--sheet-grab-fg); }
    :host([phone]) .head { padding: var(--space-12) var(--space-8) var(--space-8) var(--space-20); }
    :host([phone]) slot[name="alarms"]::slotted(*) { margin-bottom: calc(var(--space-8) - var(--space-6)); padding-inline: var(--space-20); scroll-padding-inline: var(--space-20); }
    :host([phone]) .body { padding: 0 var(--space-4) var(--space-16); }
    /* what lies behind it goes on to the edge of the screen; the last of what scrolls still ends above that */
    :host([phone][backdrop]) .panel { padding-bottom: 0; }
    :host([phone][backdrop]) .body { padding-bottom: calc(var(--space-16) + env(safe-area-inset-bottom)); }
    :host([phone][flush]) .panel { padding-bottom: 0; }
    :host([phone][flush]) .body { padding-bottom: 0; }
  `];

  /**
   * The focus to the window itself, so its name is read, with what is in it from the top: as it opens, and to be
   * called once something else is drawn in it. Closed it cannot have the focus.
   */
  focusStart(): void {
    const { scroller } = this;
    if (scroller) scroller.scrollTop = 0;
    this.focusPanel();
  }

  /** What scrolls under the head. */
  get scroller(): HTMLElement | null {
    return this.shadowRoot?.querySelector<HTMLElement>('.body') ?? null;
  }

  /** Read by a screen reader in the window, as the page under it is not heard; the same text twice is read twice. */
  announce(text: string): void {
    this.announcement = this.announcement === text ? `${text}\u00a0` : text;
  }

  /** The focus to the window itself, when what had it is gone. */
  focusPanel(): void {
    this.shadowRoot?.querySelector<HTMLElement>('.panel')?.focus({ preventScroll: true });
  }

  /** The focus to the button that closes it, and shown there: it comes from a frame, whose keys this page does not hear. */
  focusClose(): void {
    this.shadowRoot?.querySelector<MhButton>('.close')?.focus({ focusVisible: true } as FocusOptions);
  }

  private ask(what: 'close' | 'back'): void {
    this.dispatchEvent(new CustomEvent(what, { bubbles: true, composed: true }));
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('open') && !this.open) this.announcement = '';
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has('open')) {
      // opened again before the last update: the trap of before goes first
      this.letFocusGo();
      if (!this.open) return;
      this.releaseFocus = trapFocus(this.shadowRoot!, this);
      this.focusStart();
    } else if (this.open && changed.has('canBack')) {
      // the arrow that had the focus is gone
      const active = document.activeElement;
      if (active === null || active === document.body) this.focusPanel();
    }
  }

  private letFocusGo(): void {
    this.releaseFocus?.();
    this.releaseFocus = null;
  }

  protected override firstUpdated(): void {
    this.watchDrag();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.hasUpdated) this.watchDrag();
  }

  private watchDrag(): void {
    const [panel, top] = ['.panel', '.top'].map((part) => this.shadowRoot?.querySelector<HTMLElement>(part));
    if (panel && top) this.stopDrag ??= observeSheetDrag(top, panel, () => this.ask('close'), () => this.open && this.phone);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stopDrag?.();
    this.stopDrag = null;
    this.letFocusGo();
  }

  override render() {
    const { t } = this;
    return html`
      <div class="scrim" @click=${() => this.ask('close')}></div>
      <div class="place"><div class="panel" role="dialog" aria-modal="true" aria-label=${t('popup.label', { name: this.heading })} aria-describedby=${this.sub ? 'sub' : nothing} tabindex="-1" ?inert=${!this.open}>
        <div class="top"><div class="grab" aria-hidden="true"></div><div class="head">
          ${this.canBack ? html`<mh-button class="back" variant="icon" label=${t('picker.back')} @click=${() => this.ask('back')}><mh-icon name="arrow_back"></mh-icon></mh-button>` : nothing}
          ${this.icon ? html`<span class="icon-box"><mh-icon name=${this.icon} filled></mh-icon></span>` : nothing}
          <div class="titles"><h2>${this.heading}</h2>${this.sub ? html`<div class="sub" id="sub">${this.sub}</div>` : nothing}</div>
          <mh-button class="close" variant="icon" label=${t('panel.close')} @click=${() => this.ask('close')}><mh-icon name="close"></mh-icon></mh-button>
        </div></div>
        <slot name="alarms"></slot>
        <div class="content">${this.backdrop ? html`<div class="outer" part=${`popup-backdrop ${FREE_STATE}`} aria-hidden="true"></div>` : nothing}<div class="body" @scroll=${noteScroll}><slot></slot></div></div>
        <p class="unseen" aria-live="polite">${this.announcement}</p>
      </div></div>`;
  }
}

if (!customElements.get('mh-popup')) customElements.define('mh-popup', MhPopup);

declare global {
  interface HTMLElementTagNameMap { 'mh-popup': MhPopup }
}
