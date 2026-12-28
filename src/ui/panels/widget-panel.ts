import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import type { ShowRule, TileCols, TileRows, TileSize, WidgetSettingValue, WidgetTileSpec } from '../../dashboard/types';
import type { HomeySnapshot } from '../../homey/types';
import { t as dutch, type Translate } from '../../i18n';
import type { BoardView } from '../../layout/board';
import { effectiveCols, effectiveRows } from '../../layout/tiles';
import type { TileLayout } from '../../layout/types';
import { ruleText } from '../../smart/describe';
import { SECOND_ROW } from '../model/phone-tiles';
import { widgetIcon, widgetName } from '../../widgets/catalog';
import { PICK_MAX, VALUES_MAX, pickableId, setAtHome, settingValue, togglePick, type SettingDef } from '../../widgets/settings';
import { WIDGET_LIMITS } from '../../widgets/widget-ref';
import { groupIds } from '../../widgets/more';
import { choiceName } from '../../widgets/app-widget-link';

/** How long typing must pause before a search list is asked. */
const SEARCH_PAUSE_MS = 300;
import type { BoardChoice } from '../app/context';
import { sharedStyles } from '../parts/shared-styles';
import { panelStyles } from './panel-styles';
import { withRule, type MhRulePicker } from './smart-parts';
import './smart-parts';
import '../parts/button';
import '../parts/choice-group';
import '../parts/icon';
import '../parts/radio-list';
import '../parts/sheet';
import '../parts/switch';
import '../parts/text-field';

/** A choice of a device, a value of one, or a flow, for the settings of an own widget. */
export interface PickOption { id: string; title: string; disabled?: boolean }

/** Where the window finds what can be chosen. */
export interface WidgetPicks {
  boards: BoardChoice[];
  devices: PickOption[];
  /** The devices that can be switched on and off: for a group. */
  switchable: PickOption[];
  capabilities(deviceId: string): PickOption[];
  flows: PickOption[];
  /** The values with history, as `deviceId/capabilityId`: for a chart. */
  /** The values with history; while they are not read, or cannot be, what to say instead. */
  history?: PickOption[] | string;
  /** The choices of a setting with a search list of the widget's app, for what was typed. */
  search?(settingId: string, query: string): Promise<{ name: string; description?: string; value: string }[]>;
}

const NONE = '';

/**
 * "Widget instellen": the widget's own settings, as it describes them, when it is shown, its size, and removing it.
 * Every change is reported at once as `set-tile` { patch, typing }, like the window of a tile; a condition is chosen in
 * a second stand of the panel.
 */
export class MhWidgetPanel extends LitElement {
  static override properties = {
    open: { type: Boolean },
    tile: { attribute: false },
    settings: { attribute: false },
    picks: { attribute: false },
    sizes: { attribute: false },
    sectionName: { type: String },
    inPanel: { type: Boolean },
    away: { type: Boolean },
    widgetTitle: { type: String },
    snapshot: { attribute: false },
    board: { attribute: false },
    names: { attribute: false },
    t: { attribute: false },
    found: { state: true },
    picking: { state: true },
    ruleIndex: { state: true },
  };

  /** What a search list gave for what was typed, per setting. */
  declare found: Record<string, { name: string; description?: string; value: string }[]>;
  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  declare open: boolean;
  declare tile: TileLayout | null;
  /** What the widget lets the owner set. */
  declare settings: SettingDef[];
  declare picks: WidgetPicks;
  declare sizes: readonly TileSize[];
  declare sectionName: string;
  /** True when the widget fills a Panel dashboard: width and height controls do not apply. */
  declare inPanel: boolean;
  /** A page paired from outside: some settings are only changed at home (`setAtHome`). */
  declare away: boolean;
  /** The name of an own widget; empty for one of the app. */
  declare widgetTitle: string;
  /** All devices, for a condition. */
  declare snapshot: HomeySnapshot | null;
  /** The open dashboard, so the list of devices can say what is on it. */
  declare board: BoardView | null;
  /** The names kept of devices and values, for a condition on one that is gone. */
  declare names: Readonly<Record<string, string>>;
  declare t: Translate;
  /** The picker of a condition instead of the settings. */
  declare picking: boolean;
  /** The condition being changed; null for a new one. */
  declare ruleIndex: number | null;
  /** How often a condition was opened: each time the picker starts afresh. */
  private ruleOpenings = 0;

