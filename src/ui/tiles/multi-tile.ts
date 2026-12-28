import { css, html, nothing, type CSSResultGroup } from 'lit';
import type { DeviceTileSpec } from '../../dashboard/types';
import { DeviceTileElement } from './tile-base';

/** The wide multi-value tile: icon beside name and status, then three cells with value and label; in compact the values sit on the right. */
export class MhMultiTile extends DeviceTileElement<Extract<DeviceTileSpec, { kind: 'multi' }>> {
  static override styles: CSSResultGroup = [DeviceTileElement.styles, css`
    .cells { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-8); }
    .cell {
      display: grid; align-content: start; gap: var(--space-2); min-width: 0; padding: var(--space-10) var(--space-12);
      border-radius: var(--tile-cell-radius); background: var(--tile-cell-bg);
    }
    b { --_size: var(--tile-value-small); font-size: var(--_size); line-height: var(--type-value-line); font-weight: var(--weight-strong); overflow-wrap: anywhere; }
    /* a unit that does not fit beside its value goes under it */
    b .unit { display: inline-block; font-size: calc(var(--_size) * .62); font-weight: var(--weight-medium); margin-left: var(--space-2); }
    .label {
      font-size: var(--type-label-s-size); line-height: var(--type-label-s-line); font-weight: var(--weight-regular); color: var(--_state);
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap; --icon-size: var(--icon-xs);
    }
    .label mh-icon { display: inline-block; vertical-align: text-bottom; margin-right: var(--space-2); }
    /* attention colours its cell, and own CSS cannot take that away */
    .cell[data-level="warn"] { background: var(--tile-cell-warn-bg) !important; color: var(--tile-cell-warn-fg) !important; }
    .cell[data-level="warn"] .label { color: var(--tile-cell-warn-fg) !important; }
    .dot { display: none; }
    /* in a row: the values whole, then what they are called and the name, as far as there is room */
    :host([density="compact"][wide]) .face { flex: 1 1 var(--tile-wide-face-basis); min-width: var(--tile-icon-box); overflow: hidden; }
    :host([density="compact"]) .cells { display: flex; gap: var(--space-16); margin-left: auto; min-width: min-content; }
    :host([density="compact"]) .cell { min-width: min-content; padding: 0; background: none; text-align: right; }
    /* in a row a cell has no ground: a dot before the value says attention, the cell keeps the colours of the tile */
    :host([density="compact"]) .cell[data-level="warn"] { background: none !important; color: inherit !important; }
    :host([density="compact"]) .cell[data-level="warn"] .label { color: var(--_state) !important; }
    :host([density="compact"]) .cell[data-level="warn"] .dot {
      display: inline-block; width: var(--space-8); height: var(--space-8); margin-right: var(--space-4); vertical-align: middle;
      border-radius: var(--shape-full); background: var(--tile-icon-warn-bg);
    }
    :host([density="compact"]) b { --_size: var(--type-label-l-size); white-space: nowrap; }
    :host([density="compact"]) .label { white-space: normal; word-break: break-all; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 1; }
    /* the cells under the name: beside it there is no room for what they are called */
    :host([density="phone"]) .tile { flex-direction: column; align-items: stretch; gap: var(--space-8); }
    :host([density="phone"]) .face { flex: 0 0 auto; }
    :host([density="phone"]) .cells { gap: var(--space-6); }
    :host([density="phone"]) .cell { padding: var(--space-6) var(--space-8); align-content: start; }
    :host([density="phone"]) b { --_size: var(--type-label-l-size); line-height: var(--type-label-l-line); white-space: normal; }
    :host([density="phone"]) b .unit { display: inline-block; }
    :host([density="phone"]) .label { white-space: normal; overflow-wrap: anywhere; hyphens: auto; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
  `];

  protected override renderExtra() {
    return html`<div class="cells" aria-hidden="true">${this.view.cells.map((cell) => {
      const level = cell.level ?? null;
      return html`<div class="cell" data-level=${level ?? nothing}>
        <b>${level ? html`<i class="dot"></i>` : nothing}${cell.value.text}${cell.value.unit ? html`<span class="unit">${cell.value.unit}</span>` : nothing}</b>
        <span class="label">${level ? html`<mh-icon name=${level === 'alarm' ? 'error' : 'warning'} ?filled=${level === 'alarm'}></mh-icon>` : nothing}<span>${cell.label}</span></span>
      </div>`;
    })}</div>`;
  }
}

if (!customElements.get('mh-multi-tile')) customElements.define('mh-multi-tile', MhMultiTile);
