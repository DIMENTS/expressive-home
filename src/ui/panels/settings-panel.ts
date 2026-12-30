import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { live } from 'lit/directives/live.js';
import type { Grouping } from '../../dashboard/types';
import { assetName } from '../../files/resolve';
import type { Feature } from '../../homey/permissions';
import { t as dutch, type Language, type Translate } from '../../i18n';
import type { RoomPhoto } from '../../layout/types';
import type { DashboardStatus, FilesContext } from '../app/context';
import type { IconName } from '../icons/icons';
import { photoFile } from '../model/photo-file';
import type { DeviceKind } from '../../served/pair-link';
import { defaultWall, type WallSettings } from '../../wall/settings';
import type { OwnLookup } from '../../widgets/catalog';
import type { StoreClient, StoreInfo } from '../../widgets/stores';
import { sharedStyles } from '../parts/shared-styles';
import { resultListStyles } from '../parts/result-list';
import { panelStyles } from './panel-styles';
import { standsOn, storeName } from './stores-section';
import './sync-section';
import type { AwayState } from './sync-section';
import '../parts/button';
import type { MhButton } from '../parts/button';
import '../parts/choice-group';
import '../parts/dialog';
import '../parts/file-thumb';
import '../parts/fold-row';
import '../parts/icon';
import '../parts/radio-list';
import '../parts/sheet';
import '../parts/switch';

/** A room of the house. `card`: it stands on the screen with the rooms, which one without devices does not. */
export interface SettingsRoom { id: string; name: string; card: boolean }

/** What kind of screen this is: what somebody chose (null: nobody did), what it looks like, and whether it is set up as a wall tablet, which goes before both. */
export interface ThisScreen { chosen: DeviceKind | null; guess: DeviceKind; wall: boolean }

/** The kinds somebody can choose from, as they are shown; a wall tablet is set up in its own window. */
const KINDS: readonly DeviceKind[] = ['phone', 'tablet', 'laptop'];

/** A layout of any size we allow stays far below this; a bigger file is not read at all. */
const MAX_FILE_BYTES = 5_000_000;

const RIGHTS: { feature: Feature; label: 'settings.rights.view' | 'settings.rights.control' | 'settings.rights.flows'; missing: 'settings.rights.viewMissing' | 'settings.rights.controlMissing' | 'settings.rights.flowsMissing' }[] = [
  { feature: 'readDevices', label: 'settings.rights.view', missing: 'settings.rights.viewMissing' },
  { feature: 'controlDevices', label: 'settings.rights.control', missing: 'settings.rights.controlMissing' },
  { feature: 'startFlows', label: 'settings.rights.flows', missing: 'settings.rights.flowsMissing' },
];

/**
 * The settings: how the dashboard is connected, what the key may do, the layout (save it as a
 * file: `export`, with { plans } in a house that has them, load one: `import` { name, text }, the Overzicht back to automatic: `reset`), what counts for this device
 * only (a wall tablet: `open-wall`, what kind of screen it is: `screen-kind` { kind }, null to go by what it looks like, swiping
 * between dashboards on a phone: `swipe-change` { on }, drawing sparingly: `calm` { on }, colours that follow something:
 * `live-change` { on }), for the whole house in which half of the world its seasons are (`south-change` { on }), the versions, and "Verbinding verbreken", which asks first (`disconnect` only after the confirmation). The example hub has
 * its own settings with the way to connect your own hub (`leave-demo`). As soon as a widget keeps something, that stands there
 * too, and can be taken away after a question. Where own widgets can only be read there is a way to them: `open-own-widgets`.
 */
