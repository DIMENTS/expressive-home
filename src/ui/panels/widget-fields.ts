import { LitElement, css, html, nothing, type CSSResultGroup, type PropertyDeclarations, type PropertyValues, type TemplateResult } from 'lit';
import type { WidgetSettingValue, WidgetTileSpec } from '../../dashboard/types';
import { assetName, createFileLookup, type FoundFile } from '../../files/resolve';
import type { FileKind } from '../../files/types';
import { t as dutch, type Translate } from '../../i18n';
import type { HubLayout, TileLayout } from '../../layout/types';
import { widgetIcon } from '../../widgets/catalog';
import { PICK_MAX, VALUES_MAX, pickableId, setAtHome, settingValue, togglePick, type SettingDef } from '../../widgets/settings';
import { newStoreId, placedStores, STORE_ID, type StoreClient, type StoreInfo } from '../../widgets/stores';
import { ownWidgetId, WIDGET_LIMITS } from '../../widgets/widget-ref';
import { DEVICES_MAX } from '../../widgets/chosen';
import { isPicked, pickedValue, pickedWord } from '../../widgets/picked';
import { WIDGET_KINDS, type WidgetKind } from '../../widgets/widget-file';
import { groupIds } from '../../widgets/more';
import { choiceName } from '../../widgets/app-widget-link';
import type { BoardChoice, UiContext } from '../app/context';
import type { IconName } from '../icons/icons';
import { boardTitle } from '../model/board-names';
import { sectionIcon } from '../model/layout';
import { apart, sectionName, storeTiles } from '../model/store-places';
import { HOUSE_KINDS, tooLargeAway } from '../model/widget-files';
import { chosenHere, devicesPerRoom, kindValue, readKind, readRoom, roomValue, type House, type RoomPick } from '../model/widget-picks';
import type { ChoiceOption } from '../parts/choice-group';
import type { MhFoldRow } from '../parts/fold-row';
import type { MhRadioList } from '../parts/radio-list';
import { sharedStyles } from '../parts/shared-styles';
import { panelStyles } from './panel-styles';
import { pickFile } from './pick-file';
import { dayOf, storeName, timeOf } from './stores-section';
import '../parts/button';
import '../parts/choice-group';
import '../parts/fold-row';
import '../parts/icon';
import '../parts/note';
import '../parts/photo';
import '../parts/radio-list';
import '../parts/switch';
import '../parts/text-field';

/** How long typing must pause before a search list is asked. */
const SEARCH_PAUSE_MS = 300;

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
  /** The rooms of the house in its order, and what is in them: for the settings that only an own widget has. */
  rooms?: RoomPick[];
  house?: House;
  /** What widgets keep, for one that can choose where: read while its window is open. Absent: nothing can be kept. */
  stores?: Pick<StoreClient, 'infos' | 'manage' | 'offered'>;
  /** The dashboards as they are here now: the hub can be a moment behind, and knows nothing yet of a store that nobody wrote in. */
  layout?: HubLayout;
}

const NONE = '';
/** Something new to keep things in: no store has such an id. */
const FRESH = '#new';
/** From how many devices on there is a field to find one. */
const FIND_FROM = 13;

/** What stands for a file that has no picture of itself, or not yet. */
const FILE_ICONS: Readonly<Record<FileKind, IconName>> = { photo: 'image', font: 'text_fields', icon: 'interests' };

/** What this window keeps for a setting while it is open. The id comes from a file, and may be a name that every object has. */
const keptFor = <T>(kept: Readonly<Record<string, T>>, { id }: SettingDef): T | undefined => (Object.hasOwn(kept, id) ? kept[id] : undefined);

/** The choice on which a tap or a key came down, when it can be made; null beside them. */
const choiceOf = (event: Event): string | null =>
  event.composedPath().find((part): part is HTMLElement => part instanceof HTMLElement && part.getAttribute('role') === 'radio' && part.getAttribute('aria-disabled') !== 'true')?.dataset['id'] ?? null;

/**
 * The settings of a widget as it describes them, for the window of a tile and for the trial of a widget that is made. Every
 * change is reported at once as `set-tile` { patch, typing }. The name of a list is reported as `set-store-title` { store,
 * title, typing }, and a store that comes for a tile that is not here by then as `set-store` { tileId, store }.
 */
export class WidgetFields extends LitElement {
  static override properties: PropertyDeclarations = {
    open: { type: Boolean },
    tile: { attribute: false },
    settings: { attribute: false },
    picks: { attribute: false },
    away: { type: Boolean },
    widgetTitle: { type: String },
    ctx: { attribute: false },
    t: { attribute: false },
    found: { state: true },
    unfolded: { state: true },
    half: { state: true },
    finds: { state: true },
    infos: { state: true },
    awayAsked: { state: true },
    trouble: { state: true },
  };

