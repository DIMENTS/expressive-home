import { FULLY_IN_FRAMES, type FullyInFrames } from '../../wall/fully-frames';
import { NIGHT_SCREENS, REST_BRIGHTNESS, offAtNight } from '../../wall/screen';
import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import type { CapRef } from '../../dashboard/types';
import type { FoundUse } from '../../files/uses';
import { t as dutch, type Translate } from '../../i18n';
import { dateText } from '../../i18n/format';
import type { Album } from '../../layout/types';
import { FRAME_EVERY, REST_AFTER, defaultFrame, defaultWall, emptyWallHub, type FrameSettings, type RestAfter, type TankWatch, type WallHub, type WallSettings } from '../../wall/settings';
import type { FilesContext } from '../app/context';
import type { IconName } from '../icons/icons';
import { albumName } from '../model/album-name';
import type { TemperatureSource } from '../model/rest-view';
import { sharedStyles } from '../parts/shared-styles';
import './album-part';
import type { MhAlbumPart } from './album-part';
import { panelStyles } from './panel-styles';
import '../parts/button';
import '../parts/choice-group';
import '../parts/icon';
import '../parts/note';
import '../parts/radio-list';
import '../parts/sheet';
import type { MhSheet } from '../parts/sheet';
import '../parts/switch';
import '../parts/time-field';

const NONE = 'none';
const idOf = (ref: CapRef): string => `${ref.deviceId}/${ref.capabilityId}`;

/**
 * The panel of the wall tablet: whether a rest screen comes and after how long, the night, the screen, kiosk mode, the
 * name in the flows, the two temperatures, what needs attention, and the photo frame. Every choice is reported at once
 * (`change`, with { wall } for what belongs to this device or { hub } for what belongs to its hub); `preview` with { look }
 * asks to have a look; `try-off` asks for a trial of the screen off. The albums of the house are a second page of the
 * window, and adding photos to one a third; what those report (see `mh-album-part`) comes from this element.
 */
export class MhWallPanel extends LitElement {
  static override properties = {
    t: { attribute: false },
    open: { type: Boolean },
    wall: { attribute: false },
    hub: { attribute: false },
    sources: { attribute: false },
    tanks: { attribute: false },
    hasBattery: { type: Boolean },
    served: { type: Boolean },
    fully: { type: Boolean },
    frames: { attribute: false },
    canOff: { type: Boolean },
    trying: { type: Boolean },
    tabletName: { attribute: false },
    cameras: { type: Boolean },
    canPreview: { attribute: false },
    files: { attribute: false },
    found: { attribute: false },
    albums: { attribute: false },
    mayAlbums: { type: Boolean },
    safe: { type: Boolean },
    choosing: { state: true },
    page: { state: true },
    adding: { state: true },
  };

  /** The texts, in the language of the app; Dutch until the app sets it. */
  declare t: Translate;
  declare open: boolean;
  declare wall: WallSettings;
  declare hub: WallHub;
  /** What can be a temperature. */
  declare sources: TemperatureSource[];
  declare tanks: { id: string; name: string }[];
  declare hasBattery: boolean;
  /** The app on the hub served the page: it has the flow cards of the night. */
  declare served: boolean;
  /** Fully Kiosk lets the page reach the light of the screen. */
  declare fully: boolean;
  /** Whether Fully Kiosk gives itself to a frame in the page as well, and so to an own widget. */
  declare frames: FullyInFrames;
  /** A page of the app where Fully Kiosk can switch the screen off and on: the night can switch it off. */
  declare canOff: boolean;
  /** A trial of the screen off is under way. */
  declare trying: boolean;
  /** What this device is called in the flow cards; null while the app on the hub has not said. */
  declare tabletName: string | null;
  /** The house has cameras: the flow cards include the one that shows a camera. */
  declare cameras: boolean;
  /** Whether there is something to look at: not while the dashboard is being arranged. */
  declare canPreview: boolean;
  /** The files of the house, another object each time they changed; undefined where nothing is known of them. */
  declare files: FilesContext | undefined;
  /** What is in use, wherever it is, for the names of files that are added; null where that is not known. */
  declare found: readonly FoundUse[] | null;
  declare albums: readonly Album[];
  /** Whether this device may change the albums, which are of the whole house. */
  declare mayAlbums: boolean;
  /** The page is in the safe look: no examples of photos. */
  declare safe: boolean;
  /** The list that is open: of a temperature, or of the albums. */
  declare choosing: 'inside' | 'outside' | 'album' | null;
  private declare page: 'wall' | 'albums';
  /** The album photos are being added to. */
  private declare adding: string | null;

