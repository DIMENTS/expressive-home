import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import type { IconName } from '../icons/icons';
import { signSet } from '../icons/sign-set';
import { PHONE_MAX_PX } from '../breakpoints';
import { behindWindow, holdsFocus, joinTraps, wayBack } from './focus-trap';
import { keptLetters, sharedStyles } from './shared-styles';
import './button';
import './icon';

export interface SnackbarMessage {
  text: string; icon?: IconName; tone?: 'info' | 'error'; action?: { label: string; run(): void };
  /** Stays its full time: a message that comes meanwhile waits until it is gone. */
  important?: boolean;
  /** Stays until another comes or `drop` takes it away: it tells what goes on. */
  stays?: boolean;
}

export const SNACKBAR_MS = 4000;
export const SNACKBAR_ERROR_MS = 6000;

/**
 * The short message at the bottom: for an action that failed or needs a word. One at a time,
 * the newest replaces the previous; 4 s, errors 6 s. An error is announced at once (role alert).
 * An important message is never replaced: the newest message that comes meanwhile follows it.
 * One with a button is in the round of the window that is open. It stays while that button has the focus or the pointer is
 * on it, and as long as somebody goes on with Tab; when it goes the focus is where it was before,
 * or in the window that is open.
 */
export class MhSnackbar extends LitElement {
  static override properties = {
    open: { type: Boolean, reflect: true },
    message: { state: true },
  };

  declare open: boolean;
  declare message: SnackbarMessage | null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** The newest message that came while one was on screen that is not to be replaced. */
  private waiting: SnackbarMessage | null = null;
  /** The pointer is on it. */
  private over = false;
  /** Gives the focus back to what had it before the button did. */
  private back: (() => void) | null = null;
  private pointed = false;
  /** Of a message with a button that is there: what stops with it. */
  private leave: (() => void) | null = null;

  constructor() {
    super();
    this.open = false;
    this.message = null;
  }

  static override styles = [sharedStyles, css`
    :host { display: contents; }
    .bar {
      position: fixed; z-index: var(--layer-snackbar); left: 50%; bottom: var(--space-24); max-width: min(var(--snackbar-max-width), calc(100vw - var(--space-32)));
      min-height: var(--target-min); display: flex; align-items: center; gap: var(--space-12);
      padding: var(--space-6) var(--space-16); border-radius: var(--snackbar-radius);
      background: var(--snackbar-bg); color: var(--snackbar-fg); box-shadow: var(--shadow-overlay);
      font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); ${keptLetters}
      transform: translate(-50%, calc(100% + var(--space-40))); visibility: hidden;
      transition: transform var(--motion-spatial), visibility 0s linear var(--duration-spatial);
      --icon-size: var(--icon-m);
    }
    /* a button has room of its own around its text */
    .bar.acts { padding-inline-end: var(--space-8); }
    :host([open]) .bar { transform: translate(-50%, 0); visibility: visible; transition: transform var(--motion-spatial), visibility 0s; }
    .bar > span { min-width: 0; overflow-wrap: anywhere; }
    mh-button { flex: none; --button-text-fg: var(--snackbar-action); }
    /* above the bar at the bottom of a phone */
    @media (width < ${PHONE_MAX_PX}px) {
      .bar { bottom: calc(var(--nav-bar-height) + env(safe-area-inset-bottom) + var(--space-12)); width: max-content; transform: translate(-50%, calc(100% + var(--nav-bar-height) + env(safe-area-inset-bottom) + var(--space-40))); }
    }
  `];

  /** Shows a message, replacing the one on screen. */
  show(message: SnackbarMessage): void {
    if (this.open && (this.message?.important || (this.message?.action && holdsFocus(this)))) {
      this.waiting = message;
      return;
    }
    this.message = message;
    this.open = true;
    this.count();
  }

  /** Its time begins now, unless somebody is at its button. */
  private count(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    const { message } = this;
    if (!this.open || message?.stays || (message?.action && (this.over || holdsFocus(this)))) return;
    this.timer = setTimeout(() => this.hide(), message?.tone === 'error' ? SNACKBAR_ERROR_MS : SNACKBAR_MS);
  }

  /** Takes a message away, on screen or still waiting for its turn. */
  drop(message: SnackbarMessage): void {
    if (this.waiting === message) this.waiting = null;
    if (this.open && this.message === message) this.hide();
  }

  hide(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.open = false;
    if (holdsFocus(this)) {
      // on the page itself a finger or the mouse gives it to nothing; from what is gone no key would reach a window
      if (!this.pointed || behindWindow(this)) this.back?.();
      // nowhere to go back to: then the window that is open has it
      if (holdsFocus(this)) (this.renderRoot.querySelector('mh-button')?.shadowRoot?.activeElement as HTMLElement | null)?.blur();
    }
    this.back = null;
    const next = this.waiting;
    this.waiting = null;
    if (next) this.show(next);
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (!changed.has('open') && !changed.has('message')) return;
    if (!this.open || !this.message?.action) this.stop();
    else this.leave ??= this.join();
  }

  private join(): () => void {
    const stop = joinTraps(this);
    // what the focus goes out of on its way here is told no further than what this and that stand in together
    const [doc, around] = [this.ownerDocument, this.getRootNode()];
    let last: HTMLElement | null = null;
    const onOut = (event: Event): void => {
      const path = event.composedPath();
      const [from] = path;
      // the button itself gets it back when it was taken away meanwhile, as by a widget behind the window: neither is the way back
      if (from instanceof HTMLElement && !path.includes(this) && !behindWindow(from)) last = from;
    };
    const onIn = (): void => {
      this.back = holdsFocus(this) ? wayBack(last) : null;
      this.count();
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Tab') return;
      this.pointed = false;
      if (this.timer !== null) this.count();
    };
    const bar = this.renderRoot.querySelector('.bar')!;
    around.addEventListener('focusout', onOut, true);
    doc.addEventListener('keydown', onKey, true);
    bar.addEventListener('focusin', onIn);
    return () => {
      stop();
      around.removeEventListener('focusout', onOut, true);
      doc.removeEventListener('keydown', onKey, true);
      bar.removeEventListener('focusin', onIn);
    };
  }
  private stop(): void {
    this.leave?.();
    this.leave = null;
    this.pointed = false;
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stop();
    if (this.timer !== null) clearTimeout(this.timer);
  }

  private onOver(over: boolean): void {
    this.over = over;
    if (this.message?.action) this.count();
  }

  private runAction(): void {
    const action = this.message?.action;
    this.hide();
    action?.run();
  }

  override render() {
    const message = this.message;
    const icon = message?.icon ?? (message?.tone === 'error' ? 'error' : null);
    return html`<div class=${message?.action ? 'bar acts' : 'bar'} role=${message?.tone === 'error' ? 'alert' : 'status'} @pointerenter=${() => this.onOver(true)} @pointerleave=${() => this.onOver(false)}
      @pointerdown=${() => { this.pointed = true; }} @focusout=${() => { if (this.message?.action) this.count(); }}>${message ? html`
      ${icon ? html`<mh-icon name=${icon} .set=${signSet(icon)} filled></mh-icon>` : nothing}<span>${message.text}</span>
      ${message.action ? html`<mh-button variant="text" small @click=${() => this.runAction()}>${message.action.label}</mh-button>` : nothing}` : nothing}</div>`;
  }
}

if (!customElements.get('mh-snackbar')) customElements.define('mh-snackbar', MhSnackbar);

declare global {
  interface HTMLElementTagNameMap { 'mh-snackbar': MhSnackbar }
}
