import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import { live } from 'lit/directives/live.js';
import { cameraOf } from '../../controls/camera';
import { HOUSE_KINDS, isDeviceTile, type CameraFit, type CameraQuickAction, type CameraRefreshMode, type DeviceTileSpec, type Limits, type PopupTarget, type ShowRule, type TapAction, type TileCols, type TileRows } from '../../dashboard/types';
import { ALARMS } from '../../files/no-tile';
import { assetName } from '../../files/resolve';
import type { SeenFile } from '../../files/types';
import { isButton } from '../../homey/buttons';
import { offeredFlows } from '../../homey/flows';
import type { Capability, Device, HomeySnapshot } from '../../homey/types';
import { formatValue, joinValue } from '../../i18n/format';
import { t as dutch, type MessageKey, type Translate } from '../../i18n';
import type { BoardView } from '../../layout/board';
import type { TilePatch } from '../../layout/edit';
import { canPhoto } from '../../layout/photos';
import { smartOf } from '../../layout/smart';
import { effectiveCols, effectiveRows, tileChoices, type TileChoices } from '../../layout/tiles';
import { LIMITS, ROOMS_ID, type TileIconFile, type TileLayout } from '../../layout/types';
import { NO_ROOM, roomsOf } from '../../rooms/rooms';
import { ruleText } from '../../smart/describe';
import { gesturesOf, type Gesture, type Gestures } from '../../smart/gestures';
import type { ScreenKind } from '../../smart/screens';
import { looksLikeAlarm } from '../../theme/css/fake-alarm';
import type { TemplateLibrary } from '../../templates/source';
import type { FilesContext, UiContext } from '../app/context';
import type { IconName } from '../icons/icons';
import { isLibraryIcon } from '../icons/library';
import { iconFor } from '../model/icon-for';
import { aboutIcon, whyNotIcon } from '../model/own-icon';
import type { PopupGroup } from '../model/popup-view';
import { hasList, limitRows, popupLabel, selfChoices, type TapList } from '../model/smart-settings';
import { saysReal } from '../model/tile-icon';
import { tileView } from '../model/tile-view';
import { sharedStyles } from '../parts/shared-styles';
import type { MhSheet } from '../parts/sheet';
import { sizeLabels } from '../screens/edit-menus';
import { tileSizes } from '../tiles/registry';
import { fileOf } from './block-props';
import { panelStyles } from './panel-styles';
import { pickFile } from './pick-file';
import { numbersOn, placesSection } from './places-row';
import { drawnBy, hasLook, HearsTemplates, type MhTileLook } from './tile-look';
import '../parts/button';
import '../parts/choice-group';
import '../parts/icon';
import '../parts/icon-picker';
import '../parts/note';
import '../parts/photo';
import '../parts/radio-list';
import '../parts/sheet';
import '../parts/switch';
import '../parts/text-field';
import './smart-parts';
import { guardKind, withRule, type MhGesturePart, type MhRulePicker, type SetGesture } from './smart-parts';

/** A multi-value tile shows this many values. */
const CELLS = 3;
const MAX_QUICK_ACTIONS = 3;
const NO_DETAIL = 'none';

/** The settings, or one of the lists that a choice in them opens as a second stand of the panel. */
type Stand = 'main' | 'icons' | 'look' | 'rule' | TapList | 'quick-action';
/** What stands in the place of the icon. */
type Face = 'icon' | 'photo' | 'file';
/** Those of them that come out of the files of the house. */
type FromFiles = 'photo' | 'icon';

/** What the app knows of the gestures on this tile. */
export interface GestureFacts {
  /** What a gesture on this tile can open as a pop-up: what is one too many is not the same for each. */
  popups(gesture: Gesture): readonly PopupGroup[];
  /** The name of what a pop-up shows, as the tile says it; null when it is gone. */
  popupName(target: PopupTarget): string | null;
}

