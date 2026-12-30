import { css, html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import type { ShowRule, TileCols, TileRows, TileSize, WidgetTileSpec } from '../../dashboard/types';
import type { HomeySnapshot } from '../../homey/types';
import { across } from '../../i18n/format';
import type { BoardView } from '../../layout/board';
import { effectiveCols, effectiveRows } from '../../layout/tiles';
import type { TileLayout } from '../../layout/types';
import { ruleText } from '../../smart/describe';
import type { ScreenKind } from '../../smart/screens';
import { rustigExpressive } from '../../theme/rustig-expressive';
import { widgetIcon, widgetName } from '../../widgets/catalog';
import type { SettingDef } from '../../widgets/settings';
import type { WidgetSpan } from '../../widgets/widget-file';
import { WIDGET_LIMITS } from '../../widgets/widget-ref';
import { SECOND_ROW } from '../model/phone-tiles';
import { FilledTexts } from '../parts/filled-text';
import { withRule, type MhRulePicker } from './smart-parts';
import { WidgetFields } from './widget-fields';
import { WrittenText, onSheetStyles } from './written-text';
import './smart-parts';
import '../parts/button';
import '../parts/choice-group';
import '../parts/icon';
import '../parts/sheet';

export type { PickOption, WidgetPicks } from './widget-fields';
/** The row of the size, beside those of the settings: no setting has such an id. */
const SIZE = '#size';

/**
 * "Widget instellen": the widget's own settings, as it describes them, when and on which screens it is shown, its size, and removing it.
 * Every change is reported at once as `set-tile` { patch, typing }, like the window of a tile; the text of a note, which
 * can have values in it, only while it can be stored. The name of a list is reported as `set-store-title` { store, title,
 * typing }, and a store that comes for a tile whose window is closed by then as `set-store` { tileId, store }. A condition,
 * or a device for that text, is chosen in a second stand of the panel.
 */
export class MhWidgetPanel extends WidgetFields {
  static override properties = {
    sizes: { attribute: false },
    span: { attribute: false },
    sectionName: { type: String },
    inPanel: { type: Boolean },
    snapshot: { attribute: false },
    board: { attribute: false },
    names: { attribute: false },
    now: { type: String },
    picking: { state: true },
    ruleIndex: { state: true },
  };

  declare sizes: readonly TileSize[];
  /** The sizes an own widget says it can have; null for any other, which has `sizes`. */
  declare span: WidgetSpan | null;
  declare sectionName: string;
  /** True when the widget fills a Panel dashboard: width and height controls do not apply. */
  declare inPanel: boolean;
  /** All devices, for a condition. */
  declare snapshot: HomeySnapshot | null;
  /** The open dashboard, so the list of devices can say what is on it. */
  declare board: BoardView | null;
  /** The names kept of devices and values, for a condition on one that is gone. */
  declare names: Readonly<Record<string, string>>;
  /** What this device is; without it nothing can be chosen of the screens the widget is on. */
  declare now: ScreenKind | undefined;
  /** The picker of a condition instead of the settings. */
  declare picking: boolean;
  /** The condition being changed; null for a new one. */
  declare ruleIndex: number | null;
  /** How often a condition was opened: each time the picker starts afresh. */
  private ruleOpenings = 0;
  private readonly note = new WrittenText(this, { ctx: () => this.ctx!, place: 'note', plainMax: WIDGET_LIMITS.text, changed: () => this.setNote() });
  private readonly texts = new FilledTexts(this, { ctx: () => this.ctx ?? undefined, uses: () => (this.open && this.isNote ? [this.note.use] : []) });

  static override styles = [WidgetFields.styles, onSheetStyles, css`
    .fields[hidden] { display: none; }
  `];

  constructor() {
    super();
    this.sizes = ['single', 'wide'];
    this.span = null;
    this.sectionName = '';
    this.inPanel = false;
    this.snapshot = null;
    this.board = null;
    this.names = {};
    this.now = undefined;
    this.picking = false;
    this.ruleIndex = null;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    const another = this.isOther(changed);
    if (another) this.picking = false;
    const afresh = another || (changed.has('ctx') && !changed.get('ctx'));
    if (!this.ctx || (!afresh && !changed.has('tile'))) return;
    const { settings, values } = this.spec ?? {};
    const text = typeof settings?.['text'] === 'string' ? settings['text'] : null;
    if (afresh) this.note.begin(text, values);
    else this.note.follow(text, values);
  }

  /** A text of its own to write, in which values can stand. */
  private get isNote(): boolean {
    return this.ctx !== null && this.spec?.widget === 'note';
  }

  private setNote(): void {
    const { note: { kept, text }, spec } = this;
    if (!spec || !kept) return;
    const { values: _, ...rest } = spec;
    // a page that knows no values shows the text as it was typed
    if (kept.value) this.setValue('text', text, true, { ...rest, values: kept.value });
    else this.setValue('text', kept.plain ?? '', true, rest);
  }

  private setShow(show: readonly ShowRule[] | null): void {
    this.dispatchEvent(new CustomEvent('set-tile', { detail: { patch: { show: show && show.length > 0 ? [...show] : null } }, bubbles: true, composed: true }));
  }

  private renderShow(tile: TileLayout): TemplateResult {
    const rules = tile.show ?? [];
    const devices = this.snapshot?.devices ?? {};
    return html`<mh-show-rules .t=${this.t} .rules=${rules} .texts=${rules.map((rule) => ruleText(rule, this.t, devices, this.names, null))}
      @set-show=${(e: CustomEvent<{ show: ShowRule[] | null }>) => { e.stopPropagation(); this.setShow(e.detail.show); }}
      @pick-rule=${(e: CustomEvent<{ index: number | null }>) => { e.stopPropagation(); this.ruleOpenings += 1; this.ruleIndex = e.detail.index; this.picking = true; }}></mh-show-rules>`;
  }

  private renderScreens(tile: TileLayout) {
    return this.now ? html`<mh-screens-part .t=${this.t} .screens=${tile.screens} now=${this.now}
      @set-screens=${(e: CustomEvent<{ screens: ScreenKind[] | null }>) => {
        e.stopPropagation();
        this.dispatchEvent(new CustomEvent('set-tile', { detail: { patch: { screens: e.detail.screens } }, bubbles: true, composed: true }));
      }}></mh-screens-part>` : nothing;
  }

  private renderPicker(tile: TileLayout) {
    const rules = tile.show ?? [];
    const index = this.ruleIndex !== null && this.ruleIndex < rules.length ? this.ruleIndex : null;
    return keyed(this.ruleOpenings, html`<mh-rule-picker .t=${this.t} .snapshot=${this.snapshot} .board=${this.board} .rule=${index === null ? null : rules[index]}
      @rule=${(e: CustomEvent<{ rule: ShowRule }>) => { e.stopPropagation(); this.setShow(withRule(rules, index, e.detail.rule)); this.picking = false; }}></mh-rule-picker>`);
  }

  private back(): void {
    if (this.note.back() || this.shadowRoot?.querySelector<MhRulePicker>('mh-rule-picker')?.back()) return;
    this.picking = false;
  }

  private emit(type: 'close' | 'remove'): void {
    this.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true }));
  }

  /** How many lines of a note are shown: by the height of its tile, else by its width, but the same few on a phone and among compact tiles. */
  private noteLines(tile: TileLayout): string {
    // filling a dashboard it goes on as far as it is
    if (this.inPanel) return '';
    const rows = effectiveRows(tile.rows);
    const which = rows === 3 ? 'extra-lines' : rows === 2 ? 'tall-lines' : effectiveCols('widget', tile.size, tile.cols) >= 2 ? 'wide-lines' : 'lines';
    return this.t(rows > 1 ? 'widgetPanel.noteLines' : 'widgetPanel.noteLinesLow', { lines: rustigExpressive.components[`widget-note-${which}`]! });
  }

  protected override renderWritten(def: SettingDef): TemplateResult | null {
    if (def.id !== 'text' || !this.isNote) return null;
    return html`${this.note.renderField({ label: def.title, paragraphs: true, direct: true, help: this.tile ? this.noteLines(this.tile) : '' }, this.texts.now)}
      ${this.note.valued ? this.note.renderSlots() : nothing}`;
  }

  private renderSize(tile: TileLayout, spec: WidgetTileSpec): TemplateResult | typeof nothing {
    if (this.inPanel) return nothing;
    const { t, span } = this;
    const singleAllowed = this.sizes.includes('single');
    const wideAllowed = this.sizes.includes('wide');
    const within = (n: number, [least, most]: readonly [number, number]): boolean => n >= least && n <= most;
    const colsOff = (n: number): boolean => (span ? !within(n, span.cols) : n === 1 ? !singleAllowed : !wideAllowed);
    const rowsOff = (n: number): boolean => span !== null && !within(n, span.rows);
    const cols = effectiveCols(tile.spec.kind, tile.size, tile.cols);
    const rows = effectiveRows(tile.rows);
    const secondSetting = SECOND_ROW[spec.widget];
    const needsTwoRows = secondSetting !== undefined && spec.widget !== 'chart' && cols >= 2 && spec.settings[secondSetting] === true && rows === 1;
    const widthTitle = t('tileSettings.width');
    const heightTitle = t('tileSettings.height');
    const width = html`<mh-choice-group label=${widthTitle} .value=${String(cols)} .options=${([1, 2, 3, 4] as const).map((n) => ({
      id: String(n), label: String(n), ...(colsOff(n) ? { disabled: true } : {}),
    }))} @change=${(e: CustomEvent<{ value: string }>) => {
      e.stopPropagation();
      this.dispatchEvent(new CustomEvent('set-tile', { detail: { patch: { cols: Number(e.detail.value) as TileCols } }, bubbles: true, composed: true }));
    }}></mh-choice-group>`;
    const height = html`<mh-choice-group label=${heightTitle} .value=${String(rows)} .options=${([1, 2, 3] as const).map((n) => ({
      id: String(n), label: t(`edit.tile.rows${n}`), ...(rowsOff(n) ? { disabled: true } : {}),
    }))} @change=${(e: CustomEvent<{ value: string }>) => {
      e.stopPropagation();
      this.dispatchEvent(new CustomEvent('set-tile', { detail: { patch: { rows: Number(e.detail.value) as TileRows } }, bubbles: true, composed: true }));
    }}></mh-choice-group>`;
    if (span) {
      return this.renderFold(SIZE, t('widget.setting.size'), { icon: 'open_in_full', heading: t('widget.setting.sizeNow', { across: across(cols, rows) }), sub: t('widget.setting.sizeWords', { cols, rows }) },
        () => html`<h4>${widthTitle}</h4>${width}<h4>${heightTitle}</h4>${height}`);
    }
    return html`<section><h3>${widthTitle}</h3>${width}</section>
    <section><h3>${heightTitle}</h3>${height}${needsTwoRows ? html`<p class="help">${t('tileSettings.rowsMinNote')}</p>` : nothing}</section>`;
  }

  private renderBody(tile: TileLayout, spec: WidgetTileSpec): TemplateResult {
    const { t } = this;
    return html`<div class="fields" ?hidden=${this.note.picking !== null}>
      ${this.settings.length === 0 ? html`<p class="help">${t('widgetPanel.noSettings')}</p>` : this.renderSettings(spec)}
      ${this.renderShow(tile)}${this.renderScreens(tile)}
      ${this.renderSize(tile, spec)}
      <section><mh-button variant="danger" @click=${() => this.emit('remove')}><mh-icon name="delete"></mh-icon>${t('widgetPanel.remove')}</mh-button></section>
    </div>${this.note.renderPicker()}`;
  }

  override render() {
    const { t } = this;
    const spec = this.spec;
    const name = spec ? widgetName(spec, t, () => this.widgetTitle || undefined) : '';
    const slot = this.note.picking !== null;
    const picking = this.picking || slot;
    const subheading = picking ? name : this.inPanel ? t('tileSettings.panelSub') : t('widgetPanel.subtitle', { section: this.sectionName });
    return html`<mh-sheet .t=${t} ?open=${this.open} .back=${picking} icon=${spec ? widgetIcon(spec) : 'widgets'}
        heading=${slot ? t('valueSlots.pick') : picking ? t(this.ruleIndex === null ? 'smart.pick.title' : 'smart.pick.changeTitle') : name}
        subheading=${subheading}
        @back=${(e: Event) => { e.stopPropagation(); this.back(); }}
        @close=${(e: Event) => { e.stopPropagation(); this.emit('close'); }}>
      ${this.open && this.tile && spec ? (this.picking ? this.renderPicker(this.tile) : this.renderBody(this.tile, spec)) : nothing}
    </mh-sheet>`;
  }
}

if (!customElements.get('mh-widget-panel')) customElements.define('mh-widget-panel', MhWidgetPanel);

declare global {
  interface HTMLElementTagNameMap { 'mh-widget-panel': MhWidgetPanel }
}
