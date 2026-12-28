import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { live } from 'lit/directives/live.js';
import { t as dutch, type Translate } from '../../i18n';
import { LIMITS } from '../../layout/types';
import type { DeviceKind } from '../../served/pair-link';
import { PHONE_SIDE_MAX_PX } from '../breakpoints';
import { richText } from '../parts/rich-text';
import { sharedStyles } from '../parts/shared-styles';
import { connectCardStyles } from './connect-card';
import '../parts/button';
import '../parts/digit-pad';
import '../parts/note';
import { onlyDigits } from '../parts/text-field';

/** Why pairing did not work. */
export type PairIssue = 'none' | 'code' | 'locked' | 'full' | 'unreachable';

const CODE = /^\d{6}$/;
const CODE_LENGTH = 6;

/**
 * The pair screen: what a device sees that opens the dashboard on the hub for the first time. It takes the
 * place of the connect screen and looks like it; there is no key here. A code that was scanned asks for one tap, any
 * other is typed. A finger on the code field brings digits in the place of the steps: not every touch screen has a
 * keyboard that comes up. A phone has one, and keeps it. Reports `pair` { code, name }.
 */
export class MhPairScreen extends LitElement {
  static override properties = {
    t: { attribute: false },
    issue: { type: String },
    busy: { type: Boolean },
    revoked: { type: Boolean },
    scanned: { type: String },
    kind: { type: String },
    typing: { state: true },
    name: { state: true },
    code: { state: true },
    incomplete: { state: true },
    dismissed: { state: true },
    touched: { state: true },
    onCode: { state: true },
    pad: { state: true },
    counting: { state: true },
  };

  /** The texts, in the language of the app; Dutch until the app sets it. */
  declare t: Translate;
  declare issue: PairIssue;
  declare busy: boolean;
  /** The owner took this device away. */
  declare revoked: boolean;
  /** The code that was scanned; '' when there is none. */
  declare scanned: string;
  declare kind: DeviceKind;
  /** Another code than the scanned one is typed. */
  declare typing: boolean;
  declare name: string;
  declare code: string;
  /** A code was sent that cannot be one. */
  declare incomplete: boolean;
  /** The code was typed in since the problem was reported. */
  declare dismissed: boolean;
  /** The last press was of a finger. */
  declare touched: boolean;
  /** That finger was on the code field. */
  declare onCode: boolean;
  /** The digits stand in the place of the steps. */
  declare pad: boolean;
  /** A digit was tapped since they came: how many there are is told now. */
  declare counting: boolean;

  constructor() {
    super();
    this.t = dutch;
    this.issue = 'none';
    this.busy = false;
    this.revoked = false;
    this.scanned = '';
    this.kind = 'laptop';
    this.typing = false;
    this.name = '';
    this.code = '';
    this.incomplete = false;
    this.dismissed = false;
    this.touched = false;
    this.onCode = false;
    this.pad = false;
    this.counting = false;
    // known before the field gets the focus, so the keyboard of the device never comes up first
    this.addEventListener('pointerdown', (event) => {
      this.touched = event.pointerType === 'touch';
      this.onCode = this.ownKeys && event.composedPath().some((one) => one instanceof HTMLElement && one.hasAttribute('data-code'));
    });
  }