/**
 * "Tegel instellen": the own name, the icon or a photo or an own icon in its place, what draws the tile, what it shows and
 * controls when there is something to choose, when and on which screens it is shown, what its gestures do, its colour at a
 * limit, its size, and removing it. Every choice is reported at once as `set-tile` { patch, typing }, where `typing` names a
 * field whose keystrokes are one step to undo. The icon library, a template with its devices, a condition, a flow, a place to
 * go to and a pop-up are chosen in a second stand of the panel, a photo and an own icon in the window with the files of the
 * house. How many decimals its numbers have is a choice for the whole house: `set-places` (`SetPlaces`). `template-edit` (`OpenTemplate`) opens a template in the editor.
 */
export class MhTilePanel extends LitElement {
  static override properties = {
    open: { type: Boolean },
    tile: { attribute: false },
    sectionName: { type: String },
    inPanel: { type: Boolean },
    onPage: { type: Boolean },
    device: { attribute: false },
    snapshot: { attribute: false },
    board: { attribute: false },
    boards: { attribute: false },
    popupGroups: { attribute: false },
    gestures: { attribute: false },
    now: { type: String },
    canStartFlows: { type: Boolean },
    flowsNote: { type: String },
    names: { attribute: false },
    files: { attribute: false },
    ownIcons: { type: Boolean },
    ctx: { attribute: false },
    library: { attribute: false },
    editor: { type: Boolean },
    t: { attribute: false },
    refused: { state: true },
    stand: { state: true },
    ruleIndex: { state: true },
    gesture: { state: true },
  };

  declare open: boolean;
  declare tile: TileLayout | null;
  declare sectionName: string;
  /** True when the tile fills a Panel dashboard: width and height controls do not apply. */
  declare inPanel: boolean;
  /** It stands on a page of a small panel, which is two places wide. */
  declare onPage: boolean;
  declare device: Device | undefined;
  /** All devices, flows and rooms, for a condition and for what a gesture does. */
  declare snapshot: HomeySnapshot | null;
  /** The open dashboard, so the list of devices can say what is on it. */
  declare board: BoardView | null;
  /** The dashboards a gesture can open, and the screen with the rooms when it is shown. */
  declare boards: readonly { id: string; name: string }[];
  /** What a tap on this tile can open as a pop-up. */
  declare popupGroups: readonly PopupGroup[];
  /** Without it only what a tap does can be chosen, not what holding and a double tap do. */
  declare gestures: GestureFacts | undefined;
  /** What this device is; without it nothing can be chosen of the screens the tile is on. */
  declare now: ScreenKind | undefined;
  /** Whether flows other than the buttons of the app's flow card can be started. */
  declare canStartFlows: boolean;
  /** Why no flow can be started, for when none can. */
  declare flowsNote: string;
  /** The names kept of devices and values, for a condition on one that is gone. */
  declare names: Readonly<Record<string, string>>;
  /** The files of the house, another object each time they change; without them there is only the icon. */
  declare files: FilesContext | undefined;
  /** The app draws an icon out of the files on a tile; without it that cannot be chosen. */
  declare ownIcons: boolean;
  /** What tiles are drawn with, and the devices to choose from for it; without templates in it nothing is said of them. */
  declare ctx: UiContext | undefined;
  /** The templates of the house; without them nothing is said of them either. */
  declare library: TemplateLibrary | undefined;
  /** There is an editor that `template-edit` opens. */
  declare editor: boolean;
  /** The texts, in the language of the app; Dutch until the app sets it. */
  declare t: Translate;
  /** The name of the file that was chosen last and may not lie on this tile, and why; null when there is none. */
  private declare refused: { name: string; why: MessageKey } | null;
  declare stand: Stand;
  /** The condition being changed; null for a new one. */
  declare ruleIndex: number | null;
  /** The gesture whose choices are shown. */
  declare gesture: Gesture;
  /** How often a condition was opened: each time the picker starts afresh. */
  private picks = 0;
  /** How far the settings were scrolled when another stand came in their place. */
  private settingsAt = 0;

  constructor() {
    super();
    this.open = false;
    this.tile = null;
    this.sectionName = '';
    this.inPanel = false;
    this.onPage = false;
    this.device = undefined;
    this.snapshot = null;
    this.board = null;
    this.boards = [];
    this.popupGroups = [];
    this.gestures = undefined;
    this.now = undefined;
    this.canStartFlows = true;
    this.flowsNote = '';
    this.names = {};
    this.files = undefined;
    this.ownIcons = false;
    this.ctx = undefined;
    this.library = undefined;
    this.editor = false;
    this.t = dutch;
    this.refused = null;
    this.stand = 'main';
    this.ruleIndex = null;
    this.gesture = 'tap';
    new HearsTemplates(this, () => (this.open ? this.library : undefined));
  }

