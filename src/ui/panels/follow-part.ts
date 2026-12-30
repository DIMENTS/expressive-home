import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { live } from 'lit/directives/live.js';
import type { Device, HomeySnapshot } from '../../homey/types';
import { t as dutch, type Translate } from '../../i18n';
import type { BoardView } from '../../layout/board';
import { shownSeed } from '../../theme/choose';
import { colourWord, lampSeed, lampStand } from '../../theme/live';
import { LAMP_SLOT, type Follow, type FollowPlace, type LooksLive } from '../../theme/live-doc';
import { LIVE_MOMENTS, SKY_FILLED, type LiveValue } from '../../theme/live-file';
import { BUILT_IN, type ThemeFile } from '../../theme/look';
import { rustigExpressive } from '../../theme/rustig-expressive';
import type { SkyMoment, SkyStand } from '../../theme/sky';
import { deviceList, type ZoneGroup } from '../model/device-list';
import { followSpot, lampWords, skyWords, styleOwner, themeName, type LookTarget } from '../model/look-view';
import type { MhButton } from '../parts/button';
import { sharedStyles } from '../parts/shared-styles';
import type { MhTextField } from '../parts/text-field';
import { panelStyles } from './panel-styles';
import type { PanelLook } from './theme-panel';
import '../parts/button';
import '../parts/choice-group';
import '../parts/icon';
import '../parts/note';
import '../parts/swatch-group';
import '../parts/text-field';
import './device-list';

/** What the base colour follows from now on, null being nothing. `themeId`: of a theme that keeps its own colour. For a device that had its style from the house, its style is its own from then on. */
export interface LookFollow { place: FollowPlace; themeId?: string; seed: LiveValue | null }
/** The lamp for what is followed at that place, which is a theme too when that follows a lamp by itself and nobody chose anything instead. */
export interface LookLamp { place: FollowPlace; themeId?: string; deviceId: string }

/** Lamps stand on no dashboard here, so the list says in which room each is. */
const NO_BOARD: BoardView = { id: '', left: [], right: [] };
const HUE = 'light_hue';

/** The colour of a lamp in a word or two. */
function colourNow(lamp: Device, t: Translate): string {
  const stand = lampStand(lamp);
  if (stand === 'gone') return t('valueText.about.unavailable');
  return typeof stand === 'string' ? t('follow.lampWhite') : t(`colour.${colourWord(lampSeed(stand))}`);
}

/** The lamps of the house that can show colours, per room, with a field to look for one. Reports `lamp` { deviceId }. */
export class MhLampPicker extends LitElement {
  static override properties = { t: { attribute: false }, snapshot: { attribute: false }, query: { state: true } };

  declare t: Translate;
  declare snapshot: HomeySnapshot | null;
  declare query: string;

  constructor() {
    super();
    this.t = dutch;
    this.snapshot = null;
    this.query = '';
  }

  static override styles = [sharedStyles, css`
    :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-12); }
    p { margin: 0 var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
  `];

  /** Puts the focus in the field to look for a lamp; false when there is none to look for. */
  async focusFirst(): Promise<boolean> {
    await this.updateComplete;
    const field = this.shadowRoot!.querySelector<MhTextField>('mh-text-field');
    await field?.updateComplete;
    field?.focus();
    return field !== null;
  }

  /** Each with nothing but its colour to choose. */
  private groups(lamps: HomeySnapshot): ZoneGroup[] {
    const { query, t } = this;
    const title = t('values.part.colour');
    return deviceList(lamps, NO_BOARD, query, t).map((group) => ({
      ...group, devices: group.devices.map((row) => ({ ...row, values: row.values.filter(({ capabilityId }) => capabilityId === HUE).map((value) => ({ ...value, title, readable: true, value: colourNow(lamps.devices[row.id]!, t) })) })),
    }));
  }