  constructor() {
    super();
    this.open = false;
    this.tile = null;
    this.settings = [];
    this.picks = { boards: [], devices: [], switchable: [], capabilities: () => [], flows: [] };
    this.sizes = ['single', 'wide'];
    this.sectionName = '';
    this.inPanel = false;
    this.away = false;
    this.widgetTitle = '';
    this.snapshot = null;
    this.board = null;
    this.names = {};
    this.t = dutch;
    this.found = {};
    this.picking = false;
    this.ruleIndex = null;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('open') || (changed.has('tile') && changed.get('tile')?.id !== this.tile?.id)) this.picking = false;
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

  private renderPicker(tile: TileLayout) {
    const rules = tile.show ?? [];
    const index = this.ruleIndex !== null && this.ruleIndex < rules.length ? this.ruleIndex : null;
    return keyed(this.ruleOpenings, html`<mh-rule-picker .t=${this.t} .snapshot=${this.snapshot} .board=${this.board} .rule=${index === null ? null : rules[index]}
      @rule=${(e: CustomEvent<{ rule: ShowRule }>) => { e.stopPropagation(); this.setShow(withRule(rules, index, e.detail.rule)); this.picking = false; }}></mh-rule-picker>`);
  }

  private back(): void {
    if (this.shadowRoot?.querySelector<MhRulePicker>('mh-rule-picker')?.back()) return;
    this.picking = false;
  }

  static override styles = [sharedStyles, panelStyles, css`
    .fields { display: grid; gap: var(--space-16); }
    .checks { display: grid; }
    .check {
      all: unset; box-sizing: border-box; cursor: pointer; display: flex; align-items: center; gap: var(--space-12); min-height: var(--target-min);
      font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); border-radius: var(--shape-sm); --icon-size: var(--icon-l);
    }
    .check:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
    .check mh-icon { color: var(--c-outline); }
    .check[aria-checked="true"] mh-icon { color: var(--c-primary); }
    .check[aria-disabled="true"] { cursor: default; opacity: var(--state-disabled-content); }
    .date { box-sizing: border-box; width: 100%; min-height: var(--field-height); padding: 0 var(--space-16); border: 0; border-radius: var(--field-radius);
      background: var(--field-bg); color: var(--field-fg); font: inherit; font-size: var(--type-body-l-size); }
    .date:focus-visible { outline: var(--field-outline-width) solid var(--field-focus); outline-offset: 0; }
    .help { margin: 0 0 0 var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
  `];

  private get spec(): WidgetTileSpec | null {
    return this.tile?.spec.kind === 'widget' ? this.tile.spec : null;
  }

