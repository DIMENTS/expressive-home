import { css, html, LitElement, type PropertyValues } from 'lit';
import type { Translate } from '../../i18n/index';
import { groupedLike, numberFrom, stepVariable } from '../../widgets/logic';
import { sharedStyles } from '../parts/shared-styles';
import '../parts/button';
import '../parts/dialog';
import '../parts/stepper';
import '../parts/text-field';

/**
 * A small window to change a number of Logic: the number large between less and more, a field to type it with a comma
 * or a point, and what a change does. Only Done keeps it: `done` with { value }; Cancel, Escape or the scrim `cancel`.
 */
export class MhNumberDialog extends LitElement {
  static override properties = {
    t: { attribute: false }, open: { type: Boolean }, heading: { type: String }, value: { type: Number },
    typed: { state: true },
  };
  declare t: Translate;
  declare open: boolean;
  /** The name of the variable. */
  declare heading: string;
  /** The number it starts from. */
  declare value: number;
  /** What is in the field. */
  declare typed: string;
  /** Whether what is in the field was typed, not shown by the dialog itself. */
  private byHand = false;

  static override styles = [sharedStyles, css`
    :host { display: contents; }
    .form { display: grid; gap: var(--space-16); --field-bg: var(--c-surface); }
    .help { margin: 0; color: var(--c-on-surface-variant); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); }
  `];

  constructor() {
    super();
    this.t = undefined as unknown as Translate;
    this.open = false;
    this.heading = '';
    this.value = 0;
    this.typed = '';
  }

  /** A number as it is shown and typed here: in the language of the page, without grouping, so it reads back. */
  private format(value: number): string {
    return new Intl.NumberFormat(this.t.locale, { maximumFractionDigits: 6, useGrouping: false }).format(value);
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    // opened, or given another number while open: start from it
    if ((changed.has('open') || changed.has('value')) && this.open && this.t !== undefined) {
      this.typed = this.format(this.value);
      this.byHand = false;
    }
  }

  /** The number in the field; typed by hand, one that could mean thousands is not guessed. */
  private read(): number | null {
    return this.byHand && groupedLike(this.typed) ? null : numberFrom(this.typed);
  }

  private step(steps: -1 | 1): void {
    const now = this.read() ?? this.value;
    this.typed = this.format(stepVariable(now, steps));
    this.byHand = false;
  }

  private done(): void {
    const value = this.read();
    if (value === null) return;
    this.dispatchEvent(new CustomEvent('done', { detail: { value }, bubbles: true, composed: true }));
  }

  private cancel(event?: Event): void {
    event?.stopPropagation();
    this.dispatchEvent(new CustomEvent('cancel', { bubbles: true, composed: true }));
  }

  override render() {
    if (!this.t) return html``;
    const { t } = this;
    const value = this.read();
    const shown = value === null ? '–' : this.format(value);
    return html`<mh-dialog form ?open=${this.open} heading=${this.heading} @cancel=${(e: Event) => this.cancel(e)}>
      <div class="form">
        <mh-stepper large data-autofocus value=${shown} spoken=${t('numberDialog.spoken', { name: this.heading, value: shown })}
          less=${t('numberDialog.lower', { name: this.heading })} more=${t('numberDialog.higher', { name: this.heading })}
          @step=${(e: CustomEvent<{ steps: -1 | 1 }>) => { e.stopPropagation(); this.step(e.detail.steps); }}></mh-stepper>
        <mh-text-field decimals label=${t('numberDialog.type')} .value=${this.typed} state=${value === null ? 'error' : 'idle'} help=${value === null ? t(this.byHand && groupedLike(this.typed) ? 'numberDialog.grouped' : 'numberDialog.invalid') : ''}
          @input=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.typed = e.detail.value; this.byHand = true; }}
          @submit=${(e: Event) => { e.stopPropagation(); this.done(); }}></mh-text-field>
        <p class="help">${t('logicWidget.flowNote')}</p>
      </div>
      <mh-button slot="actions" variant="text" @click=${(e: Event) => this.cancel(e)}>${t('section.dialog.cancel')}</mh-button>
      <mh-button slot="actions" ?disabled=${value === null} @click=${() => this.done()}>${t('numberDialog.done')}</mh-button>
    </mh-dialog>`;
  }
}

if (!customElements.get('mh-number-dialog')) customElements.define('mh-number-dialog', MhNumberDialog);

declare global {
  interface HTMLElementTagNameMap { 'mh-number-dialog': MhNumberDialog }
}