  /** What a search list gave for what was typed, per setting. */
  declare found: Record<string, { name: string; description?: string; value: string }[]>;
  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  declare open: boolean;
  declare tile: TileLayout | null;
  /** What the widget lets the owner set. */
  declare settings: SettingDef[];
  declare picks: WidgetPicks;
  /** A page paired from outside: some settings are only changed at home (`setAtHome`). */
  declare away: boolean;
  /** The name of an own widget; empty for one of the app. */
  declare widgetTitle: string;
  /** The house as it is now, for a text with values in it; null keeps a plain field. */
  declare ctx: UiContext | null;
  declare t: Translate;
  /** The rows that are folded open, by the id of their setting. */
  declare unfolded: ReadonlySet<string>;
  /** A kind that was chosen where the file leaves it open, before it was said where: kept with the tile once it is whole. */
  declare half: Readonly<Record<string, WidgetKind>>;
  /** What is looked for among the devices, per setting. */
  declare finds: Readonly<Record<string, string>>;
  /** What the widgets keep; null while that is not read. */
  declare infos: readonly StoreInfo[] | null;
  /** What was chosen for away from home; `lists`: how many may come once it was done, as the first can be one that was asked before it. */
  declare awayAsked: { id: string; on: boolean; lists: number | null } | null;
  /** Why the last change of what the widget keeps was not made, and of which setting. */
  declare trouble: { id: string; text: string } | null;
  private followed: WidgetPicks['stores'] | null = null;
  private stopInfos: (() => void) | null = null;
  /** The new store of this tile, with its name, while another one is chosen: nobody wrote in it yet. */
  private fresh: { store: string; title: WidgetSettingValue } | null = null;
  /** The closed store that is being opened for a tile, by the tile: the last choice counts, also once the window is closed or of another one. */
  private readonly opening = new Map<string, string>();
  /** Changes for away from home go to the hub one after the other. */
  private awayTail: Promise<void> = Promise.resolve();

  constructor() {
    super();
    this.open = false;
    this.tile = null;
    this.settings = [];
    this.picks = { boards: [], devices: [], switchable: [], capabilities: () => [], flows: [] };
    this.away = false;
    this.widgetTitle = '';
    this.ctx = null;
    this.t = dutch;
    this.found = {};
    this.unfolded = new Set();
    this.half = {};
    this.finds = {};
    this.infos = null;
    this.awayAsked = null;
    this.trouble = null;
  }

  /** Whether they are of another tile now, or opened again. */
  protected isOther(changed: PropertyValues<this>): boolean {
    return changed.has('open') || (changed.has('tile') && changed.get('tile')?.id !== this.tile?.id);
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (this.isOther(changed)) {
      this.unfolded = new Set();
      this.half = {};
      this.finds = {};
      this.fresh = null;
      this.awayAsked = null;
      this.trouble = null;
    }
    this.followStores();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stopInfos?.();
    this.followed = this.stopInfos = null;
  }

  /** Reads what the widgets keep while the window of one that can choose is open, and goes on hearing about it. */
  private followStores(): void {
    const stores = this.open && this.settings.some(({ type }) => type === 'store') ? this.picks.stores ?? null : null;
    if (stores === this.followed) return;
    this.stopInfos?.();
    this.followed = stores;
    this.infos = stores?.infos.get() ?? null;
    this.stopInfos = stores?.infos.listen(() => {
      this.infos = stores.infos.get();
      const asked = this.awayAsked;
      if (!asked || asked.lists === null) return;
      asked.lists -= 1;
      if (asked.lists === 0 || this.infos?.find(({ id }) => id === asked.id)?.away === asked.on) this.awayAsked = null;
    }) ?? null;
    stores?.infos.refresh();
  }

  static override styles: CSSResultGroup = [sharedStyles, panelStyles, css`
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
    h4 { margin: var(--space-12) 0 0; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); font-weight: var(--weight-strong); color: var(--c-on-surface-variant); }
    h4:first-child { margin-top: 0; }
    .folded { display: grid; gap: var(--space-8); --field-bg: var(--sheet-bg); }
    .folded .none { margin: 0; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    mh-fold-row + .row, mh-fold-row + .help, .row + .help.cut { margin-top: var(--space-8); }
    .file {
      all: unset; box-sizing: border-box; width: 100%; cursor: pointer; display: flex; align-items: center; gap: var(--space-16); min-height: max(var(--target-min), var(--sheet-row-height));
      padding: var(--space-6) var(--space-16); border-radius: var(--sheet-row-radius); background: var(--sheet-row-bg); --icon-size: var(--icon-l);
    }
    .file:hover { background: color-mix(in srgb, currentColor var(--state-hover), var(--sheet-row-bg)); }
    .file:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: calc(-1 * var(--focus-width)); }
    .file > mh-icon { flex: none; color: var(--c-on-surface-variant); }
    .file .text { flex: 1; min-width: 0; font-size: var(--type-body-l-size); line-height: var(--type-body-l-line); overflow-wrap: anywhere; }
    .file small { display: block; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    .thumb { position: relative; flex: none; display: grid; place-items: center; width: var(--sheet-icon-box); height: var(--sheet-icon-box); border-radius: var(--shape-md); overflow: hidden;
      background: var(--c-surface-container-highest); color: var(--c-on-surface-variant); }
    .file + .help { margin-top: var(--space-8); }
    .help { margin: 0 0 0 var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
  `];

  protected get spec(): WidgetTileSpec | null {
    return this.tile?.spec.kind === 'widget' ? this.tile.spec : null;
  }

