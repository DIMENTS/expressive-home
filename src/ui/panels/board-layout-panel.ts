import { LitElement, css, html, nothing } from 'lit';
import { t as dutch, type Translate } from '../../i18n';
import type { BoardArrangement, GridColumns, PanelCorner } from '../../layout/types';
import { panelOf } from '../../storage/layout-normalize';
import { sharedStyles } from '../parts/shared-styles';
import { panelStyles } from './panel-styles';
import '../parts/choice-group';
import '../parts/note';
import '../parts/radio-list';
import '../parts/sheet';
import '../parts/switch';

type ArrangementKind = 'standard' | 'grid' | 'panel';
type PanelArrangement = Extract<BoardArrangement, { kind: 'panel' }>;
/** Whether a panel can be over the whole screen: it cannot be offered, it can, not with what stands on it now, or on other screens than this one. */
export type FullChoice = 'none' | 'yes' | 'tile' | 'fully';

const COLUMN_CHOICES: readonly GridColumns[] = [1, 2, 3, 4];
/** The usual corner first. */
const CORNERS: readonly PanelCorner[] = ['br', 'bl', 'tr', 'tl'];

/**
 * "Dashboard-indeling": lets the user choose Standard (7:5), a flowing grid (1-4 columns), or Panel view
 * (with an optional hidden header, or over the whole screen with its button in a corner). Reports `set-arrangement`
 * with `{ arrangement }` and `close`.
 */
export class MhBoardLayoutPanel extends LitElement {
  static override properties = {
    open: { type: Boolean },
    boardName: { type: String },
    arrangement: { attribute: false },
    isOverview: { type: Boolean },
    automatic: { type: Boolean },
    full: { type: String },
    t: { attribute: false },
  };

  declare open: boolean;
  declare boardName: string;
  declare arrangement: BoardArrangement | null;
  declare isOverview: boolean;
  declare automatic: boolean;
  /** Whether the whole screen can be chosen; `none` until the app says so. */
  declare full: FullChoice;
  declare t: Translate;

  constructor() {
    super();
    this.open = false;
    this.boardName = '';
    this.arrangement = null;
    this.isOverview = false;
    this.automatic = false;
    this.full = 'none';
    this.t = dutch;
  }

  static override styles = [sharedStyles, panelStyles, css`
    .stack { display: grid; gap: var(--space-20); }
    .line { margin: var(--space-8) var(--space-4) 0; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
  `];

  private emit(arrangement: BoardArrangement | null): void {
    this.dispatchEvent(new CustomEvent('set-arrangement', { detail: { arrangement }, bubbles: true, composed: true }));
  }

  private chooseKind(kind: ArrangementKind): void {
    if (kind === 'standard') this.emit(null);
    else if (kind === 'grid') this.emit({ kind: 'grid', columns: this.arrangement?.kind === 'grid' ? this.arrangement.columns : 3 });
    else this.emit({ kind: 'panel' });
  }

  private chooseColumns(value: string): void {
    const columns = Number(value) as GridColumns;
    if (COLUMN_CHOICES.includes(columns)) this.emit({ kind: 'grid', columns });
  }

  /** The panel as it is, with this changed. */
  private panelWith(change: Partial<Record<keyof Omit<PanelArrangement, 'kind'>, unknown>>): void {
    this.emit(panelOf({ ...(this.arrangement?.kind === 'panel' ? this.arrangement : {}), ...change }));
  }

  private renderFull({ full: chosen, corner = 'br' }: PanelArrangement) {
    const { t, full } = this;
    const on = chosen === true;
    if (full === 'none' || (full === 'tile' && !on)) return nothing;
    return html`<section><div class="row">
        <span class="label">${t('boardLayout.full')}<small>${t('boardLayout.fullHelp')}</small></span>
        <mh-switch label=${t('boardLayout.full')} ?checked=${on}
          @change=${(e: CustomEvent<{ checked: boolean }>) => { e.stopPropagation(); this.panelWith({ full: e.detail.checked }); }}></mh-switch>
      </div><p class="line">${t(full === 'tile' ? 'boardLayout.fullNotTile' : full === 'fully' ? 'boardLayout.fullNotFully' : 'boardLayout.fullPhone')}</p></section>
      ${on && full !== 'tile' ? html`<section><h3>${t('boardLayout.corner')}</h3><div class="row stack">
        <mh-radio-list label=${t('boardLayout.corner')} .value=${corner} .options=${CORNERS.map((id) => ({ id, label: t(`boardLayout.corner.${id}`) }))}
          @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.panelWith({ corner: e.detail.value }); }}></mh-radio-list>
      </div></section>` : nothing}`;
  }

  override render() {
    const { t, arrangement } = this;
    const kind: ArrangementKind = arrangement === null || arrangement.kind === 'pages' ? 'standard' : arrangement.kind;
    return html`<mh-sheet .t=${t} ?open=${this.open} heading=${t('boardLayout.title')} subheading=${this.boardName} icon="grid_view"
      @close=${(e: Event) => { e.stopPropagation(); this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true })); }}>
      <div class="stack">
        ${this.isOverview && this.automatic ? html`<mh-note icon="info">${t('boardLayout.overviewNote')}</mh-note>` : nothing}
        <section><h3>${t('boardLayout.kind')}</h3>
          <mh-choice-group label=${t('boardLayout.kind')} .value=${kind}
            .options=${[
              { id: 'standard', label: t('boardLayout.standard'), icon: 'dashboard' as const },
              { id: 'grid', label: t('boardLayout.grid'), icon: 'grid_view' as const },
              { id: 'panel', label: t('boardLayout.panel'), icon: 'fit_width' as const },
            ]}
            @change=${(e: CustomEvent<{ value: ArrangementKind }>) => { e.stopPropagation(); this.chooseKind(e.detail.value); }}></mh-choice-group>
        </section>
        ${arrangement?.kind === 'grid' ? html`<section><h3>${t('boardLayout.columns')}</h3>
          <mh-choice-group label=${t('boardLayout.columns')} .value=${String(arrangement.columns)}
            .options=${COLUMN_CHOICES.map((n) => ({ id: String(n), label: String(n) }))}
            @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.chooseColumns(e.detail.value); }}></mh-choice-group>
          <p class="line">${t('boardLayout.columnsHelp')}</p></section>` : nothing}
        ${arrangement?.kind === 'panel' ? html`<section><div class="row">
          <span class="label">${t('boardLayout.hideHeader')}<small>${t('boardLayout.hideHeaderHelp')}</small></span>
          <mh-switch label=${t('boardLayout.hideHeader')} ?checked=${arrangement.hideHeader === true}
            @change=${(e: CustomEvent<{ checked: boolean }>) => { e.stopPropagation(); this.panelWith({ hideHeader: e.detail.checked }); }}></mh-switch>
        </div></section>${this.renderFull(arrangement)}` : nothing}
      </div>
    </mh-sheet>`;
  }
}

if (!customElements.get('mh-board-layout-panel')) customElements.define('mh-board-layout-panel', MhBoardLayoutPanel);

declare global {
  interface HTMLElementTagNameMap { 'mh-board-layout-panel': MhBoardLayoutPanel }
}
