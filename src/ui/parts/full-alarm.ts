import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { t as dutch, type Translate } from '../../i18n';
import { dateText, timeText } from '../../i18n/format';
import type { PanelCorner } from '../../layout/types';
import type { FullAlarm } from '../model/full-view';
import { keptLetters, sharedStyles } from './shared-styles';
import './button';
import './icon';

/** As long as an alarm is "now". */
const NOW_MS = 60_000;
/** A screen reader first has to see that there is something that can speak, before there is anything to say. */
const SPEAK_AFTER_MS = 100;

/**
 * What the dashboard draws of the alarms over a widget that fills the screen, whatever that widget does: a bar at the top
 * with the newest, that opens its device (`open-device` { id }), and a red line around the whole screen. A screen reader
 * hears each alarm once. What else has to stand at the top goes in the `strip` slot, above the bar. `strip-height` { px }
 * says how far all of that reaches down from the edge of the screen, 0 for nothing. Its colours and its letters are the
 * same with every theme, and own CSS has no name for any of it.
 */
export class MhFullAlarm extends LitElement {
  static override properties = {
    t: { attribute: false },
    alarms: { attribute: false },
    now: { attribute: false },
    corner: { type: String, reflect: true },
    canSpeak: { state: true },
  };
  /** The texts, in the language of the app; Dutch until the app sets it. */
  declare t: Translate;
  /** The newest first. */
  declare alarms: readonly FullAlarm[];
  /** The clock of the page. */
  declare now: Date;
  /** Where the round button lies: at the top the bar stays beside it. */
  declare corner: PanelCorner | null;
  private declare canSpeak: boolean;

  /** Every alarm there is that was said, and what stands there to be read: the last that came, in the words of then. */
  private known: ReadonlySet<string> = new Set();
  private spoken: readonly { id: string; text: string }[] = [];
  private waiting: ReturnType<typeof setTimeout> | undefined;
  private measured: ResizeObserver | null = null;
  /** The height that was told last. */
  private told: number | null = null;

  constructor() {
    super();
    this.t = dutch;
    this.alarms = [];
    this.now = new Date();
    this.corner = null;
    this.canSpeak = false;
  }

