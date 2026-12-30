import { css, html, nothing, type CSSResultGroup, type PropertyValues } from 'lit';
import { realValueOf, statusOf } from '../../controls/real-state';
import type { DeviceTileSpec } from '../../dashboard/types';
import type { Device } from '../../homey/types';
import { TILE_ROW_WIDE_NARROW_PX } from '../breakpoints';
import { safeLetters } from '../parts/shared-styles';
import { pixels } from '../pixels';
import { DeviceTileElement } from './tile-base';

/** A number of so many figures that it would break off in a narrow cell, and read as another number. */
const LONG = /^[-−+]?[\d.,\s]{6,}$/;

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
    /* a long number stays whole: smaller, and never in two */
    .cell[data-long] b { overflow-wrap: normal; }
    :host([density="comfortable"]) .cell[data-long] b { --_size: var(--type-label-l-size); }
    /* a value that is a real state keeps to letters of the app */
    .cell[data-kept] b { ${safeLetters} }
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
    /* closer together where the button for a menu takes room of a narrow one: or nothing of the name would be left */
    @container (width < ${TILE_ROW_WIDE_NARROW_PX}px) {
      :host([gestures][density="compact"]) .cells { gap: var(--space-8); }
    }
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
    /* free: the cells right under the head, or down where there is room for more; in a row the head is as wide as the plain tile has it */
    .inside { grid-template-rows: auto minmax(0, 1fr); }
    .inside > .cells { align-self: start; }
    :host(:is([data-rows], [panel])) .inside > .cells { align-self: end; }
    :host([density="compact"]) .inside { grid-template: minmax(0, 1fr) / var(--_face, minmax(var(--tile-icon-box), 1fr)) minmax(min-content, auto); }
    :host([density="compact"]) .inside > .head { overflow: hidden; }
    :host([density="compact"]) .inside > .cells { align-self: center; }
  `];

  protected override readonly extraIsControl = false;

  /** The head of the unseen plain tile, whose width is taken over, and how to stop. */
  private measured: Element | null = null;
  private measuring: ResizeObserver | null = null;

  /** In a row the head and the values give way to each other, which no grid does: a free tile asks the plain one how wide its head is. */
  private measureFace(): void {
    const face = this.density === 'compact' && this.isConnected ? this.renderRoot.querySelector('.keep > .face') : null;
    if (face === this.measured) return;
    this.measuring?.disconnect();
    this.measuring = null;
    this.measured = face;
    if (!face || typeof ResizeObserver === 'undefined') return;
    // told after the layout and before anything is seen
    this.measuring = new ResizeObserver((entries) => {
      const width = entries[entries.length - 1]?.contentRect.width;
      if (!width) return;
      this.renderRoot.querySelector<HTMLElement>('.inside')?.style.setProperty('--_face', pixels(width));
      this.laidOut();
    });
    this.measuring.observe(face);
  }

  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    this.measureFace();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.hasUpdated) this.measureFace();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.measureFace();
  }

  protected override saysReal(device: Device): boolean {
    const status = statusOf(device);
    return status !== undefined && realValueOf(device, status.id) !== null;
  }

  protected override renderExtra() {
    const device = this.ctx.style?.ownLetters ? this.ctx.store.getDevice(this.spec.deviceId) : undefined;
    return html`<div class="cells" aria-hidden="true">${this.view.cells.map((cell, index) => {
      const level = cell.level ?? null;
      const kept = device !== undefined && realValueOf(device, this.spec.capabilityIds[index]!) !== null;
      return html`<div class="cell" part=${this.inner('tile-value')} data-level=${level ?? nothing} ?data-long=${LONG.test(cell.value.text)} ?data-kept=${kept}>
        <b>${level ? html`<i class="dot"></i>` : nothing}${cell.value.text}${cell.value.unit ? html`<span class="unit">${cell.value.unit}</span>` : nothing}</b>
        <span class="label">${level ? html`<mh-icon name=${level === 'alarm' ? 'error' : 'warning'} .set=${'material'} ?filled=${level === 'alarm'}></mh-icon>` : nothing}<span>${cell.label}</span></span>
      </div>`;
    })}</div>`;
  }
}

if (!customElements.get('mh-multi-tile')) customElements.define('mh-multi-tile', MhMultiTile);