  override render() {
    const { snapshot, t } = this;
    const devices = Object.fromEntries(Object.entries(snapshot?.devices ?? {}).filter(([, { capabilities }]) => Object.hasOwn(capabilities, HUE)));
    if (!snapshot || Object.keys(devices).length === 0) return html`<p role="status">${t('follow.lampEmpty')}</p>`;
    return html`<mh-text-field label=${t('add.search')} placeholder=${t('add.search')} icon="search" type="search" quiet .value=${this.query}
        @input=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.query = e.detail.value; }} @submit=${(e: Event) => e.stopPropagation()}></mh-text-field>
      <mh-device-list mode="choose" .t=${t} .groups=${this.groups({ ...snapshot, devices })} @expand=${(e: Event) => e.stopPropagation()}
        @choose=${(e: CustomEvent<{ deviceId: string }>) => { e.stopPropagation(); this.dispatchEvent(new CustomEvent('lamp', { detail: { deviceId: e.detail.deviceId }, bubbles: true, composed: true })); }}></mh-device-list>`;
  }
}

/**
 * "Basiskleur volgt": nothing, a lamp or the sky, for the same place as the base colour above it, or for the theme when that
 * keeps its own colour. Under it which lamp, or a colour for each moment of the sky, and what it is now. It keeps nothing
 * itself: `look-follow` and `look-lamp` say what was chosen, and what holds comes back through `follow`.
 */
export class MhFollowPart extends LitElement {
  static override properties = {
    t: { attribute: false }, look: { attribute: false }, follow: { attribute: false }, live: { attribute: false }, stand: { attribute: false }, snapshot: { attribute: false },
    presets: { attribute: false }, off: { type: Boolean }, picking: { state: true }, moment: { state: true },
  };

  declare t: Translate;
  declare look: PanelLook;
  /** What the base colour chosen here follows, whatever a dashboard with a theme of its own shows. */
  declare follow: Follow | null;
  /** What the house and its themes follow, for what a theme goes on with by itself when nothing is followed here. */
  declare live: LooksLive | undefined;
  /** The sky as it is now; null while the hub gives no weather. */
  declare stand: SkyStand | null;
  /** The house, for the lamps: another object each time something of it changes. */
  declare snapshot: HomeySnapshot | null;
  declare presets: { id: string; seed: string }[];
  /** Living colours are off on this device. */
  declare off: boolean;
  /** A lamp is being chosen. */
  declare picking: boolean;
  /** The moment whose colours are open. */
  declare moment: SkyMoment | null;
  /** What was followed here before, by where and what, to come back to with its own colours or its own place for a lamp. */
  private readonly earlier = new Map<string, LiveValue>();

