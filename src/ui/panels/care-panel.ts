import { css, html, LitElement, nothing, type TemplateResult } from 'lit';
import type { WidgetTileSpec } from '../../dashboard/types';
import { careList, careOptions, type CareItem } from '../../widgets/care';
import { widgetName } from '../../widgets/catalog';
import type { UiContext } from '../app/context';
import { careCount } from '../tiles/care-face';
import { iconFor } from '../model/icon-for';
import { panelStyles } from './panel-styles';
import { sharedStyles } from '../parts/shared-styles';
import '../parts/sheet';
import '../parts/icon';

/**
 * The window of a maintenance widget: every device that asks for attention, in groups ("Reageert niet", "Batterij onder
 * 15%"), each a button to the window of that device. It follows the devices while it is open.
 */
export class MhCarePanel extends LitElement {
  static override properties = { ctx: { attribute: false }, spec: { attribute: false } };
  declare ctx: UiContext;
  declare spec: WidgetTileSpec | null;
  private stops: (() => void)[] = [];
  private listenedIds = '';

  static override styles = [sharedStyles, panelStyles, css`
    :host { display: contents; }
    section + section { margin-top: var(--space-16); }
    button.device { width: 100%; border: 0; font: inherit; color: inherit; text-align: start; cursor: pointer; }
    button.device:hover { background: color-mix(in srgb, currentColor var(--state-hover), var(--sheet-row-bg)); }
    button.device:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
    .badge { flex: none; width: var(--tile-icon-box); height: var(--tile-icon-box); display: grid; place-items: center; border-radius: var(--shape-full);
      background: var(--tile-warn-bg); color: var(--tile-warn-fg); --icon-size: var(--icon-m); }
    .text { display: grid; gap: var(--space-2); flex: 1; min-width: 0; }
    .name { font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong); overflow-wrap: anywhere; }
    .where { font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); overflow-wrap: anywhere; }
    .where:empty { display: none; }
    .reason { flex: none; font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong); font-variant-numeric: tabular-nums; }
    .help { margin: var(--space-16) var(--space-4) 0; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
  `];

  constructor() {
    super();
    this.ctx = undefined as unknown as UiContext;
    this.spec = null;
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stopListening();
  }

  private stopListening(): void {
    for (const stop of this.stops) stop();
    this.stops = [];
    this.listenedIds = '';
  }

  /** While open, every device and the list of devices; a device that joins is followed too. */
  private listen(): void {
    const open = this.spec !== null && this.ctx !== undefined && this.isConnected;
    const ids = open ? this.ctx.store.getDevices().map((device) => device.id) : [];
    // closed is '', so an open window without devices still listens for one that joins
    const key = open ? `open\n${ids.join('\n')}` : '';
    if (key === this.listenedIds) return;
    this.stopListening();
    if (!open) return;
    const redraw = () => this.requestUpdate();
    this.stops = [this.ctx.store.subscribeStructure(redraw), ...ids.map((id) => this.ctx.store.subscribeDevice(id, redraw))];
    this.listenedIds = key;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  protected override willUpdate(): void {
    this.listen();
  }

  private close(): void {
    this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
  }

  private open(deviceId: string): void {
    this.close();
    this.ctx.actions.openDevice(deviceId);
  }

  private row(item: CareItem): TemplateResult {
    const { t } = this.ctx;
    const { device } = item;
    const zone = (device.zoneId && this.ctx.store.getSnapshot()?.zones[device.zoneId]?.name) || '';
    const where = [zone, item.message ? t('care.homeySays', { message: item.message }) : ''].filter(Boolean).join(' · ');
    const reason = item.reason === 'unavailable' ? t('care.unavailable') : item.level === null ? t('care.flatShort') : t('widget.setting.percent', { n: item.level });
    const icon = iconFor({ kind: 'generic', id: `${device.id}:care`, deviceId: device.id, size: 'single', capabilityId: null }, device);
    return html`<button type="button" class="row device" @click=${() => this.open(device.id)}>
      <span class="badge" aria-hidden="true"><mh-icon name=${icon}></mh-icon></span>
      <span class="text"><span class="name">${device.name.trim() || t('tile.unnamed')}</span><span class="where">${where}</span></span>
      <span class="reason">${reason}</span><mh-icon name="chevron_right" aria-hidden="true"></mh-icon></button>`;
  }

  private group(kind: CareItem['reason'], title: string, items: readonly CareItem[]): TemplateResult | typeof nothing {
    const mine = items.filter((item) => item.reason === kind);
    if (mine.length === 0) return nothing;
    return html`<section class=${kind} aria-label=${title}><h3>${title}</h3><div class="rows">${mine.map((item) => this.row(item))}</div></section>`;
  }

  override render() {
    if (!this.ctx) return nothing;
    const { t } = this.ctx;
    const options = this.spec ? careOptions(this.spec.settings) : null;
    const items = this.spec && options ? careList(this.ctx.store.getDevices(), options) : [];
    return html`<mh-sheet .t=${t} ?open=${this.spec !== null} icon="battery_alert" heading=${this.spec ? widgetName(this.spec, t) : t('widget.care')}
        subheading=${items.length === 0 ? t('care.fine') : careCount(items, t)} @close=${(e: Event) => { e.stopPropagation(); this.close(); }}>
      ${this.group('unavailable', t('care.unavailable'), items)}
      ${this.group('battery', t('care.groupBattery', { n: options?.below ?? 0 }), items)}
      <p class="help">${t('care.help')}</p>
    </mh-sheet>`;
  }
}

if (!customElements.get('mh-care-panel')) customElements.define('mh-care-panel', MhCarePanel);

declare global {
  interface HTMLElementTagNameMap { 'mh-care-panel': MhCarePanel }
}
