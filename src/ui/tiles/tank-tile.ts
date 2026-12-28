import { css, html, nothing, type CSSResultGroup, type PropertyValues } from 'lit';
import type { DeviceTileSpec } from '../../dashboard/types';
import { tileStatePart } from '../part-names';
import { DeviceTileElement } from './tile-base';
import { valueStyles, valueTemplate } from './value-styles';

/**
 * The tank tile: the percentage large, the name, the content ("58 van 90 liter") and a bar.
 * In compact the level fills the whole tile. The level reaches the styles as --_level through the CSSOM.
 */
export class MhTankTile extends DeviceTileElement<Extract<DeviceTileSpec, { kind: 'tank' }>> {
  static override styles: CSSResultGroup = [DeviceTileElement.styles, valueStyles, css`
    .bar { position: relative; flex: none; height: var(--tank-bar-height); border-radius: var(--shape-full); background: var(--tank-track); overflow: hidden; }
    .bar i { position: absolute; inset: 0 auto 0 0; width: calc(var(--_level) * 1%); border-radius: var(--shape-full); background: var(--tank-fill); }
    :host([state="warn"]) .bar { background: var(--tank-warn-track) !important; }
    :host([state="warn"]) .bar i { background: var(--tank-warn-fill) !important; }
    :host([state="danger"]) .bar { background: var(--tank-alert-track) !important; }
    :host([state="danger"]) .bar i { background: var(--tank-alert-fill) !important; }
    :host([density="compact"]) .tile { background: linear-gradient(to right, var(--tank-compact-fill) calc(var(--_level) * 1%), var(--_bg) 0); }
    :host([density="compact"]) .bar { display: none; }
    /* at a limit the compact tank still shows how full it is, in the colour of the limit */
    :host([density="compact"][state="warn"]) .tile { background: linear-gradient(to right, var(--tank-warn-track) calc(var(--_level) * 1%), var(--tile-warn-bg) 0) !important; }
    :host([density="compact"][state="danger"]) .tile { background: linear-gradient(to right, var(--tank-alert-track) calc(var(--_level) * 1%), var(--tile-alert-bg) 0) !important; }
    :host([density="phone"]) .tile { flex-direction: column; align-items: stretch; gap: var(--space-8); }
    :host([density="phone"]) .bar { height: var(--space-8); }
  `];

  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    this.style.setProperty('--_level', String(this.view.level ?? 0));
  }

  protected override renderHead() {
    const { view } = this;
    return html`<div class="head"><span class="text">${valueTemplate(view.value)}<span class="name" part=${`tile-name ${tileStatePart(view.state)}`}>${view.name}</span>${this.renderState()}</span></div>`;
  }

  protected override renderState() {
    const { view } = this;
    if (this.concealed) return this.renderConcealed();
    if (view.limit) return this.renderLimit(view.limit);
    const text = view.stateText || view.subText;
    if (!text && !view.warn) return nothing;
    return html`<span class="state" part=${`tile-state ${tileStatePart(view.state)}`}>${view.warn ? html`<mh-icon class="warn" name="battery_alert" filled></mh-icon>` : nothing}<span>${text}</span></span>`;
  }

  protected override renderExtra() {
    return html`<div class="bar" aria-hidden="true"><i></i></div>`;
  }
}

if (!customElements.get('mh-tank-tile')) customElements.define('mh-tank-tile', MhTankTile);