  static override styles = [sharedStyles, css`
    :host { display: contents; }
    /* two lines over each other: the bright one fades and comes back, the dark one under it stays, so that it is always red */
    .ring, .ring::after { border: var(--full-alarm-ring-width) solid var(--full-alarm-bar-bg); }
    .ring { position: fixed; inset: 0; z-index: var(--layer-nav-bar); pointer-events: none; }
    .ring::after {
      content: ''; position: absolute; inset: calc(-1 * var(--full-alarm-ring-width)); border: var(--full-alarm-ring-width) solid var(--full-alarm-ring);
      animation: beat calc(1.5 * var(--living-pulse)) var(--easing-pulse) infinite;
    }
    @keyframes beat { 50% { opacity: 0; } }
    .top {
      position: fixed; z-index: var(--layer-nav-bar); top: calc(env(safe-area-inset-top) + var(--full-alarm-ring-width) + var(--space-8));
      left: max(var(--full-alarm-ring-width) + var(--space-8), env(safe-area-inset-left)); right: max(var(--full-alarm-ring-width) + var(--space-8), env(safe-area-inset-right));
      display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-8); pointer-events: none;
    }
    :host([corner='tl']) .top { left: calc(max(var(--corner-button-gap), env(safe-area-inset-left)) + var(--corner-button-size) + var(--corner-button-gap)); }
    :host([corner='tr']) .top { right: calc(max(var(--corner-button-gap), env(safe-area-inset-right)) + var(--corner-button-size) + var(--corner-button-gap)); }
    ::slotted(*) { pointer-events: auto; }
    .bar {
      display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-8) var(--space-12); padding: var(--space-8) var(--space-12); pointer-events: auto;
      border-radius: var(--banner-radius); background: var(--full-alarm-bar-bg); color: var(--full-alarm-bar-fg); box-shadow: var(--shadow-overlay); ${keptLetters}
      --focus-color: var(--full-alarm-bar-fg);
      /* what is general in the page has a value of its own here, also for the button: a theme can make that as small as it likes */
      --type-label-l-size: var(--full-alarm-text-size); --type-label-l-line: var(--full-alarm-line); --button-height: var(--target-min);
      --type-label-m-size: var(--full-alarm-small-size); --type-label-m-line: var(--full-alarm-line);
      --icon-button-size: var(--full-alarm-sign-size); --icon-l: var(--full-alarm-icon-size);
    }
    /* what cannot stand beside each other any more goes under it, before the words are squeezed */
    .what { flex: 1 1 calc(14 * var(--type-label-l-size)); min-width: 0; display: flex; align-items: center; gap: var(--space-12); }
    .sign {
      flex: none; display: grid; place-items: center; width: var(--icon-button-size); height: var(--icon-button-size); border-radius: var(--shape-full);
      background: var(--full-alarm-bar-fg); color: var(--full-alarm-bar-bg); --icon-size: var(--icon-l);
    }
    .text { flex: 1 1 calc(6 * var(--type-label-l-size)); min-width: 0; overflow-wrap: anywhere; }
    .text > * { display: block; }
    b { font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong); }
    .text span { font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); }
    .more { position: relative; flex: none; font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong); }
    mh-button { flex: none; margin-inline-start: auto; --button-filled-bg: var(--full-alarm-bar-fg); --button-filled-fg: var(--full-alarm-bar-bg); }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    this.waiting = setTimeout(() => { this.canSpeak = true; }, SPEAK_AFTER_MS);
    void this.updateComplete.then(() => this.follow());
    // a bar of the phone that comes or goes moves what stands there, without another size
    window.addEventListener('resize', this.tellAgain);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    clearTimeout(this.waiting);
    window.removeEventListener('resize', this.tellAgain);
    this.measured?.disconnect();
    [this.measured, this.told] = [null, null];
  }

  protected override willUpdate(changed: PropertyValues): void {
    if (!this.canSpeak || !(changed.has('alarms') || changed.has('canSpeak'))) return;
    const fresh = this.alarms.filter(({ id }) => !this.known.has(id));
    this.known = new Set(this.alarms.map(({ id }) => id));
    // all that stands there is read when something comes to it, so the ones before it go; one that is over goes without a word
    this.spoken = fresh.length > 0 ? fresh.map((alarm) => ({ id: alarm.id, text: `${this.sentence(alarm)}, ${alarm.device}` })) : this.spoken.filter(({ id }) => this.known.has(id));
  }

  protected override updated(): void {
    this.tellAgain();
  }

  /** Before it said anything there is nothing to say again. */
  private readonly tellAgain = (): void => { if (this.told !== null) this.tell(); };

  /** Says how high it is, now and whenever that changes. */
  private follow(): void {
    const top = this.shadowRoot?.querySelector('.top');
    if (!top || !this.isConnected) return;
    this.tell();
    this.measured?.disconnect();
    if (typeof ResizeObserver === 'undefined') return;
    this.measured = new ResizeObserver(() => this.tell());
    this.measured.observe(top, { box: 'border-box' });
  }

  private tell(): void {
    const box = this.shadowRoot?.querySelector('.top')?.getBoundingClientRect();
    const px = box && box.height > 0 ? box.bottom : 0;
    if (!this.isConnected || px === this.told) return;
    this.told = px;
    this.dispatchEvent(new CustomEvent('strip-height', { detail: { px }, bubbles: true, composed: true }));
  }

  /** "Rook in Keuken"; one of a device without a room says only what it is. */
  private sentence({ alarm, room }: FullAlarm): string {
    return room === null ? alarm : this.t('corner.alarmIn', { alarm, room });
  }

  /** "Rookmelder keuken · nu", after a minute "· sinds 20:08"; only the device when nobody knows since when. */
  private about({ device, since }: FullAlarm): string {
    const { t, now } = this;
    if (since === null) return device;
    if (now.getTime() - since < NOW_MS) return t('corner.now', { device });
    const at = new Date(since);
    const time = timeText(at, t);
    return t('corner.since', { device, time: at.toDateString() === now.toDateString() ? time : `${dateText(at, t)} ${time}` });
  }

  private renderBar(alarm: FullAlarm, more: number) {
    const { t } = this;
    return html`<div class="bar" role="region" aria-label=${t('panel.alarmLabel')}>
      <div class="what">
        <span class="sign"><mh-icon name="warning" filled></mh-icon></span>
        <div class="text"><b>${this.sentence(alarm)}</b><span>${this.about(alarm)}</span></div>
      </div>
      ${more > 0 ? html`<span class="more"><span aria-hidden="true">${t('chip.more', { n: more })}</span><span class="unseen">${t(more === 1 ? 'corner.moreSay.one' : 'corner.moreSay.other', { n: more })}</span></span>` : nothing}
      <mh-button label=${t('corner.viewSay', { device: alarm.device })}
        @click=${() => this.dispatchEvent(new CustomEvent('open-device', { detail: { id: alarm.deviceId }, bubbles: true, composed: true }))}>${t('corner.view')}</mh-button>
    </div>`;
  }

  override render() {
    const [newest] = this.alarms;
    return html`${newest ? html`<div class="ring" aria-hidden="true"></div>` : nothing}
      <div class="top"><slot name="strip" @slotchange=${() => this.tell()}></slot>${newest ? this.renderBar(newest, this.alarms.length - 1) : nothing}</div>
      <div class="unseen" role="alert">${repeat(this.spoken, ({ id }) => id, ({ text }) => html`<p>${text}</p>`)}</div>`;
  }
}

if (!customElements.get('mh-full-alarm')) customElements.define('mh-full-alarm', MhFullAlarm);

declare global {
  interface HTMLElementTagNameMap { 'mh-full-alarm': MhFullAlarm }
}
