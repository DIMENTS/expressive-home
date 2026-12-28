import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import { cameraOf } from '../../controls/camera';
import { HOUSE_KINDS, isDeviceTile, type CameraFit, type CameraQuickAction, type CameraRefreshMode, type DeviceTileSpec, type Limits, type ShowRule, type TapAction, type TileCols, type TileRows } from '../../dashboard/types';
import { isButton } from '../../homey/buttons';
import { offeredFlows } from '../../homey/flows';
import type { Capability, Device, HomeySnapshot } from '../../homey/types';
import { formatValue, joinValue } from '../../i18n/format';
import { t as dutch, type Translate } from '../../i18n';
import type { BoardView } from '../../layout/board';
import type { TilePatch } from '../../layout/edit';
import { effectiveCols, effectiveRows, tileChoices, type TileChoices } from '../../layout/tiles';
import { LIMITS, ROOMS_ID, type TileLayout } from '../../layout/types';
import { NO_ROOM, roomsOf } from '../../rooms/rooms';
import { ruleText } from '../../smart/describe';
import { guardedDevice } from '../../smart/tap';
import type { IconName } from '../icons/icons';
import { isLibraryIcon } from '../icons/library';
import { iconFor } from '../model/icon-for';
import { limitRows, selfChoices } from '../model/smart-settings';
import { tileView } from '../model/tile-view';
import { sharedStyles } from '../parts/shared-styles';
import { sizeLabels } from '../screens/edit-menus';
import { tileSizes } from '../tiles/registry';
import { panelStyles } from './panel-styles';
import '../parts/button';
import '../parts/choice-group';
import '../parts/icon';
import '../parts/icon-picker';
import '../parts/radio-list';
import '../parts/sheet';
import '../parts/switch';
import '../parts/text-field';
import './smart-parts';
import { withRule, type MhRulePicker } from './smart-parts';

/** A multi-value tile shows this many values. */
const CELLS = 3;
const MAX_QUICK_ACTIONS = 3;
const NO_DETAIL = 'none';

/** The settings, or one of the lists that a choice in them opens as a second stand of the panel. */
type Stand = 'main' | 'icons' | 'rule' | 'flow' | 'place' | 'quick-action';

/**
 * "Tegel instellen": the own name and icon, what the tile shows and controls when there is something to choose, when
 * it is shown, what a tap does, its colour at a limit, its size, and removing it. Every choice is reported at once as
 * `set-tile` { patch, typing }, where `typing` names a field whose keystrokes are one step to undo. The icon library,
 * a condition, a flow and a place to go to are chosen in a second stand of the panel.
 */
export class MhTilePanel extends LitElement {
  static override properties = {
    open: { type: Boolean },
    tile: { attribute: false },
    sectionName: { type: String },
    inPanel: { type: Boolean },
    device: { attribute: false },
    snapshot: { attribute: false },
    board: { attribute: false },
    boards: { attribute: false },
    canStartFlows: { type: Boolean },
    flowsNote: { type: String },
    names: { attribute: false },
    t: { attribute: false },
    stand: { state: true },
    ruleIndex: { state: true },
  };

  declare open: boolean;
  declare tile: TileLayout | null;
  declare sectionName: string;
  /** True when the tile fills a Panel dashboard: width and height controls do not apply. */
  declare inPanel: boolean;
  declare device: Device | undefined;
  /** All devices, flows and rooms, for a condition and for what a tap does. */
  declare snapshot: HomeySnapshot | null;
  /** The open dashboard, so the list of devices can say what is on it. */
  declare board: BoardView | null;
  /** The dashboards a tap can open, and the screen with the rooms when it is shown. */
  declare boards: readonly { id: string; name: string }[];
  /** Whether flows other than the buttons of the app's flow card can be started. */
  declare canStartFlows: boolean;
  /** Why no flow can be started, for when none can. */
  declare flowsNote: string;
  /** The names kept of devices and values, for a condition on one that is gone. */
  declare names: Readonly<Record<string, string>>;
  /** The texts, in the language of the app; Dutch until the app sets it. */
  declare t: Translate;
  declare stand: Stand;
  /** The condition being changed; null for a new one. */
  declare ruleIndex: number | null;
  /** How often a condition was opened: each time the picker starts afresh. */
  private picks = 0;