export class MhSettingsPanel extends LitElement {
  static override properties = {
    t: { attribute: false },
    language: { attribute: false },
    open: { type: Boolean },
    status: { attribute: false },
    missing: { attribute: false },
    softwareVersion: { attribute: false },
    appVersion: { type: String },
    confirming: { state: true },
    boards: { attribute: false },
    startBoard: { attribute: false },
    hangs: { type: Boolean },
    wall: { attribute: false },
    phone: { type: Boolean },
    swipe: { attribute: false },
    calm: { attribute: false },
    screen: { attribute: false },
    live: { attribute: false },
    south: { attribute: false },
    plans: { attribute: false },
    withPlans: { state: true },
    hasRooms: { type: Boolean },
    grouping: { type: String },
    roomsShown: { type: Boolean },
    roomsOpen: { type: String },
    rooms: { attribute: false },
    roomPhotos: { attribute: false },
    files: { attribute: false },
    overviewAutomatic: { type: Boolean },
    away: { attribute: false },
    pairAway: { attribute: false },
    stores: { attribute: false },
    ownWidgetName: { attribute: false },
    infos: { state: true },
    removing: { state: true },
    readsWidgets: { type: Boolean },
  };

  /** The texts, in the language of the app; Dutch until the app sets it. */

  declare t: Translate;
  /** The Overzicht is not an own layout: there is nothing to reset. */
  declare overviewAutomatic: boolean;
  /** A page with a key: where it stands with the app on its hub; null where that does not count. */
  declare away: AwayState | null;
  declare pairAway: ((code: string, name: string) => Promise<string>) | null;
  /** The dashboards, for the one this device starts with (null: the first in the bar); `hidden` is one outside it. */
  declare boards: { id: string; name: string; hidden?: true }[];
  declare startBoard: string | null;
  /** This device is a small panel on the wall: it has a rest screen, however narrow it is. */
  declare hangs: boolean;
  /** What is set up on this device for a wall tablet; a phone is none. */
  declare wall: WallSettings;
  /** The window is as narrow as a phone. */
  declare phone: boolean;
  /** Whether a finger that goes across changes the dashboard on this phone; null on what is no phone. */
  declare swipe: boolean | null;
  /** Whether this device draws sparingly, and whether that would help it with the theme it shows. */
  declare calm: { on: boolean; suggest: boolean };
  /** What kind of screen this is; without it nothing is asked about that. */
  declare screen: ThisScreen | undefined;
  /** Whether colours that follow the sky or a lamp do so on this device; without it nothing is asked about that. */
  declare live: boolean | undefined;
  /** Whether the seasons of this house are those of the southern half of the world; without it nothing is asked about that. */
  declare south: boolean | undefined;
  /** The saved language choice; null is automatic. */
  declare language: Language | null;

  /** There are rooms to speak of. */
  declare hasRooms: boolean;
  declare grouping: Grouping;
  declare roomsShown: boolean;
  /** How a room opens from the screen with the rooms; `rooms-open` { as } asks for another way. */
  declare roomsOpen: 'page' | 'popup';
  /** The rooms there are; `card`: it stands on the screen with the rooms. Null while the hub did not tell. */
  declare rooms: readonly SettingsRoom[] | null;
  /** The photos of the rooms, by the id of the room: `room-photo` { roomId } asks for the window of one, `room-photo-remove` { roomId } takes one away. */
  declare roomPhotos: Readonly<Record<string, RoomPhoto>> | undefined;
  /** The files of the house; without them there are no photos to choose. */
  declare files: FilesContext | undefined;
  declare open: boolean;
  declare status: DashboardStatus;
  /** Whether there is a floor plan in the house: then `export` says with { plans } whether they go along in the file. */
  declare plans: boolean | undefined;
  /** Asked anew each time: who gets the file sees how the house is laid out. */
  private declare withPlans: boolean;
  declare missing: Feature[];
  declare softwareVersion: string | null;
  declare appVersion: string;
  /** A question is open: about disconnecting, or about a store. */
  declare confirming: boolean;

  /** There are own widgets, and this screen can only read what they are made of: they are nowhere else then. */
  declare readsWidgets: boolean;
  /** What widgets keep; null where nothing can be kept. */
  declare stores: Pick<StoreClient, 'infos' | 'manage'> | null;
  /** The name of an own widget, for what it keeps. */
  declare ownWidgetName: OwnLookup;
  declare infos: readonly StoreInfo[];
  /** The store that the open question is about. */
  declare removing: { info: StoreInfo; answer: (yes: boolean) => void } | null;
  /** What the last question was about: it is still read while that fades. */
  private asked: StoreInfo | null = null;
  private stopStores: (() => void) | null = null;

