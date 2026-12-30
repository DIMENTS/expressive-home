import { css, html, LitElement, nothing } from 'lit';
import type { WidgetTileSpec } from '../../dashboard/types';
import { widgetName } from '../../widgets/catalog';
import type { UiContext } from '../app/context';
import '../parts/sheet';
import '../tiles/list-face';

/**
 * The window with the whole list of a List widget: the same list as on the tile, without a limit and with every text in
 * full. Without a widget it is closed, as when its tile is gone from the dashboard.
 */
export class MhListPanel extends LitElement {
  static override properties = { ctx: { attribute: false }, spec: { attribute: false }, done: { type: Boolean }, count: { state: true } };
  declare ctx: UiContext;
  declare spec: WidgetTileSpec | null;
  /** It opens with what was ticked off unfolded. */
  declare done: boolean;
  /** How many lines are open, as the list tells. */
  private declare count: number | null;

  static override styles = css`:host { display: contents; }`;

  constructor() {
    super();
    this.ctx = undefined as unknown as UiContext;
    this.spec = null;
    this.done = false;
    this.count = null;
  }

  protected override willUpdate(): void {
    if (this.spec === null) this.count = null;
  }

  override render() {
    if (!this.ctx) return nothing;
    const { t } = this.ctx;
    return html`<mh-sheet .t=${t} ?open=${this.spec !== null} icon="checklist" heading=${this.spec ? widgetName(this.spec, t) : t('widget.list')}
        subheading=${this.count === null ? '' : t('list.open', { n: this.count })}
        @close=${(event: Event) => { event.stopPropagation(); this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true })); }}>
      ${this.spec ? html`<mh-list-face whole .ctx=${this.ctx} .spec=${this.spec} .unfolded=${this.done}
        @list-count=${(event: CustomEvent<{ n: number | null }>) => { this.count = event.detail.n; }}></mh-list-face>` : nothing}
    </mh-sheet>`;
  }
}

if (!customElements.get('mh-list-panel')) customElements.define('mh-list-panel', MhListPanel);

declare global {
  interface HTMLElementTagNameMap { 'mh-list-panel': MhListPanel }
}