  constructor() {
    super();
    this.open = false;
    this.tile = null;
    this.sectionName = '';
    this.inPanel = false;
    this.device = undefined;
    this.snapshot = null;
    this.board = null;
    this.boards = [];
    this.canStartFlows = true;
    this.flowsNote = '';
    this.names = {};
    this.t = dutch;
    this.stand = 'main';
    this.ruleIndex = null;
  }

  static override styles = [sharedStyles, panelStyles, css`
    .row > mh-icon { color: var(--c-on-surface-variant); --icon-size: var(--icon-l); }
    .help { margin: var(--space-8) 0 0 var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    .checks { display: grid; }
    .check {
      all: unset; box-sizing: border-box; cursor: pointer; display: flex; align-items: center; gap: var(--space-12); min-height: var(--target-min);
      font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); border-radius: var(--shape-sm); --icon-size: var(--icon-l);
    }
    .check:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
    .check[aria-disabled="true"] { cursor: default; opacity: var(--state-disabled-content); }
    .check mh-icon { color: var(--c-outline); }
    .check[aria-checked="true"] mh-icon { color: var(--c-primary); }
    .check .grow { flex: 1; min-width: 0; }
    .check small { font-size: inherit; color: var(--c-on-surface-variant); }
    .quick-row { display: flex; align-items: center; gap: var(--space-8); min-height: var(--target-min); }
    .quick-row .grow { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .remove-quick, .quick-pick {
      all: unset; box-sizing: border-box; cursor: pointer; display: flex; align-items: center; gap: var(--space-12);
      min-height: var(--target-min); border-radius: var(--shape-sm);
    }
    .remove-quick { justify-content: center; min-width: var(--target-min); color: var(--c-on-surface-variant); }
    .quick-pick { width: 100%; padding: 0 var(--space-8); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); }
    .remove-quick:focus-visible, .quick-pick:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
  `];

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('open') || (changed.has('tile') && changed.get('tile')?.id !== this.tile?.id)) this.stand = 'main';
  }

  private set(patch: TilePatch, typing: true | string | false = false): void {
    this.dispatchEvent(new CustomEvent('set-tile', { detail: typing ? { patch, typing } : { patch }, bubbles: true, composed: true }));
  }

  private setSpec(spec: DeviceTileSpec): void {
    this.set({ spec });
  }

  private emit(type: 'close' | 'remove'): void {
    this.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true }));
  }

  private renderName(tile: TileLayout, deviceName: string) {
    const { t } = this;
    return html`<section><h3>${t('tileSettings.name')}</h3>
      <mh-text-field label=${t('tileSettings.name')} hideLabel icon="edit" .value=${tile.label ?? ''} placeholder=${deviceName} help=${t('tileSettings.nameHelp', { name: deviceName })} maxlength=${LIMITS.nameLength}
        @input=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.set({ label: e.detail.value === '' ? null : e.detail.value }, true); }}></mh-text-field></section>`;
  }

  private renderIcon(icon: IconName, own: boolean) {
    const { t } = this;
    return html`<section><h3>${t('tileSettings.icon')}</h3><div class="row"><mh-icon name=${icon}></mh-icon>
      <span class="label">${t(own ? 'tileSettings.iconOwn' : 'tileSettings.iconAuto')}<small>${t(own ? 'tileSettings.iconOwnHint' : 'tileSettings.iconAutoHint')}</small></span>
      <mh-button variant="tonal" small @click=${() => { this.stand = 'icons'; }}>${t('tileSettings.change')}</mh-button></div></section>`;
  }

  private withValue(title: string, cap: Capability): string {
    const value = joinValue(formatValue(cap, 'tile', this.t));
    return cap.value === null ? title : this.t('tile.join', { a: title, b: value });
  }

  private renderRadios(title: string, options: { id: string; label: string }[], value: string, choose: (id: string) => void) {
    return html`<section><h3>${title}</h3><div class="row stack"><mh-radio-list label=${title} .options=${options} .value=${value}
      @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); choose(e.detail.value); }}></mh-radio-list></div></section>`;
  }

  private renderCells(spec: Extract<DeviceTileSpec, { kind: 'multi' }>, caps: Capability[]) {
    const title = this.t('tileSettings.cells');
    const chosen = spec.capabilityIds;
    const toggle = (id: string): void => this.setSpec({ ...spec, capabilityIds: chosen.includes(id) ? chosen.filter((c) => c !== id) : [...chosen, id] });
    return html`<section><h3>${title}</h3><div class="row stack"><div class="checks" role="group" aria-label=${title}>${caps.map((cap) => {
      const at = chosen.indexOf(cap.id);
      // a tile needs at least one value, and three fill it
      const disabled = at === -1 ? chosen.length >= CELLS : chosen.length === 1;
      return html`<button class="check" role="checkbox" aria-checked=${at === -1 ? 'false' : 'true'} aria-disabled=${disabled ? 'true' : nothing} @click=${() => { if (!disabled) toggle(cap.id); }}>
        <mh-icon name=${at === -1 ? 'check_box_outline_blank' : 'check_box'} ?filled=${at !== -1}></mh-icon><span class="grow">${this.withValue(cap.title, cap)}</span>${at === -1 ? nothing : html`<small>${at + 1}</small>`}
      </button>`;
    })}</div></div></section>`;
  }

  private quickActionLabel(action: CameraQuickAction): string {
    if (action.kind === 'flow') {
      return this.snapshot?.flows.find((flow) => flow.id === action.flowId)?.name ?? action.flowId;
    }
    return this.snapshot?.devices[action.deviceId]?.name ?? action.deviceId;
  }

  private renderCameraChoices(spec: Extract<DeviceTileSpec, { kind: 'camera' }>) {
    const { t } = this;
    const camera = this.device ? cameraOf(this.device) : null;
    const images = camera?.images ?? [];
    const currentImageId = spec.imageId && images.some((image) => image.id === spec.imageId)
      ? spec.imageId
      : images[0]?.id ?? '';
    const refreshValue: CameraRefreshMode = spec.refreshMode ?? 'auto';
    const fitValue: CameraFit = spec.fit ?? 'cover';
    const quickActions = spec.quickActions ?? [];
    const setRefresh = (next: string): void => {
      const mode = next as CameraRefreshMode;
      const { refreshMode: _removed, ...rest } = spec;
      this.setSpec(mode === 'auto' ? rest : { ...rest, refreshMode: mode });
    };
    const removeQuick = (index: number): void => {
      const next = quickActions.filter((_item, i) => i !== index);
      const { quickActions: _removed, ...rest } = spec;
      this.setSpec(next.length > 0 ? { ...rest, quickActions: next } : rest);
    };
    return html`
      ${images.length > 1 ? this.renderRadios(
        t('camera.lens'),
        images.map((image) => ({ id: image.id, label: image.title || image.id })),
        currentImageId,
        (id) => this.setSpec({ ...spec, imageId: id }),
      ) : nothing}
      ${this.renderRadios(
        t('camera.refreshMode'),
        [
          { id: 'auto', label: t('camera.refresh.auto') },
          { id: 'passive', label: t('camera.refresh.passive') },
          { id: 'interval', label: t('camera.refresh.interval') },
          { id: 'manual', label: t('camera.refresh.manual') },
        ],
        refreshValue,
        setRefresh,
      )}
      <section><h3>${t('camera.fit')}</h3>
        <mh-choice-group label=${t('camera.fit')} .value=${fitValue} .options=${[
          { id: 'cover', label: t('camera.fit.cover') },
          { id: 'contain', label: t('camera.fit.contain') },
        ]} @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.setSpec({ ...spec, fit: e.detail.value as CameraFit }); }}></mh-choice-group>
      </section>
      <section><h3>${t('camera.quickActions')}</h3>
        ${quickActions.length === 0 ? html`<p class="help">${t('camera.quickActions.none')}</p>` : html`<div class="rows">
          ${quickActions.map((action, index) => html`<div class="quick-row">
            <mh-icon name=${action.kind === 'flow' ? 'play_arrow' : 'bolt'}></mh-icon>
            <span class="grow">${this.quickActionLabel(action)}</span>
            <button class="remove-quick" type="button" aria-label=${t('camera.quickActions.remove')} @click=${() => removeQuick(index)}>
              <mh-icon name="close"></mh-icon>
            </button>
          </div>`)}
        </div>`}
        <div class="row">
          <mh-button class="add-quick" variant="tonal" small ?disabled=${quickActions.length >= MAX_QUICK_ACTIONS}
            @click=${() => { this.stand = 'quick-action'; }}>${t('camera.quickActions.add')}</mh-button>
        </div>
        ${quickActions.length >= MAX_QUICK_ACTIONS ? html`<p class="help">${t('camera.quickActions.limit')}</p>` : nothing}
      </section>`;
  }

  /** What the tile shows and controls; only the groups with something to choose. */
  private renderChoices(spec: DeviceTileSpec, choices: TileChoices) {
    const { t } = this;
    const options = (caps: Capability[]) => caps.map((cap) => ({ id: cap.id, label: this.withValue(cap.title, cap) }));
    switch (spec.kind) {
      case 'light': return html`
        ${choices.slider.length > 0 ? this.renderRadios(t('tileSettings.slider'), choices.slider.map((cap) => ({ id: cap.id, label: this.withValue(cap.title, cap) })), spec.dimCapabilityId, (id) => this.setSpec({ ...spec, dimCapabilityId: id })) : nothing}
        ${choices.tap.length > 0 ? this.renderRadios(t('tileSettings.tap'), choices.tap.map((cap) => ({ id: cap.id, label: cap.id === 'onoff' ? t('tileSettings.tapOnoff') : t('tileSettings.tapOther', { title: cap.title }) })), spec.onoffCapabilityId ?? '', (id) => this.setSpec({ ...spec, onoffCapabilityId: id })) : nothing}`;
      case 'sensor': return choices.main.length > 0 ? this.renderRadios(t('tileSettings.main'), options(choices.main), spec.capabilityId, (id) => this.setSpec({ ...spec, capabilityId: id })) : nothing;
      case 'switch': return choices.detail.length > 0 ? this.renderRadios(t('tileSettings.detail'), [...options(choices.detail), { id: NO_DETAIL, label: t('tileSettings.detailNone') }],
        spec.detailCapabilityId ?? NO_DETAIL, (id) => this.setSpec({ ...spec, detailCapabilityId: id === NO_DETAIL ? null : id })) : nothing;
      case 'multi': return choices.cells.length > 0 ? this.renderCells(spec, choices.cells) : nothing;
      case 'camera': return this.renderCameraChoices(spec);
      default: return nothing;
    }
  }

  private renderSize(tile: TileLayout) {
    if (this.inPanel) return nothing;
    const { t } = this;
    const kind = tile.spec.kind;
    const singleAllowed = tileSizes(kind).includes('single');
    const cols = effectiveCols(kind, tile.size, tile.cols);
    const rows = effectiveRows(tile.rows);
    const [, wideLabel] = sizeLabels(kind);
    const wideNote = !singleAllowed ? t('tileSettings.multiWide')
      : kind === 'light' || HOUSE_KINDS.some((house) => house === kind) ? t(wideLabel) : '';
    const widthTitle = t('tileSettings.width');
    const heightTitle = t('tileSettings.height');
    return html`<section><h3>${widthTitle}</h3>
      <mh-choice-group label=${widthTitle} .value=${String(cols)} .options=${([1, 2, 3, 4] as const).map((n) => ({
        id: String(n), label: String(n), ...(n === 1 && !singleAllowed ? { disabled: true } : {}),
      }))} @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.set({ cols: Number(e.detail.value) as TileCols }); }}></mh-choice-group>
      ${wideNote ? html`<p class="help">${wideNote}</p>` : nothing}</section>
      <section><h3>${heightTitle}</h3>
      <mh-choice-group label=${heightTitle} .value=${String(rows)} .options=${[
        { id: '1', label: t('edit.tile.rows1') },
        { id: '2', label: t('edit.tile.rows2') },
        { id: '3', label: t('edit.tile.rows3') },
      ]} @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.set({ rows: Number(e.detail.value) as TileRows }); }}></mh-choice-group></section>`;
  }

  /** The flows a tap can start: the buttons of the app's flow card always, the rest with the right to. */
  private startable() {
    return this.snapshot ? offeredFlows(this.snapshot).filter((flow) => isButton(flow.id) || this.canStartFlows) : [];
  }

  /** The rooms a tap can open, when the screen with the rooms is shown. */
  private rooms() {
    if (!this.snapshot || !this.boards.some((board) => board.id === ROOMS_ID)) return [];
    return roomsOf(this.snapshot, this.t).filter((room) => room.id !== NO_ROOM).map((room) => ({ id: room.id, name: room.name }));
  }

  private openRule(index: number | null): void {
    this.picks += 1;
    this.ruleIndex = index;
    this.stand = 'rule';
  }

  private setShow(show: readonly ShowRule[] | null): void {
    this.set({ show: show && show.length > 0 ? [...show] : null });
  }

  private setTap(tap: TapAction | null): void {
    this.set({ tap });
    this.stand = 'main';
  }

  private renderShow(tile: TileLayout, spec: DeviceTileSpec) {
    const rules = tile.show ?? [];
    const devices = this.snapshot?.devices ?? {};
    return html`<mh-show-rules .t=${this.t} .rules=${rules} .texts=${rules.map((rule) => ruleText(rule, this.t, devices, this.names, spec.deviceId))}
      @set-show=${(e: CustomEvent<{ show: ShowRule[] | null }>) => { e.stopPropagation(); this.setShow(e.detail.show); }}
      @pick-rule=${(e: CustomEvent<{ index: number | null }>) => { e.stopPropagation(); this.openRule(e.detail.index); }}></mh-show-rules>`;
  }

  private renderTap(tile: TileLayout, spec: DeviceTileSpec) {
    const tap = tile.tap;
    const flows = this.snapshot?.flows ?? [];
    const boardName = (id: string) => this.boards.find((board) => board.id === id)?.name ?? null;
    const zones = this.snapshot?.zones ?? {};
    const placeName = !tap ? null : tap.do === 'board' ? boardName(tap.boardId) : tap.do === 'rooms' ? boardName(ROOMS_ID)
      : tap.do === 'room' ? (boardName(ROOMS_ID) !== null && Object.hasOwn(zones, tap.zoneId) ? zones[tap.zoneId]!.name : null) : null;
    const flowName = tap?.do === 'flow' ? flows.find((flow) => flow.id === tap.flowId)?.name ?? null : null;
    return html`<mh-tap-part .t=${this.t} .tap=${tap} now=${tileView(spec, this.device, this.t).tap} .canFlows=${this.startable().length > 0} flowsNote=${this.flowsNote}
      .guarded=${guardedDevice(this.device)} .flowName=${flowName} .placeName=${placeName}
      @set-tap=${(e: CustomEvent<{ tap: TapAction | null }>) => { e.stopPropagation(); this.setTap(e.detail.tap); }}
      @pick-tap=${(e: CustomEvent<{ what: 'flow' | 'place' }>) => { e.stopPropagation(); this.stand = e.detail.what; }}></mh-tap-part>`;
  }

  private renderLimits(tile: TileLayout, spec: DeviceTileSpec) {
    const rows = limitRows(spec, this.device, this.t);
    if (rows.length === 0) return nothing;
    return keyed(tile.id, html`<mh-limit-part .t=${this.t} .rows=${rows} .limits=${tile.limits}
      @set-limits=${(e: CustomEvent<{ limits: Limits | null; field: string }>) => { e.stopPropagation(); this.set({ limits: e.detail.limits }, `limit:${e.detail.field}`); }}></mh-limit-part>`);
  }

  /** A second stand: the icon library, a condition, a flow or a place to go to. */
  private renderStand(tile: TileLayout, spec: DeviceTileSpec, automatic: IconName) {
    const { t } = this;
    const choose = (e: CustomEvent<{ tap: TapAction }>) => { e.stopPropagation(); this.setTap(e.detail.tap); };
    switch (this.stand) {
      case 'icons': return html`<mh-icon-picker .t=${t} .value=${tile.icon} .auto=${automatic}
        @change=${(e: CustomEvent<{ icon: string | null }>) => { e.stopPropagation(); this.set({ icon: e.detail.icon }); }}></mh-icon-picker>`;
      case 'rule': {
        const rules = tile.show ?? [];
        const index = this.ruleIndex !== null && this.ruleIndex < rules.length ? this.ruleIndex : null;
        return keyed(this.picks, html`<mh-rule-picker .t=${t} .snapshot=${this.snapshot} .board=${this.board} .rule=${index === null ? null : rules[index]}
          .own=${{ deviceId: spec.deviceId, choices: selfChoices({ ...spec, ...(tile.limits ? { limits: tile.limits } : {}) }) }}
          @rule=${(e: CustomEvent<{ rule: ShowRule }>) => {
            e.stopPropagation();
            this.setShow(withRule(rules, index, e.detail.rule));
            this.stand = 'main';
          }}></mh-rule-picker>`);
      }
      case 'flow': return html`<mh-flow-picker .t=${t} .flows=${this.startable()} @choose-tap=${choose}></mh-flow-picker>`;
      case 'place': return html`<mh-place-picker .t=${t} .boards=${this.boards} .rooms=${this.rooms()} @choose-tap=${choose}></mh-place-picker>`;
      case 'quick-action': return spec.kind === 'camera' ? this.renderQuickActionPicker(spec) : nothing;
      default: return nothing;
    }
  }

  private renderQuickActionPicker(spec: Extract<DeviceTileSpec, { kind: 'camera' }>) {
    const { t } = this;
    const current = spec.quickActions ?? [];
    const add = (action: CameraQuickAction): void => {
      if (current.length >= MAX_QUICK_ACTIONS) return;
      this.setSpec({ ...spec, quickActions: [...current, action] });
      this.stand = 'main';
    };
    const devices = Object.values(this.snapshot?.devices ?? {})
      .filter((device) => device.id !== spec.deviceId && device.capabilityOrder.some((id) => {
        const cap = device.capabilities[id];
        return cap?.type === 'boolean' && cap.setable;
      }))
      .sort((a, b) => a.name.localeCompare(b.name, t.locale));
    const flows = this.startable().sort((a, b) => a.name.localeCompare(b.name, t.locale));
    return html`
      ${devices.length > 0 ? html`<section><h3>${t('panel.control')}</h3><div class="rows">
        ${devices.map((device) => html`<button class="quick-pick" type="button" @click=${() => add({ kind: 'device', deviceId: device.id })}>
          <mh-icon name="bolt"></mh-icon><span>${device.name}</span>
        </button>`)}
      </div></section>` : nothing}
      ${flows.length > 0 ? html`<section><h3>${t('smart.tap.flowTitle')}</h3><div class="rows">
        ${flows.map((flow) => html`<button class="quick-pick" type="button" @click=${() => add({ kind: 'flow', flowId: flow.id, flowKind: flow.kind })}>
          <mh-icon name="play_arrow"></mh-icon><span>${flow.name}</span>
        </button>`)}
      </div></section>` : nothing}
    `;
  }

  private renderBody(tile: TileLayout, spec: DeviceTileSpec, deviceName: string, automatic: IconName) {
    const { t } = this;
    if (this.stand !== 'main') return this.renderStand(tile, spec, automatic);
    const own = tile.icon !== null && isLibraryIcon(tile.icon) ? tile.icon : null;
    return html`${this.renderName(tile, deviceName)}${this.renderIcon(own ?? automatic, own !== null)}
      ${this.device ? this.renderChoices(spec, tileChoices(spec, this.device)) : nothing}
      ${spec.kind === 'sensor' ? html`<section><h3>${t('chart.history')}</h3><div class="row"><span class="grow">${t('tileSettings.trend')}</span>
        <mh-switch label=${t('tileSettings.trend')} .checked=${spec.trend === true}
          @change=${(e: CustomEvent<{ checked: boolean }>) => { e.stopPropagation(); this.setSpec({ ...spec, trend: e.detail.checked }); }}></mh-switch></div></section>` : nothing}
      ${this.renderShow(tile, spec)}${this.renderTap(tile, spec)}${this.renderLimits(tile, spec)}
      ${this.renderSize(tile)}
      <section><mh-button variant="danger" @click=${() => this.emit('remove')}><mh-icon name="delete"></mh-icon>${t('tileSettings.remove')}</mh-button></section>`;
  }

  private heading(name: string): string {
    const { t } = this;
    switch (this.stand) {
      case 'icons': return t('tileSettings.iconTitle');
      case 'rule': return t(this.ruleIndex === null ? 'smart.pick.title' : 'smart.pick.changeTitle');
      case 'flow': return t('smart.tap.flowTitle');
      case 'place': return t('smart.tap.placeTitle');
      case 'quick-action': return t('camera.quickActions.add');
      default: return name;
    }
  }

  private back(): void {
    if (this.stand === 'rule' && this.shadowRoot?.querySelector<MhRulePicker>('mh-rule-picker')?.back()) return;
    this.stand = 'main';
  }

  override render() {
    const { t, tile } = this;
    const spec = tile && isDeviceTile(tile.spec) ? tile.spec : null;
    const deviceName = this.device?.name.trim() || t('tile.unnamed');
    const automatic: IconName = spec ? iconFor(spec, this.device) : 'category';
    const name = tile?.label ?? deviceName;
    const own = tile?.icon && isLibraryIcon(tile.icon) ? tile.icon : automatic;
    const main = this.stand === 'main';
    const subheading = main ? (this.inPanel ? t('tileSettings.panelSub') : t('tileSettings.subtitle', { section: this.sectionName })) : name;
    return html`<mh-sheet .t=${t} ?open=${this.open} .back=${!main} icon=${own}
        heading=${this.heading(name)} subheading=${subheading}
        @back=${(e: Event) => { e.stopPropagation(); this.back(); }}
        @close=${(e: Event) => { e.stopPropagation(); this.emit('close'); }}>
      ${this.open && tile && spec ? this.renderBody(tile, spec, deviceName, automatic) : nothing}
    </mh-sheet>`;
  }
}

if (!customElements.get('mh-tile-panel')) customElements.define('mh-tile-panel', MhTilePanel);

declare global {
  interface HTMLElementTagNameMap { 'mh-tile-panel': MhTilePanel }
}