  constructor() {
    super();
    this.t = dutch;
    this.away = null;
    this.pairAway = null;
    this.language = null;
    this.open = false;
    this.status = { route: null, canControl: true, canStartFlows: true, demo: false };
    this.missing = [];
    this.softwareVersion = null;
    this.appVersion = '';
    this.confirming = false;
    this.overviewAutomatic = false;
    this.hasRooms = false;
    this.grouping = 'type';
    this.roomsShown = true;
    this.roomsOpen = 'page';
    this.rooms = null;
    this.roomPhotos = undefined;
    this.files = undefined;
    this.boards = [];
    this.startBoard = null;
    this.hangs = false;
    this.wall = defaultWall();
    this.phone = false;
    this.swipe = null;
    this.calm = { on: false, suggest: false };
    this.screen = undefined;
    this.live = undefined;
    this.south = undefined;
    this.readsWidgets = false;
    this.plans = undefined;
    this.withPlans = true;
    this.stores = null;
    this.ownWidgetName = () => undefined;
    this.infos = [];
    this.removing = null;
  }

  static override styles = [sharedStyles, panelStyles, resultListStyles, css`
    .row > mh-icon { color: var(--c-on-surface-variant); --icon-size: var(--icon-l); }
    .help { margin: var(--space-4) 0 0 var(--space-16); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    .label .suggest { margin-top: var(--space-4); color: var(--c-on-surface); }
    .rooms { display: grid; margin: 0; padding: 0; list-style: none; }
    .room { all: unset; width: 100%; cursor: pointer; border-radius: var(--shape-sm); --icon-size: var(--icon-m); }
    .room, .gone { box-sizing: border-box; display: flex; align-items: center; gap: var(--space-12); min-height: var(--sheet-row-height); }
    .room:hover { background: color-mix(in srgb, currentColor var(--state-hover), transparent); }
    .room:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: calc(-1 * var(--focus-width)); }
    .room > mh-icon { flex: none; color: var(--c-on-surface-variant); }
    .thumb {
      flex: none; display: grid; width: var(--sheet-icon-box); height: var(--sheet-icon-box); overflow: hidden; border-radius: var(--shape-sm);
      background: var(--c-surface-container-high); color: var(--c-on-surface-variant); --files-specimen-size: var(--icon-m); --icon-size: var(--icon-m);
    }
    .thumb > mh-icon { place-self: center; }
    .rooms .label { overflow-wrap: anywhere; }
  `];

  /** The dashboard this device starts with; nothing to choose with one, nor on the example hub. */
  private renderStartBoard() {
    if (this.boards.length < 2 || this.status.demo) return nothing;
    const { t } = this;
    const value = this.boards.some((board) => board.id === this.startBoard) ? this.startBoard : (this.boards.find((board) => !board.hidden) ?? this.boards[0]!).id;
    return html`<section><h3>${t('settings.startBoard')}</h3>
      <div class="row stack"><mh-radio-list label=${t('settings.startBoard')} .options=${this.boards.map((board) => ({ id: board.id, label: board.name }))} .value=${value}
        @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.dispatchEvent(new CustomEvent('start-board', { detail: { id: e.detail.value }, bubbles: true, composed: true })); }}></mh-radio-list></div>
      <p class="help">${t('settings.startBoardHelp')}</p></section>`;
  }

  /** Whether this device is a wall tablet; not in a window as narrow as a phone. */
  private renderWall() {
    if (this.phone && !this.hangs) return nothing;
    const { t, wall } = this;
    const summary = !wall.on ? t('settings.wallOff') : wall.after === 1 ? t('settings.wallOne') : t('settings.wallAfter', { n: wall.after });
    return html`<div class="row"><mh-icon name="tablet"></mh-icon><span class="label">${t('settings.wall')}<small>${summary}</small></span>
      <mh-button variant="tonal" small @click=${() => this.emit('open-wall')}>${t('settings.wallAction')}</mh-button></div>`;
  }

