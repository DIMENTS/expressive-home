import { css, html, LitElement, nothing } from 'lit';
import type { WidgetTileSpec } from '../../dashboard/types';
import type { ReadState } from '../../widgets/live-reads';
import { shownVariables, variableName, type Variable } from '../../widgets/logic';
import { widgetName } from '../../widgets/catalog';
import type { UiContext } from '../app/context';
import { VariableSetting, variableControl, variableStyles } from '../tiles/logic-face';
import { panelStyles } from './panel-styles';
import { sharedStyles } from '../parts/shared-styles';
import '../parts/sheet';

/**
 * The window behind "More +N" of a Logic widget: all its variables, in the order chosen, each a row with its name and
 * value, and with changing on the same switch and pencil as on the tile. It reads the variables only while it is open.
 */
export class MhLogicPanel extends LitElement {
  static override properties = { ctx: { attribute: false }, spec: { attribute: false }, read: { state: true } };
  declare ctx: UiContext;
  declare spec: WidgetTileSpec | null;
  declare read: ReadState<Variable[]> | null;
  private stops: (() => void)[] = [];
  private readonly setting = new VariableSetting(this);

  static override styles = [sharedStyles, panelStyles, variableStyles, css`
    :host { display: contents; }
    .row { min-height: var(--target-min); }
    .row .what { flex: 1; min-width: 0; overflow-wrap: anywhere; font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); }
    .row .value { max-width: 50%; text-align: end; font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); }
    .stale { opacity: var(--state-disabled-content); }
    .help { margin: var(--space-16) var(--space-4) 0; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
  `];

  constructor() {
    super();
    this.ctx = undefined as unknown as UiContext;
    this.spec = null;
    this.read = null;
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stopListening();
  }

  private stopListening(): void {
    for (const stop of this.stops) stop();
    this.stops = [];
  }

  protected override willUpdate(): void {
    const open = this.spec !== null && this.ctx !== undefined && this.isConnected;
    if (!open) { this.stopListening(); this.read = null; return; }
    const source = this.ctx.widgets?.variables;
    if (this.stops.length > 0 || !source) return;
    this.stops = [source.listen((state) => { this.setting.heard(state); this.read = state; })];
  }

  private close(): void {
    this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
  }

  override render() {
    if (!this.ctx) return nothing;
    const { t } = this.ctx;
    const all = this.spec && this.read?.value ? this.setting.apply(shownVariables(this.read.value, this.spec.settings)) : [];
    const adjust = this.spec?.settings['adjust'] === true;
    const mayNot = adjust && (this.ctx.status().missingWidgets ?? []).includes('changeLogic');
    return html`<mh-sheet .t=${t} ?open=${this.spec !== null} icon="tune" heading=${this.spec ? this.spec.label ?? widgetName(this.spec, t) : t('widget.logic')}
        @close=${(e: Event) => { e.stopPropagation(); this.close(); }}>
      <div class="rows${this.read?.error ? ' stale' : ''}">${all.map((variable) => html`<div class="row" part="variable">
        <span class="what">${variableName(variable, t)}</span>${variableControl(this.ctx, variable, { adjust, setting: this.setting })}</div>`)}</div>
      ${mayNot ? html`<p class="help">${t('logicWidget.noChangeRight')}</p>` : adjust ? html`<p class="help">${t('logicWidget.flowNoteAll')}</p>` : nothing}
    </mh-sheet>`;
  }
}

if (!customElements.get('mh-logic-panel')) customElements.define('mh-logic-panel', MhLogicPanel);

declare global {
  interface HTMLElementTagNameMap { 'mh-logic-panel': MhLogicPanel }
}