  /**
   * A tile keeps so many settings and no more. What only another version of the widget asked for goes first, the oldest of it
   * before the rest and what the widget keeps its things in last; as long as there is room it stays, for when that version is back.
   */
  private makeRoom(settings: Record<string, WidgetSettingValue>): void {
    const others = Object.keys(settings).filter((id) => !this.settings.some((def) => def.id === id)).sort((a, b) => Number(a === 'store') - Number(b === 'store'));
    for (const id of others.slice(0, Math.max(0, Object.keys(settings).length - WIDGET_LIMITS.settings))) delete settings[id];
  }

  protected setValue(id: string, value: WidgetSettingValue, typing = false, spec = this.spec): void {
    // what is typed is a text, however it begins
    if (!spec || (typing && isPicked(value))) return;
    const settings = { ...spec.settings, [id]: value };
    const def = this.settings.find((one) => one.id === id);
    // a choice made again, also of what was chosen by default, starts nothing over
    const resets = !def || settingValue(spec, def) === value ? [] : def.resets ?? [];
    for (const other of resets) delete settings[other];
    if (ownWidgetId(spec.widget) !== null) this.makeRoom(settings);
    const patch = { spec: { ...spec, settings } };
    this.dispatchEvent(new CustomEvent('set-tile', { detail: typing ? { patch, typing } : { patch }, bubbles: true, composed: true }));
  }

  private renderNone(def: SettingDef): TemplateResult {
    return html`<section><h3>${def.title}</h3><p class="help">${this.t('widget.setting.none')}</p></section>`;
  }

  private renderChoice(def: SettingDef, options: PickOption[], value: WidgetSettingValue): TemplateResult {
    if (options.length === 0) return this.renderNone(def);
    return html`<section><h3>${def.title}</h3><div class="row stack"><mh-radio-list label=${def.title} .value=${typeof value === 'string' ? value : NONE}
      .options=${options.map((option) => ({ id: option.id, label: option.title, ...(option.disabled ? { disabled: true } : {}) }))}
      @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.setValue(def.id, e.detail.value); }}></mh-radio-list></div>
      ${def.help ? html`<p class="help">${def.help}</p>` : nothing}</section>`;
  }

  /** A search list of the widget's app: what is chosen now, a field to search, and what it found. */
  private renderSearch(def: SettingDef, value: WidgetSettingValue): TemplateResult {
    const { t } = this;
    const chosen = choiceName(value);
    const results = keptFor(this.found, def) ?? [];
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
    if (options.length === 0) return this.renderNone(def);
    const toggle = (id: string): void => this.setValue(def.id, (chosen.includes(id) ? chosen.filter((c) => c !== id) : [...chosen, id]).join(','));
    return html`<section><h3>${def.title}</h3><div class="row stack"><div class="checks" role="group" aria-label=${def.title}>${options.map((option) => {
      const on = chosen.includes(option.id);
      return html`<button class="check" role="checkbox" aria-checked=${on ? 'true' : 'false'} @click=${() => toggle(option.id)}>
        <mh-icon name=${on ? 'check_box' : 'check_box_outline_blank'} ?filled=${on}></mh-icon><span>${option.title}</span></button>`;
    })}</div></div></section>`;
  }

  /** One choice in a list with ticks; one that there is no room for any more is off. */
  private renderTick(def: SettingDef, value: WidgetSettingValue, most: number, id: string, title: string): TemplateResult {
    const on = groupIds(value).includes(id);
    const next = togglePick(value, id, most);
    return html`<button class="check" role="checkbox" aria-checked=${on ? 'true' : 'false'} aria-disabled=${next === null ? 'true' : nothing}
      @click=${() => { if (next !== null) this.setValue(def.id, next); }}>
      <mh-icon name=${on ? 'check_box' : 'check_box_outline_blank'} ?filled=${on}></mh-icon><span>${title}</span></button>`;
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
    const row = (id: string, title: string): TemplateResult => this.renderTick(def, value, most, id, title);
    return html`<section><h3>${def.title}</h3><p class="help">${t('widget.setting.most', { count: most })}${roomless ? html`. ${t('widget.setting.noRoom')}` : nothing}</p>
      ${def.help ? html`<p class="help">${def.help}</p>` : nothing}
      <div class="row stack"><div class="checks" role="group" aria-label=${def.title}>
        ${offered.map((option) => row(option.id, option.title))}${gone.map((id) => row(id, t('widget.setting.gone')))}
      </div></div></section>`;
  }

  /** A setting as one row with what is chosen, and folded open what can be chosen; `after` stands under it either way. */
  protected renderFold(id: string, title: string, { icon, heading, sub }: { icon: IconName; heading: string; sub: string }, inside: () => unknown, after: unknown = nothing): TemplateResult {
    const open = this.unfolded.has(id);
    return html`<section><h3>${title}</h3><mh-fold-row data-fold=${id} label=${title} icon=${icon} heading=${heading} sub=${sub} ?open=${open}
      @toggle=${(e: CustomEvent<{ open: boolean }>) => { e.stopPropagation(); this.unfolded = new Set([...this.unfolded].filter((one) => one !== id).concat(e.detail.open ? [id] : [])); }}
      >${open ? html`<div class="folded">${inside()}</div>` : nothing}</mh-fold-row>${after}</section>`;
  }