  static override styles = [sharedStyles, panelStyles, css`
    .row > mh-icon { color: var(--c-on-surface-variant); --icon-size: var(--icon-l); }
    .photo { flex: none; position: relative; width: var(--sheet-icon-box); height: var(--sheet-icon-box); background: var(--c-surface-container-high); clip-path: var(--shape-circle); }
    .called { overflow-wrap: anywhere; }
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
    if (changed.get('stand') === 'main' && this.stand !== 'main') this.settingsAt = this.scroller?.scrollTop ?? 0;
    if (!changed.has('open') && !(changed.has('tile') && changed.get('tile')?.id !== this.tile?.id)) return;
    this.stand = 'main';
    this.gesture = 'tap';
    this.refused = null;
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has('stand') && this.scroller) this.scroller.scrollTop = 0;
  }

  private get scroller(): HTMLElement | null {
    return this.shadowRoot?.querySelector<MhSheet>('mh-sheet')?.scroller ?? null;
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

  /** Whether the tile says a real state, as a lock does: what stands for its icon tells nothing by itself then. */
  private get real(): boolean {
    return this.tile !== null && saysReal(this.tile.spec, this.device);
  }

  /** Asks for a photo or an icon for the place of the icon; `opener` had the focus and gets it back. */
  private async pickFor(kind: FromFiles, opener: string): Promise<void> {
    const id = this.tile?.id;
    this.refused = null;
    const ref = await pickFile(this, kind);
    // the window went on to another tile, or is gone
    if (!this.isConnected || !this.open || !this.tile || this.tile.id !== id) return;
    const file = ref === null ? undefined : fileOf(this.files, ref, kind);
    const why = !file ? null : kind === 'icon' ? whyNotIcon(file, this.real) : file.noTile ? 'tileSettings.photoOther' : null;
    if (why) this.refused = { name: file!.name, why };
    else if (ref !== null) this.set(kind === 'photo' ? { photo: ref } : { iconFile: { ...this.tile.iconFile, file: ref } });
    // when nothing came of it the choice goes back to what it was
    this.requestUpdate();
    await this.updateComplete;
    // once the other window is closed, which gives the focus back too
    requestAnimationFrame(() => {
      if (!this.open) return;
      this.shadowRoot?.querySelector<HTMLElement>(opener)?.focus();
      if (this.refused !== null) this.shadowRoot?.querySelector('[role="alert"]')?.scrollIntoView({ block: 'nearest' });
    });
  }

  private chooseFace(face: Face, tile: TileLayout): void {
    this.refused = null;
    if (face !== 'icon') void this.pickFor(face === 'photo' ? 'photo' : 'icon', '.face');
    // the icon that was chosen before is still there
    else this.set(tile.photo ? { photo: null } : { iconFile: null });
  }

  /** What has to be said of the photo of this tile; nothing while it is not known what the house has. */
  private aboutPhoto(ref: string, file: SeenFile | undefined): { icon: IconName; text: string }[] {
    const { t, files } = this;
    if (!file) return files!.source.why() === null ? [{ icon: 'info', text: t('backdrop.missing') }] : [];
    if (file.lost) return [{ icon: 'info', text: t(`files.lost.${file.lost}`) }];
    if (file.noTile) return [{ icon: 'warning', text: t('tileSettings.photoOther') }];
    return [
      ...(ALARMS.some((tokens) => looksLikeAlarm(file, tokens)) ? [{ icon: 'warning', text: t('tileSettings.photoAlarm') } as const] : []),
      // it is there, and still nothing finds it
      ...(files!.find(ref, 'photo') ? [] : [{ icon: 'info', text: t('backdrop.safe') } as const]),
    ];
  }

  /** The photo as the tile has it, or the icon that stands there while it is not to be seen. */
  private renderPhoto(ref: string, icon: IconName) {
    const { t } = this;
    const file = fileOf(this.files, ref, 'photo');
    const found = file && !file.noTile ? this.files!.find(ref, 'photo') : null;
    return html`<div class="row">${found ? html`<span class="photo"><mh-photo eager .src=${found.address('small')}></mh-photo></span>` : html`<mh-icon name=${icon}></mh-icon>`}
        <span class="label called">${file?.name ?? assetName(ref)}</span>
        <mh-button class="other" variant="tonal" small @click=${() => { void this.pickFor('photo', '.other'); }}>${t('backdrop.other')}</mh-button></div>
      ${this.aboutPhoto(ref, file).map((note) => html`<mh-note icon=${note.icon} role="status">${note.text}</mh-note>`)}`;
  }

  /** The own icon as the tile has it, or the icon that stands there while it is not to be seen, with how it is coloured. */
  private renderIconFile({ file: ref, colours: own }: TileIconFile, icon: IconName) {
    const { t, real } = this;
    const colours = own === true;
    const files = this.files!;
    const file = fileOf(files, ref, 'icon');
    const found = file && whyNotIcon(file, real) === null ? files.find(ref, 'icon') : null;
    const note = aboutIcon(files, ref, file, colours, real);
    return html`<div class="row"><mh-icon name=${icon} .file=${found ? { address: found.address('small'), colours: colours && !real } : null}></mh-icon>
        <span class="label called">${file?.name ?? assetName(ref)}</span>
        <mh-button class="other" variant="tonal" small @click=${() => { void this.pickFor('icon', '.other'); }}>${t('backdrop.other')}</mh-button></div>
      ${real ? html`<p class="help">${t('style.ownColoursNever')}</p>` : html`<div class="row"><span class="label">${t('style.ownColours')}<small>${t('style.ownColoursHelp')}</small></span>
        <mh-switch label=${t('style.ownColours')} .checked=${live(colours)}
          @change=${(e: CustomEvent<{ checked: boolean }>) => { e.stopPropagation(); this.set({ iconFile: { file: ref, ...(e.detail.checked ? { colours: true } : {}) } }); }}></mh-switch></div>`}
      ${note ? html`<mh-note icon=${note.icon} role="status">${t(note.text)}</mh-note>` : nothing}`;
  }

  /** What the tile is drawn with, or in the second stand all there is to choose of it. */
  private renderLook(tile: TileLayout, whole = false) {
    return hasLook(this.ctx, this.library, tile.spec) ? html`<mh-tile-look ?whole=${whole} ?editor=${this.editor} ?panel=${this.inPanel} .ctx=${this.ctx} .library=${this.library} .tile=${tile} .device=${this.device}
      @pick-look=${(e: Event) => { e.stopPropagation(); this.stand = 'look'; }}></mh-tile-look>` : nothing;
  }

  private renderIconRow(icon: IconName, own: boolean) {
    const { t } = this;
    return html`<div class="row"><mh-icon name=${icon}></mh-icon>
      <span class="label">${t(own ? 'tileSettings.iconOwn' : 'tileSettings.iconAuto')}<small>${t(own ? 'tileSettings.iconOwnHint' : 'tileSettings.iconAutoHint')}</small></span>
      <mh-button variant="tonal" small @click=${() => { this.stand = 'icons'; }}>${t('tileSettings.change')}</mh-button></div>`;
  }

  /** The icon, or in a house with files the choice of what stands in its place; its row says what that is now. */
  private renderIcon(tile: TileLayout, icon: IconName, chosen: boolean) {
    const { t, files } = this;
    const title = t('tileSettings.icon');
    const template = this.library ? drawnBy(this.ctx, tile, this.device, this.inPanel) : null;
    const hint = template === null ? nothing : html`<p class="help">${t('tileSettings.look.icon', { name: template })}</p>`;
    if (!files || files.source.where === 'none' || !canPhoto(tile.spec)) return html`<section><h3>${title}</h3>${this.renderIconRow(icon, chosen)}${hint}</section>`;
    const faces: { id: Face; label: string }[] = [
      { id: 'icon', label: t('tileSettings.faceIcon') }, { id: 'photo', label: t('tileSettings.facePhoto') },
      ...(this.ownIcons ? [{ id: 'file', label: t('tileSettings.faceFile') } as const] : []),
    ];
    const own = this.ownIcons ? tile.iconFile : undefined;
    const face: Face = tile.photo ? 'photo' : own ? 'file' : 'icon';
    return html`<section><h3>${title}</h3><div class="rows">
      <mh-choice-group class="face" label=${t('tileSettings.face')} .options=${faces} .value=${live(face)}
        @change=${(e: CustomEvent<{ value: Face }>) => { e.stopPropagation(); this.chooseFace(e.detail.value, tile); }}></mh-choice-group>
      ${tile.photo ? this.renderPhoto(tile.photo, icon) : own ? this.renderIconFile(own, icon) : this.renderIconRow(icon, chosen)}
      ${this.refused === null ? nothing : html`<mh-note icon="warning" role="alert"><b>${this.refused.name}</b> ${t(this.refused.why)}</mh-note>`}
    </div>${hint}</section>`;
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
    const most = this.onPage ? 2 : 4;
    const cols = Math.min(most, effectiveCols(kind, tile.size, tile.cols));
    const rows = effectiveRows(tile.rows);
    const [, wideLabel] = sizeLabels(kind);
    const wideNote = !singleAllowed ? t('tileSettings.multiWide')
      : kind === 'light' || HOUSE_KINDS.some((house) => house === kind) ? t(wideLabel) : '';
    const widthTitle = t('tileSettings.width');
    const heightTitle = t('tileSettings.height');
    return html`<section><h3>${widthTitle}</h3>
      <mh-choice-group label=${widthTitle} .value=${live(String(cols))} .options=${([1, 2, 3, 4] as const).filter((n) => n <= most).map((n) => ({
        id: String(n), label: String(n), ...(n === 1 && !singleAllowed ? { disabled: true } : {}),
      }))} @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.set({ cols: Number(e.detail.value) as TileCols }); }}></mh-choice-group>
      ${wideNote ? html`<p class="help">${wideNote}</p>` : nothing}</section>
      <section><h3>${heightTitle}</h3>
      <mh-choice-group label=${heightTitle} .value=${live(String(rows))} .options=${[
        { id: '1', label: t('edit.tile.rows1') },
        { id: '2', label: t('edit.tile.rows2') },
        { id: '3', label: t('edit.tile.rows3') },
      ]} @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.set({ rows: Number(e.detail.value) as TileRows }); }}></mh-choice-group></section>`;
  }

  /** The flows a gesture can start: the buttons of the app's flow card always, the rest with the right to. */
  private startable() {
    return this.snapshot ? offeredFlows(this.snapshot).filter((flow) => isButton(flow.id) || this.canStartFlows) : [];
  }

  /** The rooms a gesture can open, when the screen with the rooms is shown. */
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

  /**
   * Back to the settings, where they were scrolled to; out of a list for a gesture with the focus on the choice that opened
   * it, so the arrow keys go on from there, and with what was chosen in sight.
   */
  private async toMain(): Promise<void> {
    const from = this.stand;
    if (from === 'main') return;
    this.stand = 'main';
    await this.updateComplete;
    // the window takes the focus itself when it shows something else
    await this.shadowRoot?.querySelector<MhSheet>('mh-sheet')?.updateComplete;
    const list = hasList(from) ? { id: from, part: this.shadowRoot?.querySelector<MhGesturePart>('mh-gesture-part') } : null;
    await list?.part?.focusOn(list.id);
    // before this is shown, but once every part of it is drawn: until then it is not as long as it was
    requestAnimationFrame(() => {
      if (!this.isConnected || this.stand !== 'main' || !this.scroller) return;
      this.scroller.scrollTop = this.settingsAt;
      list?.part?.show(list.id);
    });
  }

  private setGesture({ gesture, action }: SetGesture): void {
    this.set(gesture === 'tap' ? { tap: action } : gesture === 'hold' ? { hold: action } : { double: action });
    void this.toMain();
  }

  private renderShow(tile: TileLayout, spec: DeviceTileSpec) {
    const rules = tile.show ?? [];
    const devices = this.snapshot?.devices ?? {};
    return html`<mh-show-rules .t=${this.t} .rules=${rules} .texts=${rules.map((rule) => ruleText(rule, this.t, devices, this.names, spec.deviceId))}
      @set-show=${(e: CustomEvent<{ show: ShowRule[] | null }>) => { e.stopPropagation(); this.setShow(e.detail.show); }}
      @pick-rule=${(e: CustomEvent<{ index: number | null }>) => { e.stopPropagation(); this.openRule(e.detail.index); }}></mh-show-rules>`;
  }

  private renderScreens(tile: TileLayout) {
    return this.now ? html`<mh-screens-part .t=${this.t} .screens=${tile.screens} now=${this.now}
      @set-screens=${(e: CustomEvent<{ screens: ScreenKind[] | null }>) => { e.stopPropagation(); this.set({ screens: e.detail.screens }); }}></mh-screens-part>` : nothing;
  }

  /** What a gesture on this tile can open as a pop-up. */
  private groups(gesture: Gesture): readonly PopupGroup[] {
    return this.gestures?.popups(gesture) ?? this.popupGroups;
  }

  /**
   * What the gestures do, whatever is with the device at the moment: on a red tile every gesture with a choice of its own
   * opens the window, and on one that cannot be reached they all do.
   */
  private gesturesNow(tile: TileLayout, spec: DeviceTileSpec): Gestures {
    const { device, snapshot } = this;
    const view = tileView(spec, device && { ...device, available: true }, this.t);
    return gesturesOf({ ...spec, ...smartOf(tile, spec) }, view.state === 'danger' ? { ...view, state: 'neutral' } : view, device, {
      boards: this.boards, flows: snapshot?.flows ?? [], zones: Object.fromEntries(Object.values(snapshot?.zones ?? {}).map((zone) => [zone.id, zone.name])),
      popup: (target) => this.gestures?.popupName(target) ?? null,
    });
  }

  private renderGestures(tile: TileLayout, spec: DeviceTileSpec) {
    // what cannot be chosen yet is not shown either
    const gesture = this.gestures ? this.gesture : 'tap';
    const action = tile[gesture];
    const flows = this.snapshot?.flows ?? [];
    const boardName = (id: string) => this.boards.find((board) => board.id === id)?.name ?? null;
    const zones = this.snapshot?.zones ?? {};
    const placeName = !action ? null : action.do === 'board' ? boardName(action.boardId) : action.do === 'rooms' ? boardName(ROOMS_ID)
      : action.do === 'room' ? (boardName(ROOMS_ID) !== null && Object.hasOwn(zones, action.zoneId) ? zones[action.zoneId]!.name : null) : null;
    const flow = action?.do === 'flow' ? flows.find(({ id }) => id === action.flowId) : undefined;
    const flowName = flow ? flow.name.trim() || this.t('flows.unnamed') : null;
    const popupName = action?.do === 'popup' ? popupLabel(action, this.groups(gesture), zones, this.t) : null;
    return html`<mh-gesture-part .t=${this.t} ?tapOnly=${!this.gestures} gesture=${gesture} .gestures=${this.gesturesNow(tile, spec)} .actions=${{ tap: tile.tap, hold: tile.hold, double: tile.double }}
      .guard=${guardKind(this.device)} .canFlows=${this.startable().length > 0} flowsNote=${this.flowsNote} .flowName=${flowName} .placeName=${placeName} .popupName=${popupName}
      @show-gesture=${(e: CustomEvent<{ gesture: Gesture }>) => { e.stopPropagation(); this.gesture = e.detail.gesture; }}
      @set-gesture=${(e: CustomEvent<SetGesture>) => { e.stopPropagation(); this.setGesture(e.detail); }}
      @pick-gesture=${(e: CustomEvent<{ gesture: Gesture; what: TapList }>) => { e.stopPropagation(); this.gesture = e.detail.gesture; this.stand = e.detail.what; }}></mh-gesture-part>`;
  }

  private renderLimits(tile: TileLayout, spec: DeviceTileSpec) {
    const rows = limitRows(spec, this.device, this.t);
    if (rows.length === 0) return nothing;
    return keyed(tile.id, html`<mh-limit-part .t=${this.t} .rows=${rows} .limits=${tile.limits}
      @set-limits=${(e: CustomEvent<{ limits: Limits | null; field: string }>) => { e.stopPropagation(); this.set({ limits: e.detail.limits }, `limit:${e.detail.field}`); }}></mh-limit-part>`);
  }

  /** A second stand: the icon library, what draws the tile, a condition, a flow, a place to go to or a pop-up. */
  private renderStand(tile: TileLayout, spec: DeviceTileSpec, automatic: IconName) {
    const { t } = this;
    const choose = (e: CustomEvent<{ tap: TapAction }>) => { e.stopPropagation(); this.setGesture({ gesture: this.gesture, action: e.detail.tap }); };
    switch (this.stand) {
      case 'icons': return html`<mh-icon-picker .t=${t} .value=${tile.icon} .auto=${automatic}
        @change=${(e: CustomEvent<{ icon: string | null }>) => { e.stopPropagation(); this.set({ icon: e.detail.icon }); }}></mh-icon-picker>`;
      case 'look': return this.renderLook(tile, true);
      case 'rule': {
        const rules = tile.show ?? [];
        const index = this.ruleIndex !== null && this.ruleIndex < rules.length ? this.ruleIndex : null;
        return keyed(this.picks, html`<mh-rule-picker .t=${t} .snapshot=${this.snapshot} .board=${this.board} .rule=${index === null ? null : rules[index]}
          .own=${{ deviceId: spec.deviceId, choices: selfChoices({ ...spec, ...(tile.limits ? { limits: tile.limits } : {}) }) }}
          @rule=${(e: CustomEvent<{ rule: ShowRule }>) => {
            e.stopPropagation();
            this.setShow(withRule(rules, index, e.detail.rule));
            void this.toMain();
          }}></mh-rule-picker>`);
      }
      case 'flow': return html`<mh-flow-picker .t=${t} .flows=${this.startable()} @choose-tap=${choose}></mh-flow-picker>`;
      case 'place': return html`<mh-place-picker .t=${t} .boards=${this.boards} .rooms=${this.rooms()} @choose-tap=${choose}></mh-place-picker>`;
      case 'popup': return html`<mh-popup-picker .t=${t} .groups=${this.groups(this.gesture)} @choose-tap=${choose}></mh-popup-picker>`;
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
      void this.toMain();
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
    return html`${this.renderName(tile, deviceName)}${this.renderIcon(tile, own ?? automatic, own !== null)}${this.renderLook(tile)}
      ${this.device ? html`${this.renderChoices(spec, tileChoices(spec, this.device))}${placesSection(this, spec.deviceId, numbersOn(spec, this.device), t)}` : nothing}
      ${spec.kind === 'sensor' ? html`<section><h3>${t('chart.history')}</h3><div class="row"><span class="grow">${t('tileSettings.trend')}</span>
        <mh-switch label=${t('tileSettings.trend')} .checked=${spec.trend === true}
          @change=${(e: CustomEvent<{ checked: boolean }>) => { e.stopPropagation(); this.setSpec({ ...spec, trend: e.detail.checked }); }}></mh-switch></div></section>` : nothing}
      ${this.renderShow(tile, spec)}${this.renderScreens(tile)}${this.renderGestures(tile, spec)}${this.renderLimits(tile, spec)}
      ${this.renderSize(tile)}
      <section><mh-button variant="danger" @click=${() => this.emit('remove')}><mh-icon name="delete"></mh-icon>${t('tileSettings.remove')}</mh-button></section>`;
  }

  private heading(name: string): string {
    const { t } = this;
    switch (this.stand) {
      case 'icons': return t('tileSettings.iconTitle');
      case 'look': return t('tileSettings.look');
      case 'rule': return t(this.ruleIndex === null ? 'smart.pick.title' : 'smart.pick.changeTitle');
      case 'flow': return t('smart.tap.flowTitle');
      case 'place': return t('smart.tap.placeTitle');
      case 'popup': return t('smart.tap.popupTitle');
      case 'quick-action': return t('camera.quickActions.add');
      default: return name;
    }
  }

  private back(): void {
    if (this.stand === 'rule' && this.shadowRoot?.querySelector<MhRulePicker>('mh-rule-picker')?.back()) return;
    if (this.stand === 'look' && this.shadowRoot?.querySelector<MhTileLook>('mh-tile-look')?.back()) return;
    void this.toMain();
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