  private renderSwipe() {
    const { t, swipe } = this;
    if (swipe === null) return nothing;
    const change = (e: CustomEvent<{ checked: boolean }>) => {
      e.stopPropagation();
      this.dispatchEvent(new CustomEvent('swipe-change', { detail: { on: e.detail.checked }, bubbles: true, composed: true }));
    };
    return html`<div class="row"><mh-icon name="swipe"></mh-icon><span class="label">${t('settings.swipe')}<small>${t('settings.swipeHelp')}</small></span>
      <mh-switch label=${t('settings.swipe')} .checked=${swipe} @change=${change}></mh-switch></div>`;
  }

  private renderCalm() {
    const { t, calm } = this;
    const change = (e: CustomEvent<{ checked: boolean }>) => {
      e.stopPropagation();
      this.dispatchEvent(new CustomEvent('calm', { detail: { on: e.detail.checked }, bubbles: true, composed: true }));
    };
    return html`<div class="row"><mh-icon name="eco"></mh-icon><span class="label">${t('calm.title')}<small>${t('calm.help')}</small>${calm.suggest ? html`<small class="suggest">${t('calm.suggest')}</small>` : nothing}</span>
      <mh-switch label=${t('calm.title')} .checked=${calm.on} @change=${change}></mh-switch></div>`;
  }

  /** What kind of screen this is, for what is shown on some only and for swiping. */
  private renderScreen() {
    const { t, screen } = this;
    if (!screen) return nothing;
    if (screen.wall) return html`<div class="row"><mh-icon name="devices"></mh-icon><span class="label">${t('settings.screen')}<small>${t('settings.screenWall')}</small></span></div>`;
    const options = [{ id: 'auto', label: t(`settings.screenAuto.${screen.guess}`) }, ...KINDS.map((kind) => ({ id: kind, label: t(`screens.${kind}`) }))];
    const change = (e: CustomEvent<{ value: string }>) => {
      e.stopPropagation();
      const kind = KINDS.find((one) => one === e.detail.value) ?? null;
      this.dispatchEvent(new CustomEvent('screen-kind', { detail: { kind }, bubbles: true, composed: true }));
    };
    return html`<div class="row stack"><span class="label">${t('settings.screen')}<small>${t('settings.screenHelp')}</small></span>
      <mh-radio-list label=${t('settings.screen')} .options=${options} .value=${screen.chosen ?? 'auto'} @change=${change}></mh-radio-list></div>`;
  }

  /** Whether colours that follow something do so here. */
  private renderLive() {
    const { t, live } = this;
    if (live === undefined) return nothing;
    const change = (e: CustomEvent<{ checked: boolean }>) => {
      e.stopPropagation();
      this.dispatchEvent(new CustomEvent('live-change', { detail: { on: e.detail.checked }, bubbles: true, composed: true }));
    };
    return html`<div class="row"><mh-icon name="wb_twilight"></mh-icon><span class="label">${t('settings.live')}<small>${t('settings.liveHelp')}</small></span>
      <mh-switch label=${t('settings.live')} .checked=${live} @change=${change}></mh-switch></div>`;
  }

  /** What a theme has to know of this house, and never brings along itself. */
  private renderTheme() {
    const { t, south } = this;
    if (south === undefined || this.status.canArrange === false) return nothing;
    const change = (e: CustomEvent<{ checked: boolean }>) => {
      e.stopPropagation();
      this.dispatchEvent(new CustomEvent('south-change', { detail: { on: e.detail.checked }, bubbles: true, composed: true }));
    };
    return html`<section><h3>${t('theme.title')}</h3><div class="rows"><div class="row"><mh-icon name="explore"></mh-icon><span class="label">${t('live.south')}<small>${t('live.southHelp')}</small></span>
      <mh-switch label=${t('live.south')} .checked=${south} @change=${change}></mh-switch></div></div></section>`;
  }

  /** What counts for this device only: a row for each thing there is to choose on it. */
  private renderDevice() {
    const rows = [this.renderWall(), this.renderScreen(), this.renderSwipe(), this.renderCalm(), this.renderLive()];
    return html`<section><h3>${this.t('settings.device')}</h3><div class="rows">${rows}</div></section>`;
  }