  /** Folds a row in which something was chosen, with the focus on it: what had the focus goes away. */
  private fold(id: string): void {
    this.unfolded = new Set([...this.unfolded].filter((one) => one !== id));
    void this.updateComplete.then(() => { this.shadowRoot?.querySelector<MhFoldRow>(`[data-fold="${id}"]`)?.focus(); });
  }

  /**
   * The choices in a row. With the arrows one goes past them, each chosen on the way; a tap, Enter or space ends it, and folds
   * the row unless there is more to choose in it. What is only chosen by that (`choose` says false) is pointed at until then,
   * with the mark where it was; `ended` hears on which one it was.
   */
  private renderFoldList(def: SettingDef, label: string, value: string, options: ChoiceOption[], choose: (value: string) => unknown, more = false, ended = (_id: string): void => {}): TemplateResult {
    const end = (event: Event): void => {
      const id = choiceOf(event);
      if (more || id === null) return;
      this.fold(def.id);
      ended(id);
    };
    return html`<mh-radio-list label=${label} .value=${value} .options=${options}
      @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); if (choose(e.detail.value) === false) (e.currentTarget as MhRadioList).value = value; }}
      @click=${end} @keydown=${(e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') end(e); }}></mh-radio-list>`;
  }

  /** A room of the house, by itself or with the rooms inside it. */
  private renderRoom(spec: WidgetTileSpec, def: SettingDef, value: WidgetSettingValue): TemplateResult {
    const { t, picks: { rooms = [], house } } = this;
    const chosen = readRoom(value);
    if (!house || (rooms.length === 0 && !chosen)) return this.renderNone(def);
    const room = rooms.find(({ id }) => id === chosen?.id);
    const n = room ? chosenHere(def, spec, house, t).count : 0;
    const sub = !room ? '' : n === 0 ? t('widget.setting.roomEmpty') : n === 1 ? t('widget.setting.roomNowOne') : t('widget.setting.roomNow', { n });
    const label = ({ title: name, devices }: RoomPick): string => (devices === 0 ? name : devices === 1 ? t('widget.setting.roomOfOne', { name }) : t('widget.setting.roomOf', { name, n: devices }));
    // the rooms inside it come along unless that is switched off: whoever chooses a floor means what is on it
    const choose = (id: string): void => this.setValue(def.id, roomValue(id, rooms.some((one) => one.id === id && one.inside)));
    const inner = t('widget.setting.inside');
    return this.renderFold(def.id, def.title, { icon: room?.icon ?? 'meeting_room', heading: room ? room.title : t(chosen ? 'widget.setting.gone' : 'widget.setting.none'), sub },
      () => this.renderFoldList(def, def.title, room?.id ?? NONE, rooms.map((one) => ({ id: one.id, label: label(one) })), choose),
      html`${room?.inside ? html`<div class="row"><span class="label">${inner}</span><mh-switch label=${inner} ?checked=${chosen!.inside}
          @change=${(e: CustomEvent<{ checked: boolean }>) => { e.stopPropagation(); this.setValue(def.id, roomValue(room.id, e.detail.checked)); }}></mh-switch></div>` : nothing}
        ${n > DEVICES_MAX ? html`<p class="help cut">${t('widget.setting.roomCut', { n, most: DEVICES_MAX })}</p>` : nothing}`);
  }

  /** A kind of devices, in the room of another setting or in the whole house. */
  private renderKind(spec: WidgetTileSpec, def: SettingDef, value: WidgetSettingValue): TemplateResult {
    const { t, picks: { rooms = [], house } } = this;
    if (!house) return this.renderNone(def);
    const kept = readKind(value);
    const chosen = kept && (def.kind === undefined || def.kind === kept.kind) ? kept : null;
    const kind = def.kind ?? chosen?.kind ?? keptFor(this.half, def);
    const roomId = def.zone === undefined ? undefined : readRoom(spec.settings[def.zone])?.id;
    const inRoom = rooms.some(({ id }) => id === roomId);
    const words = (one: WidgetKind): string => t(`ownWidgets.kind.${one}`);
    const placed = (one: WidgetKind, here: boolean): string => t(here ? 'widget.setting.kindHere' : 'widget.setting.kindHouse', { kind: words(one) });
    const now = (): string => {
      if (!chosen) return '';
      if (chosen.here && !inRoom) return t('widget.setting.kindRoomFirst');
      const { count: n, names } = chosenHere(def, spec, house, t);
      const more = n - names.length;
      return n === 0 ? t('widget.setting.nowNone') : t(more > 0 ? 'widget.setting.nowMore' : 'widget.setting.now', { n, names: names.join(', '), more });
    };
    const chooseKind = (one: string): void => {
      const next = one as WidgetKind;
      if (def.zone === undefined || chosen) this.setValue(def.id, kindValue(next, chosen?.here ?? false));
      else this.half = { ...this.half, [def.id]: next };
    };
    const kinds = () => html`<h4>${t('widget.setting.whichKind')}</h4>${this.renderFoldList(def, t('widget.setting.whichKind'), kind ?? NONE,
      WIDGET_KINDS.map((one) => ({ id: one, label: words(one).charAt(0).toLocaleUpperCase(t.locale) + words(one).slice(1) })), chooseKind, def.zone !== undefined)}`;
    const where = (one: WidgetKind) => this.renderFoldList(def, def.title, chosen ? kindValue(chosen.kind, chosen.here) : NONE, [
      ...(def.zone === undefined ? [] : [inRoom ? { id: kindValue(one, true), label: placed(one, true) }
        : { id: kindValue(one, true), label: t('tile.join', { a: placed(one, true), b: t('widget.setting.kindRoomFirst') }), disabled: true }]),
      { id: kindValue(one, false), label: placed(one, false) },
    ], (next) => this.setValue(def.id, next));
    return this.renderFold(def.id, def.title, { icon: kind ? sectionIcon(kind) : 'category', heading: chosen ? placed(chosen.kind, chosen.here) : t('widget.setting.none'), sub: now() },
      () => html`${def.kind === undefined ? kinds() : nothing}${kind !== undefined && (def.kind !== undefined || def.zone !== undefined) ? where(kind) : nothing}`);
  }

