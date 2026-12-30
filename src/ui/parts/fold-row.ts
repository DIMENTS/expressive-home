import { LitElement, css, html, nothing } from 'lit';
import type { IconName } from '../icons/icons';
import { sharedStyles } from './shared-styles';
import './icon';

/**
 * One row that folds open: what is chosen now with a line under it, and in the slot what can be chosen. It is a details
 * of the browser, which hears the keys and says whether it is open. Reports `toggle` { open } when somebody opens or
 * folds it, not when `open` is set.
 */
export class MhFoldRow extends LitElement {
  static override properties = {
    icon: { type: String },
    heading: { type: String },
    sub: { type: String },
    label: { type: String },
    named: { type: Boolean, reflect: true },
    open: { type: Boolean, reflect: true },
  };

  declare icon: IconName;
  declare heading: string;
  /** A line under the heading; '' is none. */
  declare sub: string;
  /** What the row is about, for who hears it: a heading above it says the same to who sees it. */
  declare label: string;
  /** The heading is the name of the row, and not what is chosen: it stands as the rows of a panel beside it do. */
  declare named: boolean;
  declare open: boolean;

  constructor() {
    super();
    this.icon = 'tune';
    this.heading = '';
    this.sub = '';
    this.label = '';
    this.named = false;
    this.open = false;
  }

  static override styles = [sharedStyles, css`
    :host { display: block; }
    details { border-radius: var(--sheet-row-radius); background: var(--sheet-row-bg); }
    /* what stands in a details inherits from a part of the browser in between, and not from the details */
    summary, .inside { box-sizing: border-box; }
    summary {
      cursor: pointer; list-style: none; display: flex; align-items: center; gap: var(--space-16); min-height: max(var(--target-min), var(--sheet-row-height));
      padding: var(--space-6) var(--space-16); border-radius: var(--sheet-row-radius); --icon-size: var(--icon-l);
    }
    summary::-webkit-details-marker { display: none; }
    summary:hover { background: color-mix(in srgb, currentColor var(--state-hover), transparent); }
    summary:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: calc(-1 * var(--focus-width)); }
    summary > mh-icon { flex: none; color: var(--c-on-surface-variant); }
    .text { flex: 1; min-width: 0; font-size: var(--type-body-l-size); line-height: var(--type-body-l-line); overflow-wrap: anywhere; }
    small { display: block; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    :host([named]) summary { gap: var(--space-12); padding-block: var(--space-10); }
    :host([named]) .text { font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong); }
    :host([named]) small { font-weight: var(--weight-regular); }
    .arrow { transition: transform var(--motion-spatial); }
    details[open] .arrow { transform: rotate(180deg); }
    .inside { padding: var(--space-4) var(--space-16) var(--space-16); }
  `];

  private onToggle(event: Event): void {
    event.stopPropagation();
    const { open } = event.target as HTMLDetailsElement;
    if (open === this.open) return;
    this.open = open;
    this.dispatchEvent(new CustomEvent('toggle', { detail: { open }, bubbles: true, composed: true }));
  }

  override render() {
    return html`<details ?open=${this.open} @toggle=${(event: Event) => this.onToggle(event)}>
      <summary><mh-icon name=${this.icon}></mh-icon><span class="text">${this.label ? html`<span class="unseen">${this.label}: </span>` : nothing}${this.heading}${this.sub ? html` <small>${this.sub}</small>` : nothing}</span>
        <mh-icon class="arrow" name="keyboard_arrow_down"></mh-icon></summary>
      <div class="inside"><slot></slot></div>
    </details>`;
  }

  override focus(options?: FocusOptions): void {
    this.shadowRoot?.querySelector('summary')?.focus(options);
  }
}

if (!customElements.get('mh-fold-row')) customElements.define('mh-fold-row', MhFoldRow);

declare global {
  interface HTMLElementTagNameMap { 'mh-fold-row': MhFoldRow }
}
