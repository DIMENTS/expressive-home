import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { greetingKey } from '../../i18n/format';
import type { MessageKey } from '../../i18n';
import { fillText } from '../../value-text/evaluate';
import { parseValueText } from '../../value-text/parse';
import type { ValueText } from '../../value-text/types';
import type { UiContext } from '../app/context';
import { FilledTexts, scopeFor, type TextUse } from '../parts/filled-text';
import { sharedStyles } from '../parts/shared-styles';
import { WrittenText } from './written-text';
import '../parts/button';
import '../parts/dialog';

/** What stands above a dashboard by itself. */
const USUAL: ValueText = { text: '{greeting}' };
const EIGHT = 8;

/**
 * The window in which the greeting above a dashboard is written: the text, the devices in it, and what it says now, at
 * eight in the morning and while the first of its devices cannot be reached. A device is chosen in the place of the
 * text, in the same window. Reports `confirm` with the text and its devices, or null for none of its own, or `cancel`.
 * While it fades out it keeps what it showed, whatever its properties become.
 */
export class MhGreetingDialog extends LitElement {
  static override properties = {
    open: { type: Boolean },
    ctx: { attribute: false },
    greeting: { attribute: false },
    strip: { type: Boolean },
    follows: { type: Boolean },
    overview: { attribute: false },
  };

  declare open: boolean;
  declare ctx: UiContext;
  /** The own greeting of this dashboard; null without one. */
  declare greeting: ValueText | null;
  /** It is what stands beside the time on a small panel, and no greeting: empty is nothing. */
  declare strip: boolean;
  /** This is another dashboard than the Overview, whose greeting it has without one of its own. */
  declare follows: boolean;
  /** The greeting of the Overview, for one that follows it; null is the usual one. */
  declare overview: ValueText | null;
  /** It has been open: until then nothing is in it, for it comes on the page as soon as a dashboard is edited. */
  private filled = false;
  /** The text as it could last be read. */
  private readable = '';
  /** What it follows, as it was when it was last open. */
  private followed: { follows: boolean; overview: ValueText | null } = { follows: false, overview: null };
  private readonly written = new WrittenText(this, { ctx: () => this.ctx, place: 'greeting', submit: () => this.confirm() });
  private readonly texts = new FilledTexts(this, { ctx: () => this.ctx, uses: () => (this.open ? [this.use] : []) });

  constructor() {
    super();
    this.open = false;
    this.greeting = null;
    this.strip = false;
    this.follows = false;
    this.overview = null;
  }