  /** The own widgets, for a screen on which nothing can be added. */
  private renderWidgets() {
    if (!this.readsWidgets) return nothing;
    const { t } = this;
    return html`<section><h3>${t('add.widgets')}</h3><div class="rows"><div class="row"><mh-icon name="widgets"></mh-icon><span class="label">${t('ownWidgets.title')}<small>${t('settings.ownWidgets')}</small></span>
      <mh-button variant="tonal" small @click=${() => this.emit('open-own-widgets')}>${t('ownWidgets.seeCode')}</mh-button></div></div></section>`;
  }

  // ----- what widgets keep -----

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('open') || changed.has('stores')) this.followStores();
    if (changed.has('open') && this.open) this.withPlans = true;
    const { removing } = this;
    // nobody can answer any more, or there is nothing left to answer about
    if (removing && (!this.open || !this.infos.some(({ id }) => id === removing.info.id))) this.answer(false);
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (!this.takenAway || !changed.has('roomPhotos')) return;
    this.takenAway = false;
    void this.focusAfter();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stopStores?.();
    this.stopStores = null;
  }

  /** Reads what widgets keep when the settings open, and goes on hearing about it until they close. */
  private followStores(): void {
    this.stopStores?.();
    this.stopStores = null;
    const infos = this.stores?.infos;
    const read = (): void => { this.infos = infos?.get() ?? []; };
    read();
    if (!this.open || !infos) return;
    this.stopStores = infos.listen(read);
    infos.refresh();
  }

  private readonly askRemoval = (info: StoreInfo): Promise<boolean> => new Promise((answer) => {
    this.asked = info;
    this.removing = { info, answer };
    this.confirming = true;
  });

  private answer(yes: boolean): void {
    this.removing?.answer(yes);
    this.removing = null;
    this.confirming = false;
  }

  /** Where the stores of this page are kept. */
  private storesWhere(): 'home' | 'away' | 'here' {
    return this.status.served ? 'home' : this.away?.paired && !this.status.demo ? 'away' : 'here';
  }

  private renderStores() {
    if (this.infos.length === 0 || !this.stores) return nothing;
    const where = this.storesWhere();
    return html`<mh-stores-section .t=${this.t} .infos=${this.infos} where=${where} ?may=${where === 'here' || (where === 'home' && this.status.canArrange !== false)}
      .nameOf=${this.ownWidgetName} .ask=${this.askRemoval} .manage=${this.stores.manage}></mh-stores-section>`;
  }

  private renderRemoval() {
    if (this.infos.length === 0) return nothing;
    const { t, asked } = this;
    const heading = asked ? t('stores.removeTitle', { name: storeName(asked, t, this.ownWidgetName) }) : '';
    const text = asked ? `${standsOn(asked, t)}. ${t(this.storesWhere() === 'here' ? 'stores.removeHere' : 'stores.removeText')}` : '';
    return html`<mh-dialog ?open=${this.removing !== null} heading=${heading} @cancel=${() => this.answer(false)}>${text}
      <mh-button slot="actions" variant="text" data-autofocus @click=${() => this.answer(false)}>${t('settings.confirm.cancel')}</mh-button>
      <mh-button slot="actions" @click=${() => this.answer(true)}>${t('stores.remove')}</mh-button>
    </mh-dialog>`;
  }

  private emit(type: 'disconnect' | 'leave-demo' | 'close' | 'export' | 'reset' | 'import' | 'open-wall' | 'open-own-widgets', detail?: { name: string; text: string } | { plans: boolean }): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  private renderConnection() {
    if (this.status.demo) {
      return html`<section><h3>${this.t('settings.connection')}</h3><div class="rows">
        <div class="row"><mh-icon name="science"></mh-icon><span class="label">${this.t('settings.demo')}<small>${this.t('settings.demoHelp')}</small></span></div>
        <mh-button block @click=${() => this.emit('leave-demo')}>${this.t('settings.connectOwn')}</mh-button>
      </div></section>`;
    }
    const { t } = this;
    if (this.status.served) {
      const away = this.status.route === null;
      return html`<section><h3>${t('settings.connection')}</h3><div class="rows">
        <div class="row"><mh-icon name=${away ? 'cloud_off' : 'home'}></mh-icon><span class="label">${t(away ? 'settings.none' : 'settings.served')}<small>${t(this.status.canArrange === false ? 'settings.servedUse' : 'settings.servedEdit')}</small></span></div>
      </div></section>`;
    }
    const route = this.status.route;
    const [icon, label] = route === 'local' ? ['home', this.t('settings.local')] as const
      : route === 'cloud' ? ['cloud', this.t('settings.cloud')] as const : ['cloud_off', this.t('settings.none')] as const;
    return html`<section><h3>${this.t('settings.connection')}</h3><div class="rows">
      <div class="row"><mh-icon name=${icon}></mh-icon><span class="label">${label}<small>${this.t('settings.routeHelp')}</small></span></div>
    </div></section>`;
  }

  private renderRights() {
    if (this.status.demo || this.status.served) return nothing;
    return html`<section><h3>${this.t('settings.rights')}</h3><ul class="results">${RIGHTS.map((right) => {
      const missing = this.missing.includes(right.feature);
      return html`<li class=${missing ? 'missing' : ''}><mh-icon name=${missing ? 'cancel' : 'check_circle'} filled></mh-icon>
        <div><b>${this.t(right.label)}</b>${missing ? this.t(right.missing) : nothing}</div></li>`;
    })}</ul></section>`;
  }

  /** Automatic, Dutch or English; the two names always in their own language. */
  private renderLanguage() {
    const options = [
      { id: 'auto', label: this.t('settings.language.auto') },
      { id: 'nl', label: this.t('settings.language.nl'), lang: 'nl' },
      { id: 'en', label: this.t('settings.language.en'), lang: 'en' },
    ];
    const change = (e: CustomEvent<{ value: string }>) => {
      e.stopPropagation();
      const choice = e.detail.value === 'nl' || e.detail.value === 'en' ? e.detail.value : null;
      this.dispatchEvent(new CustomEvent('language', { detail: { choice }, bubbles: true, composed: true }));
    };
    return html`<section><h3>${this.t('settings.language')}</h3>
      <mh-choice-group label=${this.t('settings.language')} .options=${options} .value=${live(this.language ?? 'auto')} @change=${change}></mh-choice-group>
      <p class="help">${this.t('settings.language.help')}</p></section>`;
  }

  /** Reads the chosen file; one that cannot be read, or is far too big, is reported without its text. */
  private onFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const report = (text: string): void => this.emit('import', { name: file.name, text });
    if (file.size > MAX_FILE_BYTES) {
      report('');
    } else {
      const reader = new FileReader();
      reader.onload = () => report(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => report('');
      reader.readAsText(file);
    }
    // the same file can be chosen again
    input.value = '';
  }

  private layoutRow(icon: IconName, label: string, text: string, action: string, act: () => void, disabled = false) {
    return html`<div class="row"><mh-icon name=${icon}></mh-icon><span class="label">${label}<small>${text}</small></span>
      <mh-button variant="tonal" small ?disabled=${disabled} @click=${act}>${action}</mh-button></div>`;
  }

  /** The Overzicht per kind or per room, and the screen with the rooms; for every device on this hub. */
  private renderRooms() {
    const { t } = this;
    if (!this.hasRooms || this.status.canArrange === false) return nothing;
    const send = (type: 'grouping' | 'rooms-shown' | 'rooms-open', detail: unknown) => (e: Event) => { e.stopPropagation(); this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true })); };
    return html`<div class="row stack"><span class="label">${t('settings.grouping')}<small>${t(this.overviewAutomatic ? 'settings.groupingHelp' : 'settings.groupingOwn')}</small></span>
        <mh-choice-group label=${t('settings.grouping')} .options=${[{ id: 'type', label: t('settings.perKind') }, { id: 'zone', label: t('settings.perRoom') }]} .value=${this.grouping} ?disabled=${!this.overviewAutomatic}
          @change=${(e: CustomEvent<{ value: Grouping }>) => send('grouping', { grouping: e.detail.value })(e)}></mh-choice-group></div>
      <div class="row"><mh-icon name="meeting_room"></mh-icon><span class="label">${t('settings.rooms')}<small>${t('settings.roomsHelp')}</small></span>
        <mh-switch label=${t('settings.roomsSwitch')} .checked=${this.roomsShown} @change=${(e: CustomEvent<{ checked: boolean }>) => send('rooms-shown', { shown: e.detail.checked })(e)}></mh-switch></div>
      ${this.roomsShown ? html`<div class="row stack"><span class="label">${t('settings.roomsOpen')}</span>
        <mh-choice-group label=${t('settings.roomsOpen')} .options=${[{ id: 'page', label: t('settings.roomsOpenPage') }, { id: 'popup', label: t('settings.roomsOpenPopup') }]} .value=${this.roomsOpen}
          @change=${(e: CustomEvent<{ value: 'page' | 'popup' }>) => send('rooms-open', { as: e.detail.value })(e)}></mh-choice-group></div>
        ${this.renderRoomPhotos()}` : nothing}`;
  }

  /** What stands in front of a photo of a room, and what it is called now. */
  private renderPhotoOf(ref: string | undefined) {
    const file = ref === undefined ? undefined : photoFile(this.files, ref);
    const { t } = this;
    return { name: ref === undefined ? t('roomPhoto.none') : file?.name ?? assetName(ref),
      thumb: html`<span class="thumb">${file ? html`<mh-file-thumb .info=${file} .files=${this.files} .off=${this.files!.find(ref!, 'photo') === null}></mh-file-thumb>` : html`<mh-icon name="photo_library"></mh-icon>`}</span>` };
  }

  /** The rooms with their photos, folded; at the bottom those of a room that has no card, or is gone. */
  private renderRoomPhotos() {
    const { t, files, rooms } = this;
    if (!rooms || !files || files.source.where === 'none') return nothing;
    const photos = Object.entries(this.roomPhotos ?? {});
    const cards = rooms.filter(({ card }) => card);
    const left = photos.filter(([id]) => !cards.some((room) => room.id === id));
    const tell = (type: 'room-photo' | 'room-photo-remove', roomId: string): void => { this.dispatchEvent(new CustomEvent(type, { detail: { roomId }, bubbles: true, composed: true })); };
    return html`<mh-fold-row named class="room-photos" icon="photo_library" heading=${t('settings.roomPhotos')} sub=${t('settings.roomPhotosHelp')}><ul class="rooms">
      ${cards.map(({ id, name }) => {
        const { name: photo, thumb } = this.renderPhotoOf(photos.find(([room]) => room === id)?.[1].file);
        return html`<li><button class="room" @click=${() => { tell('room-photo', id); }}>${thumb}<span class="label">${name} <small>${photo}</small></span><mh-icon name="chevron_right"></mh-icon></button></li>`;
      })}
      ${left.map(([id, { file }]) => {
        const name = rooms.find((room) => room.id === id)?.name ?? t('roomPhoto.gone');
        const { name: photo, thumb } = this.renderPhotoOf(file);
        return html`<li class="gone">${thumb}<span class="label">${name} <small>${photo}</small></span>
          <mh-button variant="text" small label=${t('smart.show.remove', { text: `${name}, ${photo}` })} @click=${() => { this.takenAway = true; tell('room-photo-remove', id); }}>${t('roomPhoto.remove')}</mh-button></li>`;
      })}</ul></mh-fold-row>`;
  }

  /** The button that took a photo away goes with it. */
  private takenAway = false;
  /** The focus goes on to the next one that can go, or to the row they stood in. */
  private async focusAfter(): Promise<void> {
    const row = this.shadowRoot?.querySelector('mh-fold-row.room-photos');
    const next = row?.querySelector<MhButton>('.gone mh-button');
    await next?.updateComplete;
    if (next) next.focus();
    else row?.shadowRoot?.querySelector('summary')?.focus();
  }

  /** Whether the floor plans go along in the file of the layout. */
  private renderPlans() {
    const { t } = this;
    if (!this.plans) return nothing;
    return html`<div class="row"><mh-icon name="map"></mh-icon><span class="label">${t('plan.export')}<small>${t('plan.exportText')}</small></span>
      <mh-switch label=${t('plan.export')} .checked=${this.withPlans} @change=${(e: CustomEvent<{ checked: boolean }>) => { e.stopPropagation(); this.withPlans = e.detail.checked; }}></mh-switch></div>`;
  }

  private renderLayout() {
    const { t } = this;
    const choose = () => this.shadowRoot?.querySelector<HTMLInputElement>('input[type="file"]')?.click();
    return html`<section><h3>${t('settings.layout')}</h3><div class="rows">
      ${this.renderRooms()}
      ${this.layoutRow('download', t('settings.export'), t('settings.exportText'), t('settings.exportAction'), () => this.emit('export', this.plans ? { plans: this.withPlans } : undefined))}
      ${this.renderPlans()}
      ${this.status.canArrange === false ? nothing : html`${this.layoutRow('upload', t('settings.import'), t('settings.importText'), t('settings.importAction'), choose)}
      ${this.layoutRow('restart_alt', t('settings.reset'), t(this.overviewAutomatic ? 'settings.resetAuto' : 'settings.resetText'), t('settings.resetAction'), () => this.emit('reset'), this.overviewAutomatic)}`}
    </div><input type="file" accept=".json,application/json" hidden tabindex="-1" aria-hidden="true" @change=${(e: Event) => { e.stopPropagation(); this.onFile(e); }}></section>`;
  }

  override render() {
    return html`<mh-sheet .t=${this.t} ?open=${this.open} heading=${this.t('settings.title')} subheading=${this.t('settings.subtitle')} icon="settings"
      @close=${(e: Event) => { e.stopPropagation(); this.emit('close'); }}>
      ${this.renderConnection()}
      ${this.away && !this.status.demo && !this.status.served ? html`<mh-sync-section .t=${this.t} .away=${this.away} .pairAway=${this.pairAway}></mh-sync-section>` : nothing}
      ${this.renderRights()}
      ${this.renderLanguage()}
      ${this.renderStartBoard()}
      ${this.renderLayout()}
      ${this.renderTheme()}
      ${this.renderWidgets()}
      ${this.renderStores()}
      ${this.renderDevice()}
      <section><h3>${this.t('settings.about')}</h3><div class="values">
        ${this.softwareVersion ? html`<div class="cell"><span>${this.t('settings.software')}</span><b>${this.softwareVersion}</b></div>` : nothing}
        <div class="cell"><span>${this.t('settings.version')}</span><b>${this.appVersion}</b></div>
      </div></section>
      ${this.status.demo ? nothing : html`<section>
        <mh-button variant="danger" @click=${() => { this.confirming = true; }}><mh-icon name="logout"></mh-icon>${this.t(this.status.served ? 'settings.unpair' : 'settings.disconnect')}</mh-button>
        <p class="help">${this.t(this.status.served ? 'settings.unpairHelp' : 'settings.disconnectHelp')}</p>
      </section>`}
    </mh-sheet>
    <mh-dialog ?open=${this.confirming && this.removing === null} heading=${this.t(this.status.served ? 'settings.unpairConfirm.title' : 'settings.confirm.title')} @cancel=${() => { this.confirming = false; }}>${this.t(this.status.served ? 'settings.unpairConfirm.text' : 'settings.confirm.text')}
      <mh-button slot="actions" variant="text" data-autofocus @click=${() => { this.confirming = false; }}>${this.t('settings.confirm.cancel')}</mh-button>
      <mh-button slot="actions" @click=${() => { this.confirming = false; this.emit('disconnect'); }}>${this.t(this.status.served ? 'settings.unpairConfirm.ok' : 'settings.confirm.ok')}</mh-button>
    </mh-dialog>${this.renderRemoval()}`;
  }
}

if (!customElements.get('mh-settings-panel')) customElements.define('mh-settings-panel', MhSettingsPanel);

declare global {
  interface HTMLElementTagNameMap { 'mh-settings-panel': MhSettingsPanel }
}