  constructor() {
    super();
    this.t = dutch;
    this.follow = null;
    this.live = undefined;
    this.stand = null;
    this.snapshot = null;
    this.presets = [];
    this.off = false;
    this.picking = false;
    this.moment = null;
    this.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !this.back()) return;
      // one step back, and the window around it stays
      event.preventDefault();
      event.stopPropagation();
    });
  }

  static override styles = [sharedStyles, panelStyles, css`
    :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-6); margin-top: var(--space-10); }
    .name { margin: 0 var(--space-4); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); color: var(--c-on-surface-variant); }
    p { margin: var(--space-2) var(--space-4) 0; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    .moments { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--space-4); }
    .moment {
      all: unset; box-sizing: border-box; cursor: pointer; display: grid; justify-items: center; gap: var(--space-4); padding: var(--space-4) 0 var(--space-6);
      border-radius: var(--sheet-cell-radius); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); text-align: center; overflow-wrap: anywhere;
    }
    .moment:hover, .moment[aria-expanded="true"] { background: color-mix(in srgb, currentColor var(--state-hover), transparent); }
    .moment:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
    .spot { display: grid; place-items: center; width: var(--target-min); height: var(--target-min); }
    i {
      width: var(--swatch-size); height: var(--swatch-size); background: var(--_seed); clip-path: var(--shape-circle);
      transition: clip-path var(--motion-spatial), width var(--motion-spatial), height var(--motion-spatial);
    }
    [aria-expanded="true"] i { width: var(--swatch-size-chosen); height: var(--swatch-size-chosen); clip-path: var(--shape-cookie); }
    .colours { display: grid; justify-items: start; gap: var(--space-4); }
    .head { display: flex; align-items: center; gap: var(--space-4); }
    .head h3 { margin: 0; min-width: 0; overflow-wrap: anywhere; }
    @media (prefers-reduced-motion: reduce) { [aria-expanded="true"] i { clip-path: var(--shape-circle); } }
  `];

  /** One step back, for the window around it; false when no lamp is being chosen. */
  back(): boolean {
    const { picking } = this;
    if (picking) void this.unpick();
    return picking;
  }

  /** The theme that was chosen here. */
  private get file(): ThemeFile {
    const { role, device, house, themes } = this.look;
    const { theme } = styleOwner(role, device, house);
    return themes.find(({ id }) => id === theme) ?? BUILT_IN[0]!;
  }

  /** The base colour itself, which is there whatever is followed. */
  private get seed(): string {
    return shownSeed(this.file, this.chosen) ?? rustigExpressive.color.defaultSeed;
  }

  /** The base colour that somebody chose for this place; null as long as nobody did. */
  private get chosen(): string | null {
    const { role, device, house } = this.look;
    return styleOwner(role, device, house).seed;
  }

  private get spot(): { place: FollowPlace; themeId?: string } {
    return followSpot(this.look.role, this.look.device, this.file);
  }

  private keyOf(source: string): string {
    const { place, themeId = '' } = this.spot;
    return `${place} ${themeId} ${source}`;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    const value = this.follow?.value;
    if (value && this.look && changed.has('follow')) this.earlier.set(this.keyOf(value.source), value);
    if (value?.source !== 'lamp') this.picking = false;
    if (value?.source !== 'sky') this.moment = null;
  }

  protected override updated(): void {
    // each colour goes in through the CSSOM: the content security policy allows no style attribute
    for (const swatch of this.shadowRoot!.querySelectorAll<HTMLElement>('i[data-seed]')) swatch.style.setProperty('--_seed', swatch.dataset['seed']!);
  }

  private emit(type: 'look-follow' | 'look-lamp' | 'look-choose', detail: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
    // what is shown is what holds, also when this was not taken
    this.requestUpdate();
  }

  private set(seed: LiveValue | null): void {
    const { spot } = this;
    const byTheme = this.follow?.place === 'theme';
    if (seed === null && spot.place !== 'theme') {
      // a theme that anyone may give another colour follows by itself until a colour is chosen here; the theme itself stays as it is
      const goesOn = byTheme || (this.chosen === null && this.live?.themes?.[this.file.id]?.seed !== undefined);
      if (goesOn) this.emit('look-choose', { target: spot.place satisfies LookTarget, seed: this.seed });
      if (byTheme) return;
    }
    this.emit('look-follow', { ...spot, seed } satisfies LookFollow);
  }

  private choose(source: string): void {
    if (source === 'none') this.set(null);
    else this.set(this.earlier.get(this.keyOf(source)) ?? (source === 'sky' ? SKY_FILLED : { source: 'lamp', colours: {}, slot: LAMP_SLOT }));
  }

  private setLamp(deviceId: string): void {
    if (!this.follow) return;
    const { place, value } = this.follow;
    // what a theme follows by itself has its lamp with that theme, wherever the base colour goes
    const spot = place === 'theme' ? { place, themeId: this.file.id } : this.spot;
    // a lamp of this device does nothing as long as it follows what the house does
    if (place !== spot.place) this.emit('look-follow', { ...spot, seed: value } satisfies LookFollow);
    this.emit('look-lamp', { ...spot, deviceId } satisfies LookLamp);
  }

  private setMoment(moment: SkyMoment, seed: string | null): void {
    const { [moment]: _old, ...rest } = this.follow!.value.colours;
    this.set({ ...this.follow!.value, colours: seed === null ? rest : { ...this.follow!.value.colours, [moment]: seed } });
  }

  private toBase(moment: SkyMoment): void {
    // its button is about to go
    this.shadowRoot!.querySelector<HTMLElement>(`[data-moment="${moment}"]`)?.focus();
    this.setMoment(moment, null);
  }

  private async pick(): Promise<void> {
    this.picking = true;
    await this.updateComplete;
    if (!(await this.shadowRoot!.querySelector<MhLampPicker>('mh-lamp-picker')?.focusFirst())) await this.focusOn('.back');
  }

  private async unpick(): Promise<void> {
    this.picking = false;
    await this.updateComplete;
    await this.focusOn('.change');
  }

  private async focusOn(selector: string): Promise<void> {
    const button = this.shadowRoot!.querySelector<MhButton>(selector);
    await button?.updateComplete;
    button?.focus();
  }

  private renderPicker() {
    const { snapshot, t } = this;
    return html`<div class="head"><mh-button class="back" variant="icon" label=${t('picker.back')} @click=${() => this.back()}><mh-icon name="arrow_back"></mh-icon></mh-button><h3 id="which">${t('follow.lampTitle')}</h3></div>
      <mh-lamp-picker role="group" aria-labelledby="which" .t=${t} .snapshot=${snapshot}
        @lamp=${(e: CustomEvent<{ deviceId: string }>) => { e.stopPropagation(); this.setLamp(e.detail.deviceId); void this.unpick(); }}></mh-lamp-picker>`;
  }

  private renderLamp({ lamp }: Follow) {
    const { snapshot, t } = this;
    const device = lamp === null ? null : snapshot?.devices[lamp.deviceId];
    const name = device === null ? null : device ? device.name.trim() || t('tile.unnamed') : t('tile.gone');
    return html`<div class="row"><mh-icon name="lightbulb" filled></mh-icon><span class="label">${name} <small>${lampWords(device, t)}</small></span>
      <mh-button class="change" variant="tonal" small label=${name === null ? t('follow.lampChoose') : t('valueSlots.changeOf', { name: t('follow.lamp') })} @click=${() => this.pick()}>${t(name === null ? 'follow.lampChoose' : 'tileSettings.change')}</mh-button></div>`;
  }

  private renderMoment(moment: SkyMoment, own: string | undefined) {
    const { t } = this;
    const name = t(`follow.${moment}`);
    const open = this.moment === moment;
    return html`<button class="moment" data-moment=${moment} aria-label=${t(own ? 'follow.pick' : 'follow.base', { moment: name })} aria-expanded=${open ? 'true' : 'false'} aria-controls=${open ? 'colours' : nothing}
      @click=${() => { this.moment = open ? null : moment; }}><span class="spot"><i data-seed=${own ?? this.seed}></i></span>${name}</button>`;
  }

  private renderColours(moment: SkyMoment, own: string | undefined) {
    const { presets, t } = this;
    const name = t(`follow.${moment}`);
    return html`<div class="colours" id="colours"><mh-swatch-group .t=${t} label=${t('follow.pick', { moment: name })} .presets=${presets} .value=${live(own ?? this.seed)}
        @change=${(e: CustomEvent<{ seed: string }>) => { e.stopPropagation(); this.setMoment(moment, e.detail.seed); }}></mh-swatch-group>
      ${own ? html`<mh-button variant="text" small @click=${() => this.toBase(moment)}>${t('follow.toBase', { moment: name })}</mh-button>` : nothing}</div>`;
  }

  private renderSky({ value: { colours } }: Follow) {
    const { moment, stand, t } = this;
    return html`<span class="name" id="moments">${t('follow.moments')}</span>
      <div class="moments" role="group" aria-labelledby="moments">${LIVE_MOMENTS.sky.map((one) => this.renderMoment(one, colours[one]))}</div>
      ${moment ? this.renderColours(moment, colours[moment]) : nothing}
      <p>${skyWords(stand, t)} ${t('follow.skyHelp')}</p>`;
  }

  override render() {
    const { follow, look, off, t } = this;
    if (!look || look.role === 'use') return nothing;
    if (this.picking) return this.renderPicker();
    const reason = off ? 'follow.off' : look.device.helder ? 'follow.helder' : null;
    return html`<span class="name">${t('follow.title')}</span>
      <mh-choice-group label=${t('follow.title')} .options=${(['none', 'lamp', 'sky'] as const).map((id) => ({ id, label: t(`follow.${id}`) }))} .value=${live(follow?.value.source ?? 'none')}
        @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.choose(e.detail.value); }}></mh-choice-group>
      ${follow?.value.source === 'lamp' ? this.renderLamp(follow) : follow?.value.source === 'sky' ? this.renderSky(follow) : nothing}
      ${this.spot.place === 'theme' ? html`<p>${t('follow.inTheme', { name: themeName(this.file, t) })}</p>` : nothing}
      ${reason ? html`<mh-note icon="info">${t(reason)}</mh-note>` : nothing}`;
  }
}

if (!customElements.get('mh-lamp-picker')) customElements.define('mh-lamp-picker', MhLampPicker);
if (!customElements.get('mh-follow-part')) customElements.define('mh-follow-part', MhFollowPart);

declare global {
  interface HTMLElementTagNameMap { 'mh-lamp-picker': MhLampPicker; 'mh-follow-part': MhFollowPart }
}