  static override styles = [sharedStyles, connectCardStyles, css`
    .text { margin: 0; font-size: var(--type-body-l-size); line-height: var(--type-body-l-line); }
    mh-digit-pad { position: relative; margin-top: var(--space-20); }
  `];

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('issue') || changed.has('busy')) this.dismissed = false;
    if (changed.has('scanned') && this.scanned !== '') {
      this.typing = false;
      this.pad = false;
      if (this.name === '') this.name = this.t(`pair.kind.${this.kind}`);
    }
  }

  protected override updated(changed: PropertyValues<this>): void {
    // the button that was pressed is gone
    if (changed.has('issue') && this.issue === 'code' && this.byScan) void this.shadowRoot?.querySelector('mh-button')?.updateComplete.then(() => this.focus({ preventScroll: true }));
  }

  /** Whether the code that was scanned is what this is about. */
  private get byScan(): boolean {
    return this.scanned !== '' && !this.typing;
  }

  /** Whether a finger gets the digits of this page: everywhere but on a phone. */
  private get ownKeys(): boolean {
    const phone = this.kind === 'phone' && Math.min(window.screen.width, window.screen.height) < PHONE_SIDE_MAX_PX;
    return this.touched && !phone;
  }

  private openPad(): void {
    if (!this.ownKeys || this.pad) return;
    this.pad = true;
    this.counting = false;
    // where the halves of the card stack, the digits come above the field
    void this.updateComplete.then(() => this.shadowRoot?.querySelector('mh-digit-pad')?.scrollIntoView({ block: 'nearest' }));
  }

  private closePad(): void {
    const inside = this.shadowRoot?.activeElement?.localName === 'mh-digit-pad';
    this.pad = false;
    // the field can still have the focus: its keyboard does not come up now
    this.onCode = this.ownKeys;
    if (inside) void this.updateComplete.then(() => this.shadowRoot?.querySelector<HTMLElement>('[data-code]')?.focus());
  }

  private async type(): Promise<void> {
    this.typing = true;
    this.openPad();
    this.dismissed = true;
    await this.updateComplete;
    this.shadowRoot?.querySelector<HTMLElement>('[data-code]')?.focus();
  }

  /** A digit of this page; after a code that was wrong it begins a new one. */
  private addDigit(digit: string): void {
    if (this.busy) return;
    const wrong = this.issue === 'code' && !this.dismissed;
    const code = wrong ? '' : onlyDigits(this.code);
    if (code.length < CODE_LENGTH) this.setCode(code + digit);
    this.counting = true;
  }

  private erase(): void {
    if (this.busy) return;
    this.setCode(onlyDigits(this.code).slice(0, -1));
    this.counting = true;
  }

  private setCode(code: string): void {
    this.code = code;
    this.incomplete = false;
    this.dismissed = true;
  }

  private submit(): void {
    if (this.busy) return;
    const code = this.byScan ? this.scanned : onlyDigits(this.code);
    this.incomplete = !CODE.test(code);
    if (this.incomplete) return;
    this.dispatchEvent(new CustomEvent('pair', { detail: { code, name: this.name.trim() || this.t('pair.defaultName') } }));
  }

  private codeField(): { state: 'idle' | 'error'; help: string } {
    if (this.incomplete) return { state: 'error', help: this.t('pair.issue.missing') };
    if (this.issue !== 'none' && !this.dismissed) return { state: 'error', help: this.t(`pair.issue.${this.issue}`) };
    return { state: 'idle', help: this.t('pair.codeHelp') };
  }

  /** Puts the focus where one goes on: in the first field, or on the button when there is nothing to type. */
  override focus(options?: FocusOptions): void {
    this.shadowRoot?.querySelector<HTMLElement>(this.byScan ? 'mh-button' : 'mh-text-field')?.focus(options);
  }

  private renderName() {
    const { t } = this;
    return html`<mh-text-field label=${t('pair.name')} icon="devices_other" placeholder=${t('pair.namePlaceholder')} help=${t('pair.nameHelp')} maxlength=${LIMITS.nameLength}
      .value=${live(this.name)} @input=${(e: CustomEvent<{ value: string }>) => { this.name = e.detail.value; }} @submit=${() => this.submit()}></mh-text-field>`;
  }

  private renderScanned() {
    const { t, issue } = this;
    if (issue === 'code') {
      return html`<h2>${t('pair.expired')}</h2><p class="text" role="alert">${richText(t('pair.expiredText'))}</p>
        <div class="actions"><mh-button block @click=${() => { void this.type(); }}>${t('pair.typeNew')}</mh-button></div>`;
    }
    return html`<h2>${t('pair.scannedHeading')}</h2>
      <mh-note icon="check_circle" tone="ok">${t('pair.scanned')}</mh-note>
      ${this.renderName()}
      ${issue === 'none' ? nothing : html`<mh-note icon="error" tone="error" role="alert">${t(`pair.issue.${issue}`)}</mh-note>`}
      <div class="actions">
        <mh-button block ?busy=${this.busy} @click=${() => this.submit()}>${t(this.busy ? 'pair.busy' : issue === 'none' ? 'pair.submit' : 'pair.again')}</mh-button>
        <mh-button block variant="text" @click=${() => { void this.type(); }}>${t('pair.typeOther')}</mh-button>
      </div>`;
  }

  private renderForm() {
    const { t } = this;
    const code = this.codeField();
    return html`<h2>${t('pair.heading')}</h2>
      ${this.renderName()}
      <mh-text-field data-code label=${t('pair.code')} icon="key" placeholder=${t('pair.codePlaceholder')} state=${code.state} help=${code.help} maxlength=${CODE_LENGTH} digits ?ownKeys=${this.pad || this.onCode}
        .value=${live(this.code)}
        @click=${() => this.openPad()} @input=${(e: CustomEvent<{ value: string }>) => this.setCode(e.detail.value)} @submit=${() => this.submit()}></mh-text-field>
      <div class="actions"><mh-button block ?busy=${this.busy} @click=${() => this.submit()}>${t(this.busy ? 'pair.busy' : 'pair.submit')}</mh-button></div>`;
  }

  /** What a screen reader hears of the digits: that they came, and then how many there are; never which. */
  private padNews(): string {
    if (!this.pad || this.byScan) return '';
    return this.counting ? this.t('pair.padTyped', { count: onlyDigits(this.code).length }) : this.t('pair.padLead');
  }

  private renderPad() {
    const { t } = this;
    return html`<p class="lead">${t('pair.padLead')}</p>
      <mh-digit-pad label=${t('pair.pad')} eraseLabel=${t('pair.padErase')} closeLabel=${t('pair.padClose')}
        @digit=${(e: CustomEvent<{ digit: string }>) => this.addDigit(e.detail.digit)} @erase=${() => this.erase()} @close=${() => this.closePad()}></mh-digit-pad>`;
  }

  private renderSteps() {
    const { t, byScan } = this;
    return html`<p class="lead">${t(byScan && this.issue !== 'code' ? 'pair.scannedLead' : 'pair.lead')}</p>
        ${byScan ? nothing : html`<ol class="steps">
          <li><div>${richText(t('pair.step1'))}</div></li>
          <li><div>${richText(t('pair.step2'))}</div></li>
          <li><div>${richText(t('pair.step3'))}</div></li>
        </ol>`}`;
  }

  override render() {
    const { t, byScan } = this;
    return html`<div class="card">
      <div class="intro">
        <div class="art" aria-hidden="true"></div>
        <h1>${t('pair.title')}</h1>
        ${this.pad && !byScan ? this.renderPad() : this.renderSteps()}
        <p class="unseen" role="status">${this.padNews()}</p>
      </div>
      <div class="form">
        ${this.revoked ? html`<mh-note icon="key_off" tone="error" role="alert">${richText(t('pair.revoked'))}</mh-note>` : nothing}
        ${byScan ? this.renderScanned() : this.renderForm()}
        <mh-note icon="lan">${richText(t('pair.note'))}</mh-note>
      </div>
    </div>`;
  }
}

if (!customElements.get('mh-pair-screen')) customElements.define('mh-pair-screen', MhPairScreen);

declare global {
  interface HTMLElementTagNameMap { 'mh-pair-screen': MhPairScreen }
}