  static override styles = [sharedStyles, css`
    /* the dialog has the colour of a field: what is in it takes the surface instead */
    .stand, mh-slot-picker { --field-bg: var(--c-surface); --sheet-row-bg: var(--c-surface); --sheet-bg: var(--dialog-bg); --tile-icon-bg: var(--dialog-bg); }
    .stand { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-16); }
    .stand[hidden] { display: none; }
    p, h3 { margin: 0; }
    .preview { display: grid; gap: var(--space-6); padding: var(--space-16); border-radius: var(--sheet-row-radius); background: var(--sheet-row-bg); overflow-wrap: anywhere; }
    h3 { font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong); }
    .now { font-size: var(--type-title-size); line-height: var(--type-title-line); font-weight: var(--weight-strong); color: var(--c-on-surface); }
    b { font-weight: var(--weight-medium); color: var(--c-on-surface); }
    .reset { margin-inline-end: auto; }
  `];

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (!this.open) return;
    this.filled = true;
    this.followed = { follows: this.follows, overview: this.overview };
    if (changed.has('open')) {
      this.written.begin(null, this.greeting);
      this.readable = '';
    }
    if (parseValueText(this.written.text).ok) this.readable = this.written.text;
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has('open') && this.open) void this.written.focus();
  }

  // --- done -------------------------------------------------------------------------------------------------------------

  private emit(type: 'confirm' | 'cancel', detail?: ValueText | null): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  private confirm(): void {
    if (this.strip && this.written.text.trim() === '') this.emit('confirm', null);
    else if (this.written.kept) this.emit('confirm', this.written.whole);
  }

  private onCancel(event: CustomEvent<{ by: 'key' | 'scrim' }>): void {
    event.stopPropagation();
    // the key goes back one step at a time
    if (event.detail.by !== 'key' || !this.written.back()) this.emit('cancel');
  }

  // --- what it says -----------------------------------------------------------------------------------------------------

  /** What stands above the dashboard with this text. */
  private get use(): TextUse {
    const value = this.readable.trim() === '' ? this.followed.overview ?? USUAL : { text: this.readable, slots: this.written.slots };
    return { value, place: 'greeting' };
  }

  /** The same at another moment, or with one of its devices away. */
  private said(use: TextUse, now: Date, away?: string): string {
    const parsed = parseValueText(use.value!.text);
    const text = parsed.ok ? fillText(parsed, scopeFor(this.ctx, use, now, away)) : '';
    return text.trim() === '' ? this.ctx.t(greetingKey(now)) : text;
  }

  private renderCase(key: MessageKey, text: string, params: Record<string, string> = {}) {
    // the sentence around it is kept apart from the text, which can hold anything
    const [before = '', after = ''] = this.ctx.t(key, { ...params, text: '\n' }).split('\n');
    return html`<p>${before}<b>${text}</b>${after}</p>`;
  }

  private renderPreview(use: TextUse, now: string) {
    const { store, t } = this.ctx;
    const slots = use.value!.slots ?? {};
    const parsed = parseValueText(use.value!.text);
    const first = parsed.ok ? parsed.names.map(({ name }) => name.split('.', 1)[0]!).find((name) => Object.hasOwn(slots, name)) : undefined;
    const eight = new Date(this.texts.now);
    eight.setHours(EIGHT, 0, 0, 0);
    return html`<section class="preview"><h3>${t('greetingDialog.preview')}</h3>
      <p class="now">${now}</p>
      ${this.renderCase('greetingDialog.atEight', this.said(use, eight))}
      ${first === undefined ? nothing : this.renderCase('greetingDialog.away', this.said(use, this.texts.now, first), { name: store.getDevice(slots[first]!.deviceId)?.name.trim() || first })}
    </section>`;
  }

  private renderText() {
    const { ctx: { t }, followed: { follows, overview }, texts, use, written } = this;
    const usual = t(greetingKey(texts.now));
    return html`<div class="stand" ?hidden=${written.picking !== null}>
      <p class="lead">${t(this.strip ? 'pages.valueLead' : 'greetingDialog.lead')}</p>
      ${written.renderField({
        label: t('greetingDialog.text'), placeholder: this.strip ? '' : texts.fill({ value: overview ?? USUAL, place: 'greeting' }, usual),
        help: this.strip ? '' : [...(follows ? [t('greetingDialog.follows')] : []), t('greetingDialog.lines')].join(' '),
      }, texts.now)}
      ${written.renderSlots()}
      ${this.strip ? nothing : this.renderPreview(use, texts.fill(use, usual))}
    </div>`;
  }

  override render() {
    const { ctx, written } = this;
    if (!ctx) return nothing;
    const { t } = ctx;
    return html`<mh-dialog form wide ?open=${this.open} heading=${t(written.picking ? 'valueSlots.pick' : this.strip ? 'pages.valueTitle' : 'greetingDialog.title')} @cancel=${(e: CustomEvent<{ by: 'key' | 'scrim' }>) => this.onCancel(e)}>${this.filled ? html`
      ${this.renderText()}
      ${written.picking ? html`${written.renderPicker(true)}<mh-button slot="actions" variant="text" @click=${() => written.back()}>${t('picker.back')}</mh-button>` : html`
      <mh-button slot="actions" class="reset" variant="text" @click=${() => this.emit('confirm', null)}>${t(this.strip ? 'pages.valueNone' : 'greetingDialog.reset')}</mh-button>
      <mh-button slot="actions" variant="text" @click=${() => this.emit('cancel')}>${t('section.dialog.cancel')}</mh-button>
      <mh-button slot="actions" ?disabled=${written.kept === null} @click=${() => this.confirm()}>${t('section.dialog.confirmSave')}</mh-button>`}` : nothing}</mh-dialog>`;
  }
}

if (!customElements.get('mh-greeting-dialog')) customElements.define('mh-greeting-dialog', MhGreetingDialog);

declare global {
  interface HTMLElementTagNameMap { 'mh-greeting-dialog': MhGreetingDialog }
}
