import { LitElement, css, html } from 'lit';
import { keptLetters, sharedStyles } from './shared-styles';
import './icon';

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

/**
 * Digits on the page itself, for a touch screen that does not bring up a keyboard, such as a smart display. The keys
 * stand as on a telephone, with closing and erasing beside the zero. Reports `digit` { digit }, `erase` and `close`; what
 * is typed is kept by who listens. A tap leaves the focus where it was, so a real keyboard goes on working in the field.
 */
export class MhDigitPad extends LitElement {
  static override properties = {
    label: { type: String },
    eraseLabel: { type: String },
    closeLabel: { type: String },
  };

  /** What the keys are for, for a screen reader. */
  declare label: string;
  declare eraseLabel: string;
  declare closeLabel: string;

  constructor() {
    super();
    this.label = '';
    this.eraseLabel = '';
    this.closeLabel = '';
  }

  static override styles = [sharedStyles, css`
    :host { display: block; }
    .keys { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-8); ${keptLetters} }
    button {
      all: unset; box-sizing: border-box; cursor: pointer; display: grid; place-items: center; min-height: var(--field-height); border-radius: var(--button-radius);
      background: var(--section-bg); color: var(--section-fg); font-size: var(--type-title-size); line-height: var(--type-title-line); font-weight: var(--weight-strong);
      touch-action: manipulation; user-select: none; -webkit-user-select: none;
      transition: border-radius var(--motion-spatial), transform var(--motion-spatial), background-color var(--motion-effects);
    }
    button:active { border-radius: var(--button-radius-pressed); transform: scale(var(--press-scale)); }
    button:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
    /* closing and erasing are no digits, and look like it */
    .side { background: none; color: inherit; }
    /* a finger leaves no hover behind: the last key would look chosen */
    @media (hover: hover) {
      button:hover { background: color-mix(in srgb, var(--section-fg) var(--state-hover), var(--section-bg)); }
      .side:hover { background: color-mix(in srgb, currentColor var(--state-hover), transparent); }
    }
  `];

  private report(type: 'erase' | 'close'): void {
    this.dispatchEvent(new CustomEvent(type));
  }

  private renderDigit(digit: string) {
    return html`<button type="button" @click=${() => { this.dispatchEvent(new CustomEvent('digit', { detail: { digit } })); }}>${digit}</button>`;
  }

  override render() {
    return html`<div class="keys" role="group" aria-label=${this.label} @mousedown=${(event: Event) => { event.preventDefault(); }}>
      ${DIGITS.map((digit) => this.renderDigit(digit))}
      <button type="button" class="side" aria-label=${this.closeLabel} @click=${() => { this.report('close'); }}><mh-icon name="close"></mh-icon></button>
      ${this.renderDigit('0')}
      <button type="button" class="side" aria-label=${this.eraseLabel} @click=${() => { this.report('erase'); }}><mh-icon name="backspace"></mh-icon></button>
    </div>`;
  }
}

if (!customElements.get('mh-digit-pad')) customElements.define('mh-digit-pad', MhDigitPad);

declare global {
  interface HTMLElementTagNameMap { 'mh-digit-pad': MhDigitPad }
}
