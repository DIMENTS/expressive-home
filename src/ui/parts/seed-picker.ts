import { css, html, nothing, type PropertyValues } from 'lit';
import { inkOn } from '../../theme/legible';
import { ChoiceBase } from './choice-group';
import './icon';
import { sharedStyles } from './shared-styles';

/**
 * Colours to choose one of, each a card with its code on it, as a radio group. Reports `change` with { seed }, also of the one
 * that is chosen already: whoever taps it wants to see it.
 */
export class MhSeedPicker extends ChoiceBase {
  static override properties = { ...ChoiceBase.properties, seeds: { attribute: false } };

  /** As #rrggbb. */
  declare seeds: readonly string[];

  constructor() {
    super();
    this.seeds = [];
  }

  static override styles = [sharedStyles, css`
    :host { display: block; }
    .group { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: var(--space-10); }
    .option {
      box-sizing: border-box; cursor: pointer; display: flex; flex-direction: column; justify-content: space-between; align-items: flex-end; min-width: 0; height: var(--files-seed-height);
      padding: var(--space-8); border-radius: var(--shape-lg); background: var(--_seed); color: var(--_ink); --icon-size: var(--icon-m);
    }
    .option[aria-checked="true"] { box-shadow: 0 0 0 var(--space-2) var(--sheet-bg), 0 0 0 calc(var(--space-2) + var(--look-card-ring)) var(--c-primary); }
    .option:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: calc(var(--space-2) + var(--look-card-ring) + var(--focus-offset)); }
    .code { align-self: stretch; margin-top: auto; font-family: var(--share-code-font); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); overflow: hidden; text-overflow: ellipsis; }
  `];

  protected override willUpdate(changed: PropertyValues): void {
    if (changed.has('seeds')) this.options = this.seeds.map((seed) => ({ id: seed, label: seed }));
  }

  protected override updated(): void {
    // through the CSSOM: the content security policy allows no style attribute
    for (const option of this.shadowRoot?.querySelectorAll<HTMLElement>('[data-id]') ?? []) {
      const seed = option.dataset['id']!;
      option.style.setProperty('--_seed', seed);
      option.style.setProperty('--_ink', inkOn(seed));
    }
  }

  protected override choose(id: string, focus = false): void {
    if (id === this.value && !this.disabled) this.reportChange(id);
    else super.choose(id, focus);
  }

  protected override reportChange(seed: string): void {
    this.dispatchEvent(new CustomEvent('change', { detail: { seed }, bubbles: true, composed: true }));
  }

  override render() {
    return html`<div class="group" role="radiogroup" aria-label=${this.label}>${this.options.map((option, index) =>
      this.renderOption(option, index, html`${option.id === this.value ? html`<mh-icon name="check_circle" filled></mh-icon>` : nothing}<span class="code">${option.label}</span>`))}</div>`;
  }
}

if (!customElements.get('mh-seed-picker')) customElements.define('mh-seed-picker', MhSeedPicker);

declare global {
  interface HTMLElementTagNameMap { 'mh-seed-picker': MhSeedPicker }
}
