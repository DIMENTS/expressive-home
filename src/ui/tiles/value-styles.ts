import { css, html, nothing, type TemplateResult } from 'lit';
import type { Formatted } from '../../i18n/format';

/** The large value of a sensor or tank tile, with its unit at half size. */
export const valueStyles = css`
  .head { gap: var(--space-8); }
  .value {
    --_size: var(--type-value-size);
    font-family: var(--font-display, inherit); font-size: var(--_size); line-height: var(--type-value-line); font-weight: var(--weight-strong);
    letter-spacing: var(--tracking-display); white-space: nowrap;
  }
  .unit { font-size: calc(var(--_size) / 2); font-weight: var(--weight-medium); letter-spacing: 0; margin-left: var(--space-2); }
  :host([density="compact"]) .value { --_size: var(--tile-value-small); }
  :host([density="compact"]) .text { flex: 1; grid-template-columns: 1fr auto; align-items: center; column-gap: var(--space-8); }
  :host([density="compact"]) .value { grid-column: 2; grid-row: 1 / span 2; }
  /* free: the copy that gives the line of the state its place, with sizes that own CSS lower down has no say in */
  .stands { --_gap: var(--space-8); }
  .stands .unit { margin-left: calc(var(--space-8) / 4); }
  :host([density="compact"]) .stands .value { --_size: var(--box-state-value); }
  /* a value with a long unit, such as a price, that is wider than the tile: its unit goes under it */
  :host([density="comfortable"]) .value:has(.unit) { white-space: normal; }
  :host(:not([density="compact"])) .unit { display: inline-block; }
  /* close under it; not in a free tile, where own CSS says how its lines are set out */
  :host([density="comfortable"]) .tile:not(.free) .value { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 var(--space-2); }
  :host([density="comfortable"]) .tile:not(.free) .unit { margin: 0; }
  /* a value that does not fit beside the icon goes under it, and its unit under the value */
  :host([density="phone"]) .value { --_size: var(--tile-value-small); white-space: normal; }
  :host([density="phone"]) .head { flex-wrap: wrap; gap: var(--space-4) var(--space-8); }
  :host([density="phone"]) .text { flex: 1 1 0; min-width: min-content; }
`;

/** A value with its unit apart, so the unit can be set smaller; `part` is its name for own CSS. */
export function valueTemplate(value: Formatted | null, part: string | typeof nothing): TemplateResult | typeof nothing {
  if (!value) return nothing;
  return html`<span class="value" part=${part}>${value.text}${value.unit ? html`<span class="unit">${value.unit}</span>` : nothing}</span>`;
}