  /** A few devices, ticked one by one per room; a long list can be searched. */
  private renderDevices(def: SettingDef, value: WidgetSettingValue): TemplateResult {
    const { t, picks: { house } } = this;
    if (!house) return this.renderNone(def);
    const rooms = devicesPerRoom(house, def.kind, t).map((room) => ({ ...room, devices: room.devices.filter(({ id }) => pickableId(id)) }));
    const names = new Map(rooms.flatMap(({ devices }) => devices.map(({ id, title }) => [id, title] as const)));
    const chosen = groupIds(value);
    if (names.size === 0 && chosen.length === 0) return this.renderNone(def);
    const most = def.most ?? PICK_MAX;
    const gone = t('widget.setting.gone');
    const inside = () => {
      const find = keptFor(this.finds, def) ?? '';
      const wanted = find.trim().toLocaleLowerCase(t.locale);
      const fits = (title: string): boolean => title.toLocaleLowerCase(t.locale).includes(wanted);
      const shown = rooms.map((room) => ({ ...room, devices: fits(room.title) ? room.devices : room.devices.filter(({ title }) => fits(title)) })).filter(({ devices }) => devices.length > 0);
      const roomless = chosen.length < most && [...names.keys()].some((id) => !chosen.includes(id) && togglePick(value, id, most) === null);
      const lost = chosen.filter((id) => !names.has(id));
      return html`${names.size >= FIND_FROM ? html`<mh-text-field label=${t('widget.setting.find')} placeholder=${t('widget.setting.find')} icon="search" type="search" quiet .value=${find}
          @input=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.finds = { ...this.finds, [def.id]: e.detail.value }; }}></mh-text-field>` : nothing}
        ${roomless ? html`<p class="none">${t('widget.setting.noRoom')}</p>` : nothing}
        ${shown.length === 0 && names.size > 0 ? html`<p class="none" role="status">${t('widget.setting.noMatch')}</p>` : nothing}
        ${shown.map((room) => html`<h4>${room.title}</h4><div class="checks" role="group" aria-label=${room.title}>${room.devices.map(({ id, title }) => this.renderTick(def, value, most, id, title))}</div>`)}
        ${lost.length > 0 ? html`<div class="checks" role="group" aria-label=${gone}>${lost.map((id) => this.renderTick(def, value, most, id, gone))}</div>` : nothing}`;
    };
    return this.renderFold(def.id, def.title, {
      icon: 'devices_other', heading: chosen.length > 0 ? chosen.map((id) => names.get(id) ?? gone).join(', ') : t('widget.setting.none'), sub: t('widget.setting.someOf', { n: chosen.length, most }),
    }, inside);
  }

  // what the widget shows of the house

  /** A file of the house: what it looks like and what it is called, and a tap chooses one in the window with the files. */
  private renderFile(def: SettingDef, value: WidgetSettingValue): TemplateResult {
    const { t } = this;
    const files = this.ctx?.files;
    const kind = HOUSE_KINDS[def.file ?? 'image'];
    const why = files?.source.why();
    const ref = pickedWord('asset', value) ?? '';
    const name = assetName(ref);
    if (why === 'update') return html`<section><h3>${def.title}</h3><p class="help">${t('files.no.update')}</p></section>`;
    if (!files || (why === 'none' && name === null)) return this.renderNone(def);
    // the safe look draws no files of one's own, and they are there all the same
    const file = createFileLookup(files.source)(ref, kind);
    const drawn = files.find(ref, kind);
    const kB = file ? Math.max(1, Math.round(file.info.bytes / 1024)).toLocaleString(t.locale) : '';
    const sub = file ? t('widget.setting.fromFiles', { size: kB }) : t(name === null ? 'widget.setting.pickFile' : why === 'wait' ? 'files.loading' : 'widget.setting.fileGone');
    const none = t('widget.setting.noFile');
    // a browser with files of its own is nobody's home
    const large = file !== null && files.source.where !== 'browser' && tooLargeAway(file.info.bytes);
    return html`<section><h3>${def.title}</h3>
      <button class="file" aria-haspopup="dialog" @click=${() => { void this.chooseFile(def, kind); }}>
        ${drawn ? this.renderThumb(drawn) : html`<mh-icon name=${FILE_ICONS[kind]}></mh-icon>`}
        <span class="text"><span class="unseen">${def.title}: </span><span>${file?.info.name ?? name ?? t('widget.setting.none')}</span> <small>${sub}</small></span>
        <mh-icon name="chevron_right"></mh-icon></button>
      ${large ? html`<p class="help">${t('widget.setting.fileAway')}</p>` : nothing}
      ${name === null ? nothing : html`<mh-button variant="text" label="${def.title}: ${none}" @click=${(event: Event) => { void this.dropFile(def, event); }}>${none}</mh-button>`}</section>`;
  }

  private renderThumb({ info: { kind, colours = [] }, address }: FoundFile): TemplateResult {
    const src = kind === 'font' ? null : address('small');
    return html`<span class="thumb"><mh-icon name=${FILE_ICONS[kind]} .file=${kind === 'icon' ? { address: src, colours: colours.length > 1 } : null}></mh-icon>
      ${kind === 'photo' ? html`<mh-photo .src=${src}></mh-photo>` : nothing}</span>`;
  }

  private async chooseFile(def: SettingDef, kind: FileKind): Promise<void> {
    const id = this.spec?.id;
    const ref = await pickFile(this, kind);
    const { spec } = this;
    // the window can be of another tile by now
    if (ref === null || !this.open || !spec || spec.id !== id || pickedWord('asset', settingValue(spec, def)) === ref) return;
    this.setValue(def.id, pickedValue('asset', ref));
  }

  /** No file; the button for that goes, so the focus goes to the row. */
  private async dropFile(def: SettingDef, event: Event): Promise<void> {
    const row = (event.currentTarget as HTMLElement).parentElement!.querySelector<HTMLElement>('.file');
    this.setValue(def.id, null);
    await this.updateComplete;
    row?.focus();
  }

  // what the widget keeps

  /** The mark of the store of this tile, or null when it has none. */
  private storeOf({ settings }: WidgetTileSpec): string | null {
    const id = Object.hasOwn(settings, 'store') ? settings['store'] : null;
    return typeof id === 'string' && STORE_ID.test(id) ? id : null;
  }

  /**
   * The stores of this widget there are, by the dashboards as they are now. One that nobody wrote in yet is known to nobody but
   * the tiles that have it: it is there once another tile than this one does.
   */
  private storesFor({ widget }: WidgetTileSpec): StoreInfo[] {
    const { infos, picks: { layout }, tile } = this;
    const known = infos ?? [];
    if (!layout) return known.filter((info) => info.widget === widget);
    const placed = placedStores(layout).filter((one) => one.widget === widget);
    return [
      ...known.filter((info) => info.widget === widget).map((info) => {
        const here = placed.find(({ id }) => id === info.id);
        return { ...info, name: here?.title || info.name, boards: here?.boards ?? 0 };
      }),
      ...placed.filter(({ id }) => !known.some((info) => info.id === id) && storeTiles(layout, { id, widget }).some((one) => one.tile.id !== tile?.id))
        .map(({ id, title, boards }) => ({ id, widget, name: title, bytes: 0, changed: null, boards, away: false })),
    ];
  }

  /** Whether this tile alone has it, and nobody wrote in it yet. */
  private isNew(id: string, stores: readonly StoreInfo[]): boolean {
    return ![...stores, ...this.infos ?? []].some((info) => info.id === id);
  }

  private storeTrouble(id: string): TemplateResult | typeof nothing {
    return this.trouble?.id === id ? html`<mh-note icon="error" tone="error" role="alert">${this.trouble.text}</mh-note>` : nothing;
  }

  /** What the widget keeps its things in: something new, or what is there of the same widget already. */
  private renderStore(spec: WidgetTileSpec, def: SettingDef): TemplateResult {
    const { t, picks: { stores, layout } } = this;
    if (!stores) return this.renderNone(def);
    if (this.infos === null) return html`<section><h3>${def.title}</h3><p class="help">${t(stores.offered() === 'no' ? 'widget.updateApp' : 'widget.setting.reading')}</p></section>`;
    const list = spec.widget === 'list';
    const fresh = t(list ? 'list.setting.fresh' : 'ownStore.fresh');
    // opening a closed one is said to the hub, which only hears that from home
    const mayOpen = !this.away && this.ctx?.status().canArrange !== false;
    const all = this.storesFor(spec);
    const nameOf = (info: StoreInfo): string => storeName(info, t, () => this.widgetTitle || undefined);
    const labelOf = (info: StoreInfo): string => {
      const [name, n] = [nameOf(info), info.boards];
      return info.closed ? t('ownStore.closed', { name }) : t(n === 0 ? 'list.setting.unused' : n === 1 ? 'list.setting.onOne' : 'list.setting.on', { name, n });
    };
    const placesOf = (info: StoreInfo) => (layout ? storeTiles(layout, info) : []);
    const offered = all.filter(({ removed }) => removed === undefined);
    const names = apart(offered, labelOf, [
      (info) => [...new Set(placesOf(info).map(({ board }) => boardTitle(board, t)))].join(', '),
      (info) => [...new Set(placesOf(info).map(({ section }) => sectionName(section, t)))].join(', '),
      ({ changed }) => (changed === null ? '' : t('stores.changed', { when: dayOf(changed, t) })),
      ({ changed }) => (changed === null ? '' : timeOf(changed, t)),
    ]);
    const options = offered.map((info, at) => ({ id: info.id, label: names[at]!, info })).sort((a, b) => a.label.localeCompare(b.label, t.locale));
    const id = this.storeOf(spec);
    const chosen = options.find((option) => option.id === id);
    const isNew = id !== null && this.isNew(id, all);
    const heading = chosen?.label ?? (isNew ? fresh : t(all.some((info) => info.id === id) ? 'widget.setting.gone' : 'widget.setting.none'));
    // that the same one can be on more tiles is worth saying to who has just begun one
    const other = isNew ? options.find(({ info }) => !info.closed && placesOf(info).length > 0)?.info : undefined;
    const sub = other ? t('ownStore.same', { name: nameOf(other), board: boardTitle(placesOf(other)[0]!.board, t) }) : '';

    const isClosed = (one: string): boolean => all.some((info) => info.id === one && info.closed);
    // nothing can be read in a closed one, also when the tile has it: so it is there to choose
    const value = chosen && !chosen.info.closed ? chosen.id : isNew ? FRESH : NONE;
    const choose = (next: string): boolean => {
      if (isClosed(next)) return false;
      this.trouble = null;
      this.opening.delete(spec.id);
      this.setStore(def, next);
      return true;
    };
    return this.renderFold(def.id, def.title, { icon: list ? widgetIcon(spec) : 'sticky_note_2', heading, sub },
      () => this.renderFoldList(def, def.title, value, [{ id: FRESH, label: fresh }, ...options.map(({ info, ...option }) => ({ ...option, ...(info.closed && !mayOpen ? { disabled: true } : {}) }))],
        // what the tile has already is no change, and still the last choice
        choose, false, (one) => { if (isClosed(one)) void this.openAgain(stores, def, one); else this.opening.delete(spec.id); }), this.storeTrouble(def.id));
  }

  /** Puts something else in the place of the store of the tile. A new one of this tile is known here alone, so it stays at hand for who goes back to it. */
  private setStore(def: SettingDef, next: string): void {
    const { spec } = this;
    if (!spec) return;
    const all = this.storesFor(spec);
    const id = this.storeOf(spec);
    if (id !== null && this.isNew(id, all)) this.fresh = { store: id, title: spec.settings['title'] ?? '' };
    if (next === FRESH && !(this.fresh && this.isNew(this.fresh.store, all))) this.fresh = { store: newStoreId(), title: '' };
    const to = next === FRESH ? this.fresh! : { store: next, title: all.find((info) => info.id === next)?.name ?? '' };
    // the name goes with a list; that of another widget is its own
    this.setValue(def.id, to.store, false, spec.widget === 'list' ? { ...spec, settings: { ...spec.settings, title: to.title } } : spec);
  }

  /**
   * Opens a closed store, and only then puts it on the tile it was chosen for: until it is open nothing can be read in it.
   * Without the window of that tile it is reported as `set-store`, and why it did not work as `told`.
   */
  private async openAgain(stores: NonNullable<WidgetPicks['stores']>, def: SettingDef, store: string): Promise<void> {
    const { spec } = this;
    if (!spec || this.opening.get(spec.id) === store) return;
    this.trouble = null;
    this.opening.set(spec.id, store);
    const said = await stores.manage({ open: store });
    // something else was chosen meanwhile
    if (this.opening.get(spec.id) !== store) return;
    this.opening.delete(spec.id);
    const now = this.open && this.spec?.id === spec.id ? this.spec : null;
    if (said !== 'ok') {
      const text = this.t(said === 'refused' ? 'stores.refused' : this.ctx?.status().served ? 'stores.failed' : 'stores.failedHere');
      if (now) this.trouble = { id: def.id, text };
      else this.dispatchEvent(new CustomEvent('told', { detail: text, bubbles: true, composed: true }));
    } else if (this.storeOf(now ?? spec) === store) return;
    else if (now) this.setStore(def, store);
    else this.dispatchEvent(new CustomEvent('set-store', { detail: { tileId: spec.id, store }, bubbles: true, composed: true }));
  }

  /** Whether a page away from home may change what the widget keeps. That is said to the hub, as it goes for every tile with it. */
  private renderStoreAway(spec: WidgetTileSpec, def: SettingDef): TemplateResult | typeof nothing {
    const { t, picks: { stores } } = this;
    // a widget from somebody else has no words of its own for this
    const title = def.title || t('ownStore.away');
    if (this.away) return this.renderAtHome({ ...def, title });
    const id = this.storeOf(spec);
    const known = this.infos?.find((info) => info.id === id);
    // in a browser by itself nothing is ever away from home
    if (!stores || !this.ctx?.status().served || this.infos === null || id === null || (known && (known.removed !== undefined || known.widget !== spec.widget))) return nothing;
    const on = this.awayAsked?.id === id ? this.awayAsked.on : known?.away ?? spec.widget === 'list';
    const set = (next: boolean): void => this.setStoreAway(stores, def, { id, widget: spec.widget, on: next });
    if (spec.widget !== 'list') return html`<section><h3>${title}</h3><mh-choice-group label=${title} .value=${on ? 'write' : 'read'}
      .options=${[{ id: 'read', label: t('ownStore.read') }, { id: 'write', label: t('ownStore.write') }]}
      @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); set(e.detail.value === 'write'); }}></mh-choice-group>${this.storeTrouble(def.id)}</section>`;
    return html`<div class="row"><span class="label">${title}</span><mh-switch label=${title} ?checked=${on}
      @change=${(e: CustomEvent<{ checked: boolean }>) => { e.stopPropagation(); set(e.detail.checked); }}></mh-switch></div>
      ${def.help ? html`<p class="help">${def.help}</p>` : nothing}${this.storeTrouble(def.id)}`;
  }

  private setStoreAway(stores: NonNullable<WidgetPicks['stores']>, def: SettingDef, { id, widget, on }: { id: string; widget: string; on: boolean }): void {
    const asked: NonNullable<WidgetFields['awayAsked']> = { id, on, lists: null };
    this.awayAsked = asked;
    this.trouble = null;
    this.awayTail = this.awayTail.then(async () => {
      // the switch has to be drawn as it was asked, before it can go back
      const [said] = await Promise.all([stores.manage({ away: id, widget, on }), this.updateComplete]);
      if (this.awayAsked !== asked) return;
      if (said === 'ok') asked.lists = 2;
      else {
        this.awayAsked = null;
        this.trouble = { id: def.id, text: this.t(said === 'refused' ? 'stores.refused' : 'list.setting.awayFailed') };
      }
    });
  }

  /** The name of a list is that of the list itself: every tile with it gets it. */
  private setTitle(spec: WidgetTileSpec, def: SettingDef, title: string): void {
    const store = spec.widget === 'list' ? this.storeOf(spec) : null;
    if (def.id !== 'title' || store === null) this.setValue(def.id, title, true);
    else if (!isPicked(title)) this.dispatchEvent(new CustomEvent('set-store-title', { detail: { store, title, typing: true }, bubbles: true, composed: true }));
  }

  private renderAtHome(def: SettingDef): TemplateResult {
    return html`<section><h3>${def.title}</h3><p class="help at-home">${this.t('widget.setting.atHome')}</p></section>`;
  }

  /** A field of its own for a text; null for the plain one. */
  protected renderWritten(_def: SettingDef): TemplateResult | null {
    return null;
  }

  protected renderSettings(spec: WidgetTileSpec): unknown {
    return this.settings.map((def) => this.renderSetting(spec, def));
  }

  private renderSetting(spec: WidgetTileSpec, def: SettingDef): TemplateResult | typeof nothing {
    if (this.away && setAtHome(spec, def.id)) return this.renderAtHome(def);
    const value = settingValue(spec, def);
    switch (def.type) {
      case 'checkbox': return html`<div class="row"><span class="label">${def.title}</span><mh-switch label=${def.title} ?checked=${value === true}
        @change=${(e: CustomEvent<{ checked: boolean }>) => { e.stopPropagation(); this.setValue(def.id, e.detail.checked); }}></mh-switch></div>
        ${def.help ? html`<p class="help">${def.help}</p>` : nothing}`;
      case 'text': case 'textarea': return this.renderWritten(def) ?? html`<mh-text-field label=${def.title} .value=${typeof value === 'string' ? value : ''} ?multiline=${def.type === 'textarea'}
        maxlength=${WIDGET_LIMITS.text} @input=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.setTitle(spec, def, e.detail.value); }}></mh-text-field>`;
      case 'number': return html`<mh-text-field label=${def.title} .value=${typeof value === 'number' ? String(value) : ''}
        @input=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); const n = Number(e.detail.value.replace(',', '.')); if (e.detail.value.trim() !== '' && Number.isFinite(n)) this.setValue(def.id, n, true); }}></mh-text-field>`;
      case 'dropdown': return this.renderChoice(def, def.values ?? [], value);
      // the link of the app keeps the id by itself, as it always did
      case 'board': return this.renderChoice(def, this.picks.boards.map((b) => ({ id: ownWidgetId(spec.widget) === null ? b.id : pickedValue('board', b.id), title: b.name })), value);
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
      case 'someDevices': return this.renderDevices(def, value);
      case 'zone': return this.renderRoom(spec, def, value);
      case 'class': return this.renderKind(spec, def, value);
      case 'asset': return this.renderFile(def, value);
      case 'store': return this.renderStore(spec, def);
      case 'storeAway': return this.renderStoreAway(spec, def);
      case 'date': return html`<section><h3>${def.title}</h3><input class="date" type="date" aria-label=${def.title} .value=${typeof value === 'string' ? value : ''}
        @change=${(e: Event) => { e.stopPropagation(); this.setValue(def.id, (e.target as HTMLInputElement).value || null); }}></section>`;
    }
  }
}