  private emit(type: 'close' | 'remove'): void {
    this.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true }));
  }

  private setValue(id: string, value: WidgetSettingValue, typing = false): void {
    const spec = this.spec;
    if (!spec) return;
    const settings = { ...spec.settings, [id]: value };
    const def = this.settings.find((one) => one.id === id);
    // a choice made again, also of what was chosen by default, starts nothing over
    const resets = !def || settingValue(spec, def) === value ? [] : def.resets ?? [];
    for (const other of resets) delete settings[other];
    const patch = { spec: { ...spec, settings } };
    this.dispatchEvent(new CustomEvent('set-tile', { detail: typing ? { patch, typing } : { patch }, bubbles: true, composed: true }));
  }

  private renderChoice(def: SettingDef, options: PickOption[], value: WidgetSettingValue): TemplateResult {
    const { t } = this;
    if (options.length === 0) return html`<section><h3>${def.title}</h3><p class="help">${t('widget.setting.none')}</p></section>`;
    return html`<section><h3>${def.title}</h3><div class="row stack"><mh-radio-list label=${def.title} .value=${typeof value === 'string' ? value : NONE}
      .options=${options.map((option) => ({ id: option.id, label: option.title, ...(option.disabled ? { disabled: true } : {}) }))}
      @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.setValue(def.id, e.detail.value); }}></mh-radio-list></div>
      ${def.help ? html`<p class="help">${def.help}</p>` : nothing}</section>`;
  }

  /** A search list of the widget's app: what is chosen now, a field to search, and what it found. */
  private renderSearch(def: SettingDef, value: WidgetSettingValue): TemplateResult {
    const { t } = this;
    const chosen = choiceName(value);
    const results = this.found[def.id] ?? [];
    const search = (query: string): void => {
      if (this.searchTimer !== null) clearTimeout(this.searchTimer);
      // asked when typing pauses, not at every letter
      this.searchTimer = setTimeout(() => {
        void this.picks.search?.(def.id, query).then((list) => { this.found = { ...this.found, [def.id]: list }; });
      }, SEARCH_PAUSE_MS);
    };
    return html`<section><h3>${def.title}</h3>
      <p class="help">${chosen ? t('widget.setting.chosen', { name: chosen }) : t('widget.setting.none')}</p>
      <mh-text-field label=${t('widget.setting.search', { name: def.title })} icon="search" type="search"
        @input=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); search(e.detail.value); }}></mh-text-field>
      ${results.length === 0 ? nothing : html`<div class="checks" role="list">${results.map((item) => html`<button class="check" data-choice role="listitem"
        @click=${() => { this.setValue(def.id, item.value); this.found = { ...this.found, [def.id]: [] }; }}>
        <mh-icon name=${choiceName(value) === item.name ? 'radio_button_checked' : 'radio_button_unchecked'}></mh-icon>
        <span>${item.name}${item.description ? html`<small class="help"> · ${item.description}</small>` : nothing}</span></button>`)}</div>`}
    </section>`;
  }

  /** More devices at once: a list with ticks, kept as ids with commas between. */
  private renderChecks(def: SettingDef, value: WidgetSettingValue, options: PickOption[]): TemplateResult {
    const chosen = groupIds(value);
    if (options.length === 0) return html`<section><h3>${def.title}</h3><p class="help">${this.t('widget.setting.none')}</p></section>`;
    const toggle = (id: string): void => this.setValue(def.id, (chosen.includes(id) ? chosen.filter((c) => c !== id) : [...chosen, id]).join(','));
    return html`<section><h3>${def.title}</h3><div class="row stack"><div class="checks" role="group" aria-label=${def.title}>${options.map((option) => {
      const on = chosen.includes(option.id);
      return html`<button class="check" role="checkbox" aria-checked=${on ? 'true' : 'false'} @click=${() => toggle(option.id)}>
        <mh-icon name=${on ? 'check_box' : 'check_box_outline_blank'} ?filled=${on}></mh-icon><span>${option.title}</span></button>`;
    })}</div></div></section>`;
  }

  /**
   * Ticks in what the page gives, at most `most`, kept as ids with commas between in the order of ticking. A chosen one that
   * is gone shows as "(weg)", so it can be unticked; an id that cannot be kept whole is not offered.
   */
  private renderPick(def: SettingDef, value: WidgetSettingValue, options: readonly PickOption[], most: number): TemplateResult {
    const { t } = this;
    if (def.waiting !== undefined) return html`<section><h3>${def.title}</h3><p class="help">${def.waiting}</p></section>`;
    const chosen = groupIds(value);
    const offered = options.filter((option) => pickableId(option.id));
    const gone = chosen.filter((id) => !offered.some((option) => option.id === id));
    if (offered.length === 0 && gone.length === 0) return html`<section><h3>${def.title}</h3><p class="help">${def.none ?? t('widget.setting.none')}</p></section>`;
    const full = chosen.length >= most;
    // below the most, the ids together may still leave no room for one more
    const roomless = !full && offered.some((option) => !chosen.includes(option.id) && togglePick(value, option.id, most) === null);
    const row = (id: string, title: string): TemplateResult => {
      const on = chosen.includes(id);
      const shut = !on && (full || togglePick(value, id, most) === null);
      return html`<button class="check" role="checkbox" aria-checked=${on ? 'true' : 'false'} aria-disabled=${shut ? 'true' : nothing}
        @click=${() => { const next = togglePick(value, id, most); if (next !== null) this.setValue(def.id, next); }}>
        <mh-icon name=${on ? 'check_box' : 'check_box_outline_blank'} ?filled=${on}></mh-icon><span>${title}</span></button>`;
    };
    return html`<section><h3>${def.title}</h3><p class="help">${t('widget.setting.most', { count: most })}${roomless ? html`. ${t('widget.setting.noRoom')}` : nothing}</p>
      ${def.help ? html`<p class="help">${def.help}</p>` : nothing}
      <div class="row stack"><div class="checks" role="group" aria-label=${def.title}>
        ${offered.map((option) => row(option.id, option.title))}${gone.map((id) => row(id, t('widget.setting.gone')))}
      </div></div></section>`;
  }

  private renderSetting(spec: WidgetTileSpec, def: SettingDef): TemplateResult {
    if (this.away && setAtHome(spec, def.id)) return html`<section><h3>${def.title}</h3><p class="help at-home">${this.t('widget.setting.atHome')}</p></section>`;
    const value = settingValue(spec, def);
    switch (def.type) {
      case 'checkbox': return html`<div class="row"><span class="label">${def.title}</span><mh-switch label=${def.title} ?checked=${value === true}
        @change=${(e: CustomEvent<{ checked: boolean }>) => { e.stopPropagation(); this.setValue(def.id, e.detail.checked); }}></mh-switch></div>
        ${def.help ? html`<p class="help">${def.help}</p>` : nothing}`;
      case 'text': case 'textarea': return html`<mh-text-field label=${def.title} .value=${typeof value === 'string' ? value : ''} ?multiline=${def.type === 'textarea'}
        maxlength=${WIDGET_LIMITS.text} @input=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.setValue(def.id, e.detail.value, true); }}></mh-text-field>`;
      case 'number': return html`<mh-text-field label=${def.title} .value=${typeof value === 'number' ? String(value) : ''}
        @input=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); const n = Number(e.detail.value.replace(',', '.')); if (e.detail.value.trim() !== '' && Number.isFinite(n)) this.setValue(def.id, n, true); }}></mh-text-field>`;
      case 'dropdown': return this.renderChoice(def, def.values ?? [], value);
      case 'board': return this.renderChoice(def, this.picks.boards.map((b) => ({ id: b.id, title: b.name })), value);
      case 'device': return this.renderChoice(def, this.picks.devices, value);
      case 'flow': return this.renderChoice(def, this.picks.flows, value);
      case 'capability': {
        const device = def.device ? spec.settings[def.device] : null;
        return this.renderChoice(def, typeof device === 'string' ? this.picks.capabilities(device) : [], value);
      }
      case 'devices': return this.renderChecks(def, value, this.picks.switchable);
      case 'anyDevices': return this.renderChecks(def, value, this.picks.devices);
      case 'autocomplete': return this.renderSearch(def, value);
      case 'pick': return this.renderPick(def, value, def.values ?? [], PICK_MAX);
      case 'values': {
        const history = this.picks.history ?? [];
        return typeof history === 'string' ? this.renderPick({ ...def, waiting: history }, value, [], VALUES_MAX) : this.renderPick(def, value, history, VALUES_MAX);
      }
      case 'date': return html`<section><h3>${def.title}</h3><input class="date" type="date" aria-label=${def.title} .value=${typeof value === 'string' ? value : ''}
        @change=${(e: Event) => { e.stopPropagation(); this.setValue(def.id, (e.target as HTMLInputElement).value || null); }}></section>`;
    }
  }

  private renderSize(tile: TileLayout, spec: WidgetTileSpec): TemplateResult | typeof nothing {
    if (this.inPanel) return nothing;
    const { t } = this;
    const singleAllowed = this.sizes.includes('single');
    const wideAllowed = this.sizes.includes('wide');
    const cols = effectiveCols(tile.spec.kind, tile.size, tile.cols);
    const rows = effectiveRows(tile.rows);
    const secondSetting = SECOND_ROW[spec.widget];
    const needsTwoRows = secondSetting !== undefined && spec.widget !== 'chart' && cols >= 2 && spec.settings[secondSetting] === true && rows === 1;
    const widthTitle = t('tileSettings.width');
    const heightTitle = t('tileSettings.height');
    return html`<section><h3>${widthTitle}</h3><mh-choice-group label=${widthTitle} .value=${String(cols)} .options=${([1, 2, 3, 4] as const).map((n) => ({
      id: String(n), label: String(n), ...((n === 1 ? !singleAllowed : !wideAllowed) ? { disabled: true } : {}),
    }))} @change=${(e: CustomEvent<{ value: string }>) => {
      e.stopPropagation();
      this.dispatchEvent(new CustomEvent('set-tile', { detail: { patch: { cols: Number(e.detail.value) as TileCols } }, bubbles: true, composed: true }));
    }}></mh-choice-group></section>
    <section><h3>${heightTitle}</h3><mh-choice-group label=${heightTitle} .value=${String(rows)} .options=${[
      { id: '1', label: t('edit.tile.rows1') },
      { id: '2', label: t('edit.tile.rows2') },
      { id: '3', label: t('edit.tile.rows3') },
    ]} @change=${(e: CustomEvent<{ value: string }>) => {
      e.stopPropagation();
      this.dispatchEvent(new CustomEvent('set-tile', { detail: { patch: { rows: Number(e.detail.value) as TileRows } }, bubbles: true, composed: true }));
    }}></mh-choice-group>${needsTwoRows ? html`<p class="help">${t('tileSettings.rowsMinNote')}</p>` : nothing}</section>`;
  }

  private renderBody(tile: TileLayout, spec: WidgetTileSpec): TemplateResult {
    const { t } = this;
    return html`<div class="fields">
      ${this.settings.length === 0 ? html`<p class="help">${t('widgetPanel.noSettings')}</p>` : this.settings.map((def) => this.renderSetting(spec, def))}
      ${this.renderShow(tile)}
      ${this.renderSize(tile, spec)}
      <section><mh-button variant="danger" @click=${() => this.emit('remove')}><mh-icon name="delete"></mh-icon>${t('widgetPanel.remove')}</mh-button></section>
    </div>`;
  }

  override render() {
    const { t } = this;
    const spec = this.spec;
    const name = spec ? widgetName(spec, t, () => this.widgetTitle || undefined) : '';
    const picking = this.picking;
    const subheading = picking ? name : this.inPanel ? t('tileSettings.panelSub') : t('widgetPanel.subtitle', { section: this.sectionName });
    return html`<mh-sheet .t=${t} ?open=${this.open} .back=${picking} icon=${spec ? widgetIcon(spec) : 'widgets'}
        heading=${picking ? t(this.ruleIndex === null ? 'smart.pick.title' : 'smart.pick.changeTitle') : name}
        subheading=${subheading}
        @back=${(e: Event) => { e.stopPropagation(); this.back(); }}
        @close=${(e: Event) => { e.stopPropagation(); this.emit('close'); }}>
      ${this.open && this.tile && spec ? (picking ? this.renderPicker(this.tile) : this.renderBody(this.tile, spec)) : nothing}
    </mh-sheet>`;
  }
}

if (!customElements.get('mh-widget-panel')) customElements.define('mh-widget-panel', MhWidgetPanel);

declare global {
  interface HTMLElementTagNameMap { 'mh-widget-panel': MhWidgetPanel }
}