  constructor() {
    super();
    this.t = dutch;
    this.open = false;
    this.wall = defaultWall();
    this.hub = emptyWallHub();
    this.sources = [];
    this.tanks = [];
    this.hasBattery = false;
    this.served = false;
    this.fully = false;
    this.frames = FULLY_IN_FRAMES;
    this.canOff = false;
    this.trying = false;
    this.tabletName = null;
    this.cameras = false;
    this.canPreview = true;
    this.files = undefined;
    this.found = null;
    this.albums = [];
    this.mayAlbums = false;
    this.safe = false;
    this.choosing = null;
    this.page = 'wall';
    this.adding = null;
  }

  static override styles = [sharedStyles, panelStyles, css`
    .row > mh-icon { color: var(--c-on-surface-variant); --icon-size: var(--icon-l); }
    .help { margin: var(--space-4) 0 0 var(--space-16); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    .times { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-8); }
    .times mh-time-field { flex: 1; }
    mh-album-part[hidden] { display: none; }
  `];

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('open') && !this.open) this.choosing = null;
    if (!this.open || !this.hasFrame || !this.mayAlbums) this.page = 'wall';
    if (this.page === 'wall' || !this.albums.some(({ id }) => id === this.adding)) this.adding = null;
  }

  protected override updated(changed: PropertyValues): void {
    if (!this.open || changed.has('open') || (!changed.has('page') && !changed.has('adding'))) return;
    const sheet = this.shadowRoot!.querySelector<MhSheet>('mh-sheet')!;
    if (sheet.scroller) sheet.scroller.scrollTop = 0;
    // what had the focus goes with its page, and the albums are drawn after this
    const part = this.shadowRoot!.querySelector<MhAlbumPart>('mh-album-part');
    void Promise.resolve(part?.updateComplete).then(() => { sheet.keepFocus(); });
  }

  private emit(type: 'change' | 'preview' | 'close' | 'try-off', detail?: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  /** From the albums on, from this element: what they were still adding can come when they are no longer on the page. */
  private readonly passOn = (event: Event): void => {
    event.stopPropagation();
    this.dispatchEvent(new CustomEvent(event.type, { detail: (event as CustomEvent).detail, bubbles: true, composed: true }));
  };

  /** For the photo that comes in when the albums are no longer on the page: by then they can be others. */
  private readonly albumsNow = (): readonly Album[] => this.albums;

  /** Photos are still being added on the page with the albums, or it still has to say what became of them: that goes on until the window closes, whatever somebody does here meanwhile. */
  private get stillAdding(): boolean {
    return this.open && this.mayAlbums && this.files !== undefined && (this.shadowRoot!.querySelector<MhAlbumPart>('mh-album-part')?.unfinished ?? false);
  }

  /** One page back, to the button that led there. */
  private back(): void {
    if (this.adding !== null) {
      this.adding = null;
      void this.updateComplete.then(() => this.shadowRoot!.querySelector<MhAlbumPart>('mh-album-part')?.focusAdd());
      return;
    }
    this.page = 'wall';
    void this.updateComplete.then(() => { this.shadowRoot!.querySelector<HTMLElement>('.albums')?.focus(); });
  }

  /** The focus to the list of albums, or to the window where that is not open: an album that had it was thrown away. */
  async focusAlbums(): Promise<void> {
    if (!this.open) return;
    await this.updateComplete;
    const part = this.page === 'albums' ? this.shadowRoot!.querySelector<MhAlbumPart>('mh-album-part') : null;
    if (part) await part.focusList();
    else this.shadowRoot!.querySelector<MhSheet>('mh-sheet')!.keepFocus();
  }

  private setWall(change: Partial<WallSettings>): void {
    this.emit('change', { wall: { ...this.wall, ...change } });
  }

  private setHub(change: Partial<WallHub>): void {
    this.emit('change', { hub: { ...this.hub, ...change } });
  }

  /** Whether the rest screen can hold photos here. */
  private get hasFrame(): boolean {
    return this.wall.on && !this.wall.kiosk && this.files !== undefined && this.files.source.where !== 'none';
  }

  private setFrame(change: Partial<FrameSettings>): void {
    this.setWall({ frame: { ...defaultFrame(), ...this.wall.frame, ...change } });
  }

  private chooseAlbum(id: string): void {
    const { album: _album, ...rest } = this.hub;
    if (id === NONE) this.emit('change', { hub: rest });
    else if (this.albums.some((album) => album.id === id)) this.setHub({ album: id });
  }

  private switchRow(icon: IconName, label: string, help: string, checked: boolean, change: (on: boolean) => void) {
    return html`<div class="row"><mh-icon name=${icon}></mh-icon><span class="label">${label}<small>${help}</small></span>
      <mh-switch label=${label} ?checked=${checked} @change=${(e: CustomEvent<{ checked: boolean }>) => { e.stopPropagation(); change(e.detail.checked); }}></mh-switch></div>`;
  }

  private viewRow(look: 'day' | 'night', name: string) {
    const { t } = this;
    if (!this.canPreview) return nothing;
    return html`<div class="row"><mh-icon name="visibility"></mh-icon><span class="label">${t('wall.looks')}</span>
      <mh-button variant="tonal" small label=${t('wall.viewOf', { name })} @click=${() => this.emit('preview', { look })}>${t('wall.view')}</mh-button></div>`;
  }

  private renderRest() {
    const { t, wall } = this;
    return html`<section><h3>${t('wall.rest')}</h3><div class="rows">
      ${this.switchRow('bedtime', t('wall.show'), t('wall.showHelp'), wall.on, (on) => this.setWall({ on }))}
      ${wall.on ? html`<div class="row stack"><span class="label">${t('wall.after')}</span>
        <mh-choice-group label=${t('wall.after')} .options=${REST_AFTER.map((n) => ({ id: String(n), label: t('wall.minutes', { n }) }))} .value=${String(wall.after)}
          @change=${(e: CustomEvent<{ value: string }>) => {
            e.stopPropagation();
            const after = Number(e.detail.value) as RestAfter;
            if (REST_AFTER.includes(after)) this.setWall({ after });
          }}></mh-choice-group></div>${this.viewRow('day', t('wall.rest'))}` : nothing}
    </div>${wall.on ? html`<p class="help">${t('wall.keepOn')}${this.fully ? '' : ` ${t('wall.fullyHint')}`}</p>` : nothing}</section>`;
  }

  /** How the photos of the chosen album are shown. */
  private frameRows(album: Album) {
    const { t } = this;
    const { every, order, name } = { ...defaultFrame(), ...this.wall.frame };
    return html`${album.photos.length === 0 ? html`<p class="help">${t('album.empty')}</p>` : nothing}
      <div class="row stack"><span class="label">${t('frame.every')}</span>
        <mh-choice-group label=${t('frame.every')} .options=${FRAME_EVERY.map((n) => ({ id: String(n), label: t('wall.minutes', { n }) }))} .value=${String(every)}
          @change=${(e: CustomEvent<{ value: string }>) => {
            e.stopPropagation();
            const picked = FRAME_EVERY.find((n) => String(n) === e.detail.value);
            if (picked !== undefined) this.setFrame({ every: picked });
          }}></mh-choice-group></div>
      <div class="row stack"><span class="label">${t('frame.order')}</span>
        <mh-choice-group label=${t('frame.order')} .options=${[{ id: 'shuffle', label: t('frame.shuffle') }, { id: 'order', label: t('frame.inOrder') }]} .value=${order}
          @change=${(e: CustomEvent<{ value: FrameSettings['order'] }>) => { e.stopPropagation(); this.setFrame({ order: e.detail.value }); }}></mh-choice-group></div>
      <div class="row"><mh-icon name="text_fields"></mh-icon><span class="label">${t('frame.name')}</span>
        <mh-switch label=${t('frame.name')} ?checked=${name} @change=${(e: CustomEvent<{ checked: boolean }>) => { e.stopPropagation(); this.setFrame({ name: e.detail.checked }); }}></mh-switch></div>`;
  }

  /** The photo frame: which album this tablet shows on its rest screen, and for who may change them the albums themselves. */
  private renderFrame() {
    if (!this.hasFrame) return nothing;
    const { t, albums } = this;
    // one that is thrown away counts as none
    const chosen = albums.find(({ id }) => id === this.hub.album);
    const open = this.choosing === 'album';
    const options = [{ id: NONE, label: t('frame.none') }, ...albums.map((album) => ({ id: album.id, label: albumName(album, t) }))];
    return html`<section><h3>${t('frame.title')}</h3><div class="rows">
      <div class="row"><mh-icon name="slideshow"></mh-icon><span class="label">${t('frame.album')} <small>${chosen ? albumName(chosen, t) : t('frame.none')}</small></span>
        <mh-button variant="tonal" small label=${t('wall.chooseOf', { name: t('frame.album') })} expanded=${String(open)} @click=${() => { this.choosing = open ? null : 'album'; }}>${t('wall.choose')}</mh-button></div>
      ${open ? html`<div class="row stack"><mh-radio-list label=${t('frame.album')} .options=${options} .value=${chosen?.id ?? NONE}
        @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.chooseAlbum(e.detail.value); }}></mh-radio-list></div>` : nothing}
      ${chosen ? this.frameRows(chosen) : nothing}
      ${this.mayAlbums ? html`<div class="row"><mh-icon name="photo_library"></mh-icon><span class="label">${t('album.title')} <small>${t('album.house')}</small></span>
        <mh-button class="albums" variant="tonal" small label=${t('wall.viewOf', { name: t('album.title') })} @click=${() => { this.page = 'albums'; }}>${t('wall.view')}</mh-button></div>` : nothing}
    </div><p class="help">${t('frame.help')}</p></section>`;
  }

  private renderNight() {
    const { t, wall } = this;
    const { night } = wall;
    const time = (which: 'from' | 'to') => html`<div class="row"><mh-time-field label=${t(which === 'from' ? 'wall.from' : 'wall.to')} .value=${night[which]}
      @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.setWall({ night: { ...night, [which]: e.detail.value } }); }}></mh-time-field></div>`;
    return html`<section><h3>${t('wall.night')}</h3><div class="rows">
      ${this.switchRow('dark_mode', t('wall.night'), t('wall.nightHelp'), night.on, (on) => this.setWall({ night: { ...night, on } }))}
      ${night.on ? html`<div class="times">${time('from')}${time('to')}</div>${this.viewRow('night', t('wall.night'))}` : nothing}
    </div>${night.on && this.served ? html`<p class="help">${t('wall.flow')}</p>` : nothing}</section>`;
  }

  /** Only where Fully Kiosk lets the page reach the screen; Off only where it can also switch the screen, after a trial. */
  private renderScreen() {
    if (!this.fully) return nothing;
    const { t, wall, canOff } = this;
    const { screen } = wall;
    const worked = screen.offTried?.ok === true;
    const rest = REST_BRIGHTNESS.map((id) => ({ id: String(id), label: id === 'none' ? t('wall.screenNone') : `${id}%` }));
    const night = [
      { id: 'none', label: t('wall.screenNone') }, { id: 'dim', label: t('wall.screenDim') },
      ...(canOff ? [{ id: 'off', label: t('wall.screenOff'), disabled: !worked }] : []),
    ];
    const chosen = canOff && offAtNight(screen) ? 'off' : screen.night;
    let help = t('wall.screenHelp');
    if (chosen === 'off') help = t('wall.offHelp');
    else if (canOff && !worked) help = [help, screen.offTried ? t('wall.tryFailed') : '', t('wall.tryHelp')].filter(Boolean).join(' ');
    return html`<section><h3>${t('wall.screen')}</h3><div class="rows">
      <div class="row stack"><span class="label">${t('wall.screenRest')}</span>
        <mh-choice-group label=${t('wall.screenRest')} .options=${rest} .value=${String(screen.rest)}
          @change=${(e: CustomEvent<{ value: string }>) => {
            e.stopPropagation();
            const picked = REST_BRIGHTNESS.find((id) => String(id) === e.detail.value);
            if (picked !== undefined) this.setWall({ screen: { ...screen, rest: picked } });
          }}></mh-choice-group></div>
      <div class="row stack"><span class="label">${t('wall.screenNight')}</span>
        <mh-choice-group label=${t('wall.screenNight')} .options=${night} .value=${chosen}
          @change=${(e: CustomEvent<{ value: string }>) => {
            e.stopPropagation();
            if (e.detail.value === 'off') {
              if (canOff && worked) this.setWall({ screen: { ...screen, night: 'dim', off: true } });
              return;
            }
            const picked = NIGHT_SCREENS.find((id) => id === e.detail.value);
            if (picked !== undefined) this.setWall({ screen: { ...screen, night: picked, off: false } });
          }}></mh-choice-group></div>
      ${canOff ? this.tryRow() : nothing}
    </div><p class="help">${help}</p></section>`;
  }

  /** A trial of the screen off, and how the last one went. */
  private tryRow() {
    const { t } = this;
    const tried = this.wall.screen.offTried;
    const status = tried?.ok === true ? t('wall.tryWorked', { date: dateText(new Date(tried.at), t) }) : t('wall.tryShort');
    return html`<div class="row"><mh-icon name="science"></mh-icon><span class="label">${t('wall.try')}<small>${status}</small></span>
      <mh-button variant="tonal" small label=${t('wall.try')} ?busy=${this.trying} @click=${() => this.emit('try-off')}>${t('wall.tryButton')}</mh-button></div>`;
  }

  /** Always there, also without a rest screen: what it takes away, how to leave it, and that it is against mistakes. */
  private renderKiosk() {
    const { t, wall } = this;
    return html`<section><h3>${t('wall.kiosk')}</h3><div class="rows">
      ${this.switchRow('lock', t('wall.kioskMode'), t('wall.kioskHelp'), wall.kiosk, (kiosk) => this.setWall({ kiosk }))}
    </div><p class="help">${t('wall.kioskOut')} ${t('wall.kioskNote')}</p></section>`;
  }

  /** On a page of the app with a rest screen: what this tablet is called in the flow cards, once the app on the hub said it. */
  private renderFlows() {
    const { t, tabletName } = this;
    if (!this.served || tabletName === null) return nothing;
    return html`<section><h3>${t('wall.flows')}</h3><div class="rows">
      <div class="row"><mh-icon name="tablet"></mh-icon><span class="label">${t('wall.flowsName')} <small>${tabletName}</small></span></div>
    </div><p class="help">${t(this.cameras ? 'wall.flowsHelpCameras' : 'wall.flowsHelp')}</p></section>`;
  }

  private temperatureRow(which: 'inside' | 'outside', icon: IconName) {
    const { t } = this;
    const label = t(which === 'inside' ? 'wall.inside' : 'wall.outside');
    const ref = this.hub[which];
    const chosen = ref ? this.sources.find((source) => idOf(source.ref) === idOf(ref)) : undefined;
    const open = this.choosing === which;
    const options = [{ id: NONE, label: t('wall.none') }, ...this.sources.map((source) => ({ id: idOf(source.ref), label: source.zone ? `${source.name} · ${source.zone}` : source.name }))];
    return html`<div class="row"><mh-icon name=${icon}></mh-icon><span class="label">${label}<small>${chosen?.name ?? t('wall.none')}</small></span>
        <mh-button variant="tonal" small label=${t('wall.chooseOf', { name: label })} expanded=${String(open)} @click=${() => { this.choosing = open ? null : which; }}>${t('wall.choose')}</mh-button></div>
      ${open ? html`<div class="row stack"><mh-radio-list label=${label} .options=${options} .value=${chosen ? idOf(chosen.ref) : NONE}
        @change=${(e: CustomEvent<{ value: string }>) => {
          e.stopPropagation();
          const source = this.sources.find((s) => idOf(s.ref) === e.detail.value);
          if (source || e.detail.value === NONE) this.setHub({ [which]: source?.ref ?? null });
        }}></mh-radio-list></div>` : nothing}`;
  }

  private renderTemperatures() {
    if (this.sources.length === 0) return nothing;
    return html`<section><h3>${this.t('wall.temperature')}</h3><div class="rows">${this.temperatureRow('inside', 'home')}${this.temperatureRow('outside', 'park')}</div></section>`;
  }

  private tankRow(tank: { id: string; name: string }) {
    const { t } = this;
    const { [tank.id]: watch, ...others } = this.hub.tanks;
    const options = [{ id: 'off', label: t('wall.tankOff') }, { id: 'low', label: t('wall.tankLow') }, { id: 'high', label: t('wall.tankHigh') }];
    return html`<div class="row stack"><span class="label">${tank.name}</span>
      <mh-choice-group label=${tank.name} .options=${options} .value=${watch ?? 'off'}
        @change=${(e: CustomEvent<{ value: string }>) => {
          e.stopPropagation();
          const { value } = e.detail;
          if (value === 'off') this.setHub({ tanks: others });
          else if (value === 'low' || value === 'high') this.setHub({ tanks: { ...others, [tank.id]: value satisfies TankWatch } });
        }}></mh-choice-group></div>`;
  }

  private renderAttention() {
    const { t, wall, tanks } = this;
    if (!this.hasBattery && tanks.length === 0) return nothing;
    return html`<section><h3>${t('wall.attention')}</h3><div class="rows">
      ${this.hasBattery ? this.switchRow('battery_alert', t('wall.battery'), t('wall.batteryHelp'), wall.lowBattery, (lowBattery) => this.setWall({ lowBattery })) : nothing}
      ${tanks.map((tank) => this.tankRow(tank))}
    </div><p class="help">${tanks.length > 0 ? `${t('wall.tankHelp')} ` : ''}${t('wall.alarmsHelp')}</p></section>`;
  }

  /** Also without a rest screen: own widgets that were there already run on this tablet all the same. */
  private renderFrames() {
    return this.fully && this.frames === 'yes' ? html`<mh-note icon="warning">${this.t('wall.framesFully')}</mh-note>` : nothing;
  }

  private renderSettings() {
    const { wall } = this;
    return html`${this.renderFrames()}${this.renderRest()}${this.renderFrame()}${wall.on ? html`${this.renderNight()}${this.renderScreen()}` : nothing}${this.renderKiosk()}
      ${wall.on ? html`${this.renderFlows()}${this.renderTemperatures()}${this.renderAttention()}` : nothing}`;
  }

  private renderAlbums() {
    const { t, passOn } = this;
    return html`<mh-album-part ?hidden=${this.page !== 'albums'} .t=${t} .albums=${this.albums} .now=${this.albumsNow} .files=${this.files} .found=${this.found} .safe=${this.safe} .adding=${this.adding}
      @set-album=${passOn} @remove-album=${passOn} @open-files=${passOn}
      @add-photos=${(e: CustomEvent<{ id: string }>) => { e.stopPropagation(); this.adding = e.detail.id; }}></mh-album-part>`;
  }

  override render() {
    const { t, page } = this;
    const album = this.albums.find(({ id }) => id === this.adding);
    const [heading, about] = album ? [t('album.add'), albumName(album, t)] : page === 'albums' ? [t('album.title'), t('album.house')] : [t('settings.wall'), t('wall.subtitle')];
    return html`<mh-sheet .t=${t} ?open=${this.open} heading=${heading} subheading=${about} icon=${page === 'albums' ? 'photo_library' : 'tablet'} ?back=${page === 'albums'}
      @back=${(e: Event) => { e.stopPropagation(); this.back(); }}
      @close=${(e: Event) => { e.stopPropagation(); this.emit('close'); }}>
      ${page === 'albums' ? nothing : this.renderSettings()}${page === 'albums' || this.stillAdding ? this.renderAlbums() : nothing}
    </mh-sheet>`;
  }
}

if (!customElements.get('mh-wall-panel')) customElements.define('mh-wall-panel', MhWallPanel);

declare global {
  interface HTMLElementTagNameMap { 'mh-wall-panel': MhWallPanel }
}
