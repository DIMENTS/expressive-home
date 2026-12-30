import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { t as dutch, type Translate } from '../../i18n';
import { timeText } from '../../i18n/format';
import { messageLeft, type ShownMessage } from '../../wall/message';
import { keptLetters, sharedStyles } from './shared-styles';
import './button';
import './icon';

/** Where a message stands: over the dashboard, on the rest screen by day, or on it at night. */
export type MessageLook = 'over' | 'rest' | 'night';

/** What is said of the time a message still stays: seconds under a minute, otherwise whole minutes; or until OK. */
export function leftText(left: number | null, t: Translate): string {
  if (left === null) return t('wall.message.untilOk');
  return left < 60 ? t('wall.message.seconds', { n: left }) : t('wall.message.minutes', { n: Math.ceil(left / 60) });
}

/**
 * A message from a flow on the hub: a bell, from when, the text in large letters, how long it stays
 * and OK. It is read out politely and the focus never goes to it. What is read out is there before any message comes,
 * so that one that comes is heard; the time that is left is outside it, so that it is not read out every second. On
 * the rest screen a tap anywhere on it closes it; over the dashboard only OK does. It is no alarm and has none of its
 * colours.
 */
export class MhWallMessage extends LitElement {
  static override properties = {
    t: { attribute: false },
    message: { attribute: false },
    look: { type: String, reflect: true },
    leftNow: { state: true },
  };

  declare t: Translate;
  declare message: ShownMessage | null;
  declare look: MessageLook;
  /** What is said of the time that is left, now. */
  declare leftNow: string;
  private ticking: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    super();
    this.t = dutch;
    this.message = null;
    this.look = 'over';
    this.leftNow = '';
  }

  static override styles = [sharedStyles, css`
    :host { display: contents; }
    .card {
      box-sizing: border-box; display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; column-gap: var(--space-16); row-gap: var(--space-8);
      padding: var(--space-20) var(--space-24) var(--space-20) var(--space-20); border-radius: var(--wall-message-radius);
      background: var(--wall-message-bg); color: var(--wall-message-fg); box-shadow: var(--shadow-overlay);
      grid-template-areas: 'bell body body' '. left ok';
    }
    :host([look='over']) .card {
      position: fixed; z-index: var(--layer-wall-message); top: max(var(--space-16), env(safe-area-inset-top)); left: 50%; transform: translateX(-50%);
      width: min(var(--wall-message-width), calc(100vw - var(--space-32))); animation: come var(--motion-spatial);
    }
    @keyframes come { from { opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { :host([look='over']) .card { animation: none; } }
    :host([look='rest']) .card, :host([look='night']) .card {
      width: 100%; max-width: var(--wall-message-rest-width); grid-template-areas: 'bell body left' 'bell body ok'; cursor: pointer;
      padding: var(--space-16) var(--space-20);
    }
    :host([look='night']) .card {
      background: var(--rest-night-message-bg); color: var(--rest-night-message-fg); box-shadow: none; border: var(--rest-night-message-line-width) solid var(--rest-night-message-line); forced-color-adjust: none;
    }
    .bell {
      grid-area: bell; align-self: start; display: grid; place-items: center; width: var(--wall-message-icon-box); height: var(--wall-message-icon-box); border-radius: var(--shape-full);
      background: var(--wall-message-icon-bg); color: var(--wall-message-icon-fg); --icon-size: var(--icon-m);
    }
    :host([look='rest']) .bell, :host([look='night']) .bell { align-self: center; }
    :host([look='night']) .bell { background: var(--rest-night-message-icon-bg); color: var(--rest-night-message-fg); }
    .body, .left { ${keptLetters} }
    .body { grid-area: body; min-width: 0; }
    .from { margin: 0 0 var(--space-4); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); color: var(--wall-message-muted); }
    .text {
      margin: 0; font-size: var(--wall-message-text-size); line-height: var(--wall-message-text-line); font-weight: var(--weight-strong); white-space: pre-line;
      overflow: hidden; overflow-wrap: anywhere; hyphens: auto; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: var(--wall-message-lines);
    }
    :host([look='rest']) .text, :host([look='night']) .text { font-size: var(--type-title-size); line-height: var(--type-title-line); }
    .left { grid-area: left; font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); color: var(--wall-message-muted); }
    :host([look='rest']) .left, :host([look='night']) .left { justify-self: end; align-self: end; font-size: var(--type-label-s-size); line-height: var(--type-label-s-line); }
    :host([look='night']) .from, :host([look='night']) .left { color: var(--rest-night-message-muted); }
    mh-button { grid-area: ok; justify-self: end; }
    :host([look='rest']) mh-button, :host([look='night']) mh-button { align-self: start; }
    :host([look='night']) mh-button { --button-text-fg: var(--rest-night-message-fg); }
  `];

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stop();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.hasUpdated) this.tick();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('message') || changed.has('t')) this.tick();
  }

  private stop(): void {
    if (this.ticking !== null) clearTimeout(this.ticking);
    this.ticking = null;
  }

  /** What is said of the time that is left, anew at each whole second of it. */
  private readonly tick = (): void => {
    this.stop();
    const { message } = this;
    if (!message) return;
    const now = Date.now();
    const left = messageLeft(message, now);
    this.leftNow = leftText(left, this.t);
    if (left === null || left === 0 || !this.isConnected) return;
    this.ticking = setTimeout(this.tick, (message.until! - now) % 1000 || 1000);
  };

  private onClick(event: Event): void {
    if (!this.message) return;
    const ok = event.composedPath().some((node) => node instanceof HTMLElement && node.classList.contains('ok'));
    if (ok || this.look !== 'over') this.dispatchEvent(new CustomEvent('message-ok', { bubbles: true, composed: true }));
  }

  override render() {
    const { message, t, look } = this;
    const from = message ? t('wall.message.from', { time: timeText(new Date(message.at), t) }) : '';
    // without a message nothing is seen, but what is read out is there already
    return html`<div class=${message ? 'card' : 'unseen'} part=${message && look === 'over' ? 'wall-message' : nothing} @click=${this.onClick}>
      ${message ? html`<span class="bell" aria-hidden="true"><mh-icon name="notifications"></mh-icon></span>` : nothing}
      <div class="body" role="status">${message ? html`<p class="from">${from}</p><p class="text">${message.text}</p>` : nothing}</div>
      ${message ? html`<span class="left">${this.leftNow}</span>
        <mh-button class="ok" variant=${look === 'night' ? 'text' : 'filled'}>${t('wall.message.ok')}</mh-button>` : nothing}
    </div>`;
  }
}

if (!customElements.get('mh-wall-message')) customElements.define('mh-wall-message', MhWallMessage);

declare global {
  interface HTMLElementTagNameMap { 'mh-wall-message': MhWallMessage }
}
