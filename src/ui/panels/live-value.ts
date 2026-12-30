import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { live } from 'lit/directives/live.js';
import { houseNet } from '../../dashboard/hero';
import type { Device } from '../../homey/types';
import { t as dutch, type MessageKey, type Translate } from '../../i18n';
import type { BoardView } from '../../layout/board';
import { colourWord, followedIn, lampSeed, lampStand, lampValue, liveStep, type LampStand } from '../../theme/live';
import { liveBytes } from '../../theme/live-doc';
import { checkLiveValue, liveCount, LIVE_LIMITS, LIVE_MOMENTS, SKY_FILLED, type LiveSource, type LiveTheme, type LiveValue } from '../../theme/live-file';
import { seasonAt, weatherAt, type Blend } from '../../theme/live-sources';
import type { ThemeFile, ValueLayer } from '../../theme/look';
import type { SkyStand } from '../../theme/sky';
import { styleOf } from '../../theme/styles';
import type { Mode } from '../../theme/types';
import { entryOf } from '../../theme/values/catalogue';
import { valueOf } from '../../value-text/evaluate';
import { comparedIn, formatted } from '../../value-text/format';
import { createScope, type ValueScope } from '../../value-text/scope';
import { VALUE_TEXT_LIMITS, type Slots } from '../../value-text/types';
import type { Weather } from '../../widgets/weather';
import type { UiContext } from '../app/context';
import type { Trial } from '../app/live-look';
import { followedAt, goneBySun, limitsFor, placeFor, poorMoments, withFollowed, type Following, type PoorMoment } from '../model/all-values';
import { deviceList, type ZoneGroup } from '../model/device-list';
import { numberText, parseNumber } from '../model/smart-settings';
import { sharedStyles } from '../parts/shared-styles';
import type { MhTextField } from '../parts/text-field';
import type { MhLampPicker } from './follow-part';
import { panelStyles } from './panel-styles';
import { colourPickStyles, paintSwatches, renderColourPick, swatchOf } from './value-colour';
import { chosenWords, Follows } from './value-slots';
import '../parts/button';
import '../parts/choice-group';
import '../parts/icon';
import '../parts/note';
import '../parts/text-field';
import './device-list';
import './follow-part';

/** What a theme that is being made can follow in this house, and what it follows when its window opens. */
export interface FollowHouse {
  ctx: UiContext;
  /** What the theme it starts from follows, and the devices in its places; without `slots` nobody can keep those here. */
  live?: LiveTheme | undefined; slots?: Slots | undefined;
  /** The sky and the weather as they are now; null while the hub does not say. */
  sky: SkyStand | null; weather: Weather | null;
  /** The seasons are those of the southern half of the world. */
  south: boolean;
  /** Light and dark go with the sun. */
  bySun?: boolean;
  /** Why nothing follows anything on this device: then no moment can be looked at either. */
  still?: 'follow.off' | 'follow.helder' | undefined;
  /** How many bytes there are for what this theme follows; left out: enough. */
  room?: number | undefined;
}

/** What a value follows from now on, null being nothing, with the devices in the places then. `field`: what was typed in, so that typing on is the same step. */
export interface LiveSet { value: LiveValue | null; slots?: Slots; field?: string }

type Given = Pick<LiveValue, 'source' | 'slot' | 'prop'>;
type Limit = 'from' | 'to';
/** The sources for which something of the house is chosen first. */
type Asked = 'lamp' | 'value';

const SOURCES = Object.keys({ sky: 0, weather: 0, season: 0, lamp: 0, value: 0 } satisfies Record<LiveSource, number>) as LiveSource[];
/** What is followed stands on no dashboard here, so the list says in which room each device is. */
const NO_BOARD: BoardView = { id: '', left: [], right: [] };
const NET = 'net';

const isAsked = (source: string): source is Asked => source === 'lamp' || source === 'value';
const bindingOf = (slots: Slots, slot: string | undefined) => (slot !== undefined && Object.hasOwn(slots, slot) ? slots[slot] : undefined);
const small = (text: string, t: Translate): string => `${text.charAt(0).toLocaleLowerCase(t.locale)}${text.slice(1)}`;

/** The device in a place, or that and which value of it; a place without a device has its own name. */
function givenWords({ slot, prop }: Given, slots: Slots, ctx: UiContext): string {
  if (prop === NET) return ctx.t('live.valueNet');
  const binding = bindingOf(slots, slot);
  return binding ? chosenWords({ deviceId: binding.deviceId, ...(prop === undefined ? {} : { capabilityId: prop }) }, ctx).what : slot ?? '';
}

/** What a value follows, for the list of all values. */
export function followWords(value: LiveValue, slots: Slots, ctx: UiContext): string {
  const { t } = ctx;
  const { source } = value;
  if (!isAsked(source)) return t(`live.row.${source}`);
  const name = givenWords(value, slots, ctx);
  return t(`live.row.${source}`, { name: value.prop === NET ? small(name, t) : name });
}

/** A value as it is without anything that is followed: `shown`, in the look of a theme with these `tokens`. */
interface Unfollowed { name: string; file: ThemeFile; seed: string; mode: Mode; shown: string; tokens: Record<string, string> }

/** The colour a value gets of a lamp on the dashboard, drawn back as far as it is there; the same few are asked for each time something is drawn. */
const byLamp = new WeakMap<ThemeFile, Map<string, string>>();
function lampSwatch(stand: LampStand, { name, file, seed, mode, tokens }: Unfollowed): string {
  const known = byLamp.get(file) ?? new Map<string, string>();
  byLamp.set(file, known);
  const key = `${name} ${seed} ${mode} ${stand.hue} ${stand.strength}`;
  if (!known.has(key)) {
    const live = { values: { [name]: lampValue(name, stand, tokens) } };
    const step = liveStep({ style: styleOf(file), settings: { seed, mode, density: 'comfortable' }, dark: false, live, lamp: true });
    known.set(key, swatchOf(`var(--${name})`, step?.tokens ?? tokens));
  }
  return known.get(key)!;
}

/** All the colours a value can have side by side, for its swatch; of a lamp the one it gives now. */
export function followSwatch({ source, slot, colours }: LiveValue, still: Unfollowed, slots: Slots, ctx: UiContext): string {
  const { shown: fixed, tokens } = still;
  if (source === 'lamp') {
    const stand = lampStand(ctx.store.getDevice(bindingOf(slots, slot)?.deviceId ?? ''));
    return typeof stand === 'string' ? swatchOf(fixed, tokens) : lampSwatch(stand, still);
  }
  const moments = LIVE_MOMENTS[source];
  const at = (index: number): string => `${Math.round((index / moments.length) * 1000) / 10}%`;
  return `linear-gradient(90deg, ${moments.map((moment, i) => `${swatchOf(Object.hasOwn(colours, moment) ? colours[moment] : fixed, tokens)} ${at(i)} ${at(i + 1)}`).join(', ')})`;
}

/**
 * One colour of a theme: fixed, or following the house. Fixed it shows what stands inside it, the picker there always was;
 * following what it goes by, with a colour for each moment, a lamp, or a number between two limits. It keeps nothing itself:
 * `live-set` (`LiveSet`) says what was chosen, and `live-try` { trial } which one moment is to be seen on the dashboard, null
 * being none.
 */
export class MhLiveValue extends LitElement {
  static override properties = {
    t: { attribute: false }, house: { attribute: false }, file: { attribute: false }, following: { attribute: false }, tokens: { attribute: false }, trial: { attribute: false }, taken: { attribute: false },
    layer: {}, name: {}, shown: {}, seed: {}, mode: {}, picking: { state: true }, moment: { state: true }, typing: { state: true }, query: { state: true }, refused: { state: true },
  };

  declare t: Translate;
  declare house: FollowHouse;
  /** The theme as it is now, with its fixed values, and what it follows. */
  declare file: ThemeFile;
  declare following: Following;
  /** The colours of the fixed look in the layer that is changed. */
  declare tokens: Record<string, string>;
  /** The moment that is on the dashboard now. */
  declare trial: Trial | null;
  /** Names of places that something else of the theme has. */
  declare taken: readonly string[];
  declare layer: ValueLayer;
  declare name: string;
  /** The fixed value. */
  declare shown: string;
  declare seed: string;
  /** Light or dark as the dashboard shows it now. */
  declare mode: Mode;
  /** What is being chosen from the house. */
  declare picking: Asked | null;
  /** The moment whose colours are open. */
  declare moment: string | null;
  /** The field being typed in and its text, also as long as that is no value. */
  declare typing: { field: string; text: string } | null;
  declare query: string;
  /** Why what was just chosen did not count. */
  declare refused: string | null;
  /** What was followed here before, by layer, name and source, with the device in its place: to come back to. */
  private readonly earlier = new Map<string, { value: LiveValue; deviceId?: string | undefined }>();
  /** The source that was followed last, by layer and name. */
  private readonly last = new Map<string, LiveSource>();
  /** What was sent last while something was typed: as long as that is what holds, the text stays as it is. */
  private sent = '';

  constructor() {
    super();
    this.t = dutch;
    this.trial = null;
    this.taken = [];
    this.layer = 'both';
    this.name = '';
    this.shown = '';
    this.mode = 'light';
    this.picking = null;
    this.moment = null;
    this.typing = null;
    this.query = '';
    this.refused = null;
    new Follows(this, () => this.deviceIds());
    this.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !this.picking) return;
      // one step back, and the window around it stays
      event.preventDefault();
      event.stopPropagation();
      void this.unpick();
    });
  }

  static override styles = [sharedStyles, panelStyles, colourPickStyles, css`
    :host {
      box-sizing: border-box; flex: 1 1 100%; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-10);
      padding: var(--space-14); border-radius: var(--sheet-cell-radius); background: var(--c-surface-container-highest);
    }
    h3 { margin: 0; }
    p { margin: 0; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-4); }
    li { display: flex; flex-wrap: wrap; align-items: center; column-gap: var(--space-8); min-width: 0; }
    li > i { flex: none; width: var(--live-swatch-size); height: var(--live-swatch-size); border-radius: var(--shape-full); background: var(--swatch, transparent); box-shadow: inset 0 0 0 var(--section-menu-divider) var(--c-outline-variant); }
    .text { flex: 1 1 calc(5 * var(--type-label-m-size)); min-width: 0; display: flex; flex-wrap: wrap; align-items: baseline; column-gap: var(--space-8); overflow-wrap: anywhere; }
    .text .name { font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong); }
    .text .value { font-family: var(--share-code-font); white-space: normal; min-width: 0; overflow-wrap: anywhere; text-align: start; }
    /* where a name and its colour have no room beside them, both go to a line of their own */
    .acts { display: flex; gap: var(--space-8); margin-inline-start: auto; }
    .option { flex: none; --icon-size: var(--icon-s); }
    .acts .option { padding: 0 var(--space-10); }
    .option:hover { background: color-mix(in srgb, currentColor var(--state-hover), var(--sheet-bg)); }
    .option[aria-pressed="true"]:hover, .option[aria-expanded="true"] { background: var(--choice-on-bg); color: var(--choice-on-fg); }
    .option[aria-disabled="true"] { opacity: var(--state-disabled-content); cursor: default; }
    .open, .told { flex: 1 1 100%; min-width: 0; }
    .open { display: grid; grid-template-columns: minmax(0, 1fr); justify-items: start; }
    .open .picker { width: 100%; box-sizing: border-box; padding: var(--space-8) 0; background: none; }
    .poor { display: flex; align-items: flex-start; gap: var(--space-8); padding: var(--space-4) 0 var(--space-8); color: var(--c-on-surface); --icon-size: var(--icon-s); }
    .poor mh-icon { flex: none; margin-top: var(--space-2); }
    .head { display: flex; align-items: center; gap: var(--space-4); }
    .head h3 { min-width: 0; overflow-wrap: anywhere; }
    .limits { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-12); align-items: start; }
    .list { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-12); }
    .row .label { overflow-wrap: anywhere; }
  `];

  /** Whose house it is, for whoever draws again when something of that changes. */
  get ctx(): UiContext {
    return this.house?.ctx;
  }

  private get followed(): { value: LiveValue; at: ValueLayer } | null {
    return followedAt(this.following.live, this.file.values, this.layer, this.name);
  }

  private deviceIds(): string[] {
    const value = this.house && this.followed?.value;
    if (!value) return [];
    if (value.prop !== NET) return [bindingOf(this.following.slots, value.slot)?.deviceId ?? ''].filter(Boolean);
    const snapshot = this.ctx.store.getSnapshot();
    const net = snapshot && houseNet(snapshot, this.t.locale);
    return net ? [net.solar.deviceId, net.consumption.deviceId] : [];
  }

  private keyOf(of?: string): string {
    return [this.layer, this.name, ...(of ? [of] : [])].join(' ');
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('name') || changed.has('layer') || changed.has('file')) {
      if (changed.has('name') || changed.has('layer')) {
        this.picking = null;
        this.moment = null;
        this.typing = null;
      }
      this.refused = null;
    }
    const value = this.followed?.value;
    if (value) {
      this.earlier.set(this.keyOf(value.source), { value, deviceId: bindingOf(this.following.slots, value.slot)?.deviceId });
      this.last.set(this.keyOf(), value.source);
    } else this.picking = null;
    if (!value || !(LIVE_MOMENTS[value.source] as readonly string[]).includes(this.moment ?? '')) this.moment = null;
    // a step back, or another choice: then the fields show what holds
    if (this.typing && changed.has('following') && JSON.stringify(value) !== this.sent) this.typing = null;
  }

  protected override updated(): void {
    paintSwatches(this.renderRoot);
  }

  // ----- what is chosen -----

  /** Why the theme cannot follow this as well; null when it can. */
  private against(next: Following): string | null {
    const { t, following } = this;
    const count = liveCount(next.live);
    if (count > LIVE_LIMITS.values && count > liveCount(following.live)) return t('live.full.values', { limit: LIVE_LIMITS.values });
    const places = Object.keys(next.slots).length;
    if (places > VALUE_TEXT_LIMITS.slots && places > Object.keys(following.slots).length) return t('slots.full', { max: VALUE_TEXT_LIMITS.slots });
    const bytes = (live: LiveTheme | undefined): number => (live ? liveBytes({ themes: { [this.file.id]: live } }) : 0);
    return bytes(next.live) > (this.house.room ?? Infinity) && bytes(next.live) > bytes(following.live) ? t('live.full.size') : null;
  }

  /** Follows this from now on, unless there is no room for it; whether it does. */
  private set(value: LiveValue | null, slots?: Slots, field?: string): boolean {
    this.refused = value ? this.against(withFollowed(this.following, this.layer, this.name, value, slots)) : null;
    if (this.refused === null) {
      this.sent = JSON.stringify(value);
      if (field === undefined) this.typing = null;
      this.dispatchEvent(new CustomEvent<LiveSet>('live-set', { detail: { value, ...(slots ? { slots } : {}), ...(field === undefined ? {} : { field }) } }));
    }
    // what is shown is what holds, also when this did not count
    this.requestUpdate();
    return this.refused === null;
  }

  /** What a source begins with: as it was here before, or empty; the sky has colours of its own to begin with. Null when something of the house is to be chosen first. */
  private begin(source: LiveSource): { value: LiveValue; slots?: Slots } | null {
    const before = this.earlier.get(this.keyOf(source));
    if (!before) return isAsked(source) ? null : { value: source === 'sky' ? SKY_FILLED : { source, colours: {} } };
    const { value, deviceId } = before;
    const device = deviceId === undefined ? undefined : this.ctx.store.getDevice(deviceId);
    if (!device) return { value };
    const { slot, slots } = placeFor(this.following, device, value.slot, this.taken, source);
    return { value: { ...value, slot }, slots };
  }

  private choose(how: string): void {
    if (how === 'fixed') { this.set(null); return; }
    const { value, slots } = this.begin(this.last.get(this.keyOf()) ?? 'sky') ?? { value: SKY_FILLED };
    this.set(value, slots);
  }

  private chooseSource(source: LiveSource): void {
    const now = this.followed!.value.source;
    this.refused = null;
    if (source === (this.picking ?? now)) return;
    this.picking = null;
    if (source === now) return;
    const first = this.begin(source);
    if (first) this.set(first.value, first.slots);
    else if (isAsked(source)) void this.pick(source);
  }

  private async pick(what: Asked): Promise<void> {
    this.query = '';
    this.refused = null;
    this.picking = what;
    await this.updateComplete;
    if (what === 'lamp' && await this.shadowRoot!.querySelector<MhLampPicker>('mh-lamp-picker')?.focusFirst()) return;
    const field = what === 'value' ? this.shadowRoot!.querySelector<MhTextField>('.list mh-text-field') : null;
    await field?.updateComplete;
    if (field) field.focus();
    else await this.focusOn('.back');
  }

  /** Nothing is chosen any more: the focus goes to what asked for it, or to what was chosen. */
  private async unpick(): Promise<void> {
    const { picking } = this;
    this.picking = null;
    this.refused = null;
    await this.updateComplete;
    await this.focusOn(this.followed?.value.source === picking ? '.what mh-button' : `[data-source="${picking}"]`);
  }

  private async focusOn(selector: string): Promise<void> {
    const button = this.shadowRoot!.querySelector<HTMLElement & { updateComplete?: Promise<unknown> }>(selector);
    await button?.updateComplete;
    button?.focus();
  }

  /** What was chosen counts: back to it, with the focus. Else the list stays, with why not above it. */
  private async afterChoice(counts: boolean): Promise<void> {
    if (!counts) return;
    await this.updateComplete;
    await this.unpick();
  }

  private takeLamp(deviceId: string): void {
    const device = this.ctx.store.getDevice(deviceId);
    if (!device) return;
    const { slot, slots } = placeFor(this.following, device, this.followed!.value.slot, this.taken, 'lamp');
    void this.afterChoice(this.set({ source: 'lamp', colours: {}, slot }, slots));
  }

  private takeNumber(device: Device | null, prop: string): void {
    const { value: now } = this.followed!;
    const before = now.source === 'value' ? now : this.earlier.get(this.keyOf('value'))?.value;
    const net = this.scope().read(NET);
    const cap = device ? device.capabilities[prop]! : { min: null, max: null, units: comparedIn(net, this.t) || null, value: valueOf(net) as number | null };
    const [from, to] = before?.prop === prop ? [before.from!, before.to!] : limitsFor(cap);
    const place = device && placeFor(this.following, device, now.slot, this.taken, 'device');
    void this.afterChoice(this.set({ source: 'value', colours: before?.colours ?? {}, ...(place ? { slot: place.slot } : {}), prop, from, to }, place?.slots));
  }

  private setMoment(moment: string, raw: string | null, field?: string): void {
    const { value } = this.followed!;
    const { [moment]: old, ...rest } = value.colours;
    const colour = raw === null ? null : checkLiveValue(this.name, raw);
    if (raw !== null && (colour === null || colour === old)) return;
    this.set({ ...value, colours: colour === null ? rest : { ...value.colours, [moment]: colour } }, undefined, field);
  }

  private toFixed(moment: string): void {
    // its button is about to go
    this.shadowRoot!.querySelector<HTMLElement>(`[data-moment="${moment}"] .change`)?.focus();
    this.setMoment(moment, null);
  }

  private setLimit(limit: Limit, text: string): void {
    this.typing = { field: limit, text };
    const { value } = this.followed!;
    const number = parseNumber(text);
    if (typeof number !== 'number' || this.limitProblem(limit) || number === value[limit]) return;
    this.set({ ...value, [limit]: number }, undefined, this.keyOf(limit));
  }

  /** What is wrong with a limit as it is typed now. */
  private limitProblem(limit: Limit): string | null {
    if (this.typing?.field !== limit) return null;
    const number = parseNumber(this.typing.text);
    if (typeof number !== 'number') return this.t('smart.pick.invalid');
    return number === this.followed!.value[limit === 'from' ? 'to' : 'from'] ? this.t('live.sameLimits') : null;
  }

  // ----- what there is now -----

  private scope(): ValueScope {
    const { store } = this.ctx;
    const snapshot = store.getSnapshot();
    const { locale } = this.t;
    return createScope({ place: 'note', slots: this.following.slots, now: new Date(), t: this.t, snapshot, getDevice: (id) => store.getDevice(id), get net() { return snapshot && houseNet(snapshot, locale); } });
  }

  private read({ slot, prop }: Given): ReturnType<ValueScope['read']> {
    return this.scope().read(prop === NET ? NET : `${slot}.${prop}`);
  }

  /** The number that is followed as a tile shows it; null while there is none. */
  private numberNow(value: Given): string | null {
    const read = this.read(value);
    return typeof valueOf(read) === 'number' ? formatted(read, [], this.t, new Date()) : null;
  }

  private momentName({ source }: Given, moment: string): string {
    return this.t(`live.${source}.${moment}` as MessageKey);
  }

  /** What is followed now, in a word or two; null while the house does not say. */
  private nowWords(value: LiveValue): string | null {
    const { sky, weather, south } = this.house;
    if (value.source === 'value') return this.numberNow(value);
    const blend: Blend | null = value.source === 'sky' ? sky : value.source === 'weather' ? weatherAt(weather, Date.now()) : seasonAt(new Date(), south);
    // between two moments it is the one that is nearest
    return blend && small(this.momentName(value, blend.share < 0.5 ? blend.from : blend.to), this.t);
  }

  /** Worked out once per state of the theme, not each time something of the house changes. */
  private measured: { of: readonly unknown[]; poor: PoorMoment[] } | null = null;
  private poor(): PoorMoment[] {
    const { file, following: { live: follows }, layer, name, seed } = this;
    const bySun = this.house.bySun === true;
    const of = [file, follows, layer, name, seed, bySun];
    if (!this.measured?.of.every((part, i) => part === of[i])) this.measured = { of, poor: poorMoments({ file, live: follows, layer, name, seed, bySun }) };
    return this.measured!.poor;
  }

  // ----- how it is drawn -----

  /** The devices of the house with a number, each with where it is. */
  private numbers(): ZoneGroup[] {
    const snapshot = this.ctx.store.getSnapshot();
    if (!snapshot) return [];
    return deviceList(snapshot, NO_BOARD, this.query, this.t)
      .map((group) => ({ ...group, devices: group.devices.filter(({ values }) => values.some(({ numeric }) => numeric)) })).filter(({ devices }) => devices.length > 0);
  }

  private renderPicking(what: Asked) {
    const { t } = this;
    const snapshot = this.ctx.store.getSnapshot();
    const net = what === 'value' ? this.numberNow({ source: 'value', prop: NET }) ?? (snapshot && houseNet(snapshot, t.locale) ? t('value.none') : null) : null;
    return html`<div class="head"><mh-button class="back" variant="icon" label=${t('picker.back')} @click=${() => this.unpick()}><mh-icon name="arrow_back"></mh-icon></mh-button><h3 id="which">${t(what === 'lamp' ? 'live.lamp' : 'live.valueOf')}</h3></div>
      ${what === 'lamp' ? html`<mh-lamp-picker role="group" aria-labelledby="which" .t=${t} .snapshot=${snapshot}
          @lamp=${(e: CustomEvent<{ deviceId: string }>) => { e.stopPropagation(); this.takeLamp(e.detail.deviceId); }}></mh-lamp-picker>`
        : html`<div class="list" role="group" aria-labelledby="which">
          <mh-text-field label=${t('add.search')} placeholder=${t('add.search')} icon="search" type="search" quiet .value=${this.query}
            @input=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.query = e.detail.value; }} @submit=${(e: Event) => e.stopPropagation()}></mh-text-field>
          ${net === null ? nothing : html`<div class="row net"><mh-icon name="bolt"></mh-icon><span class="label">${t('live.valueNet')} <small>${net}</small></span>
            <mh-button variant="tonal" small label=${t('values.pick', { name: t('live.valueNet') })} @click=${() => this.takeNumber(null, NET)}>${t('picker.choose')}</mh-button></div>`}
          <mh-device-list mode="choose" numericOnly .t=${t} .groups=${this.numbers()} @expand=${(e: Event) => e.stopPropagation()}
            @choose=${(e: CustomEvent<{ deviceId: string; capabilityId: string }>) => { e.stopPropagation(); const device = this.ctx.store.getDevice(e.detail.deviceId); if (device) this.takeNumber(device, e.detail.capabilityId); }}></mh-device-list></div>`}`;
  }

  /** What a lamp gives now, in words. */
  private lampWords(device: Device | undefined): string {
    const { t } = this;
    const stand = lampStand(device);
    if (stand === 'plain') return t('live.lampNoColour');
    return typeof stand === 'string' ? t('live.nowNone') : t('live.lampNow', { colour: t(`colour.${colourWord(lampSeed(stand))}`) });
  }

  /** The lamp or the number that is followed, with a button for another one. */
  private renderWhat(value: LiveValue) {
    const { t, ctx, following: { slots } } = this;
    const lamp = value.source === 'lamp';
    const binding = bindingOf(slots, value.slot);
    const waits = binding === undefined && value.prop !== NET;
    const name = givenWords(value, slots, ctx);
    const now = waits ? t('slots.empty') : lamp ? this.lampWords(ctx.store.getDevice(binding!.deviceId)) : this.numberNow(value) ?? t('live.nowNone');
    return html`<div class="row what"><mh-icon name=${lamp ? 'lightbulb' : value.prop === NET ? 'bolt' : binding ? chosenWords(binding, ctx).icon : 'link_off'}></mh-icon><span class="label">${name} <small>${now}</small></span>
      ${this.house.slots ? html`<mh-button variant="tonal" small label=${waits ? t('values.pick', { name }) : t('valueSlots.changeOf', { name })} @click=${() => this.pick(lamp ? 'lamp' : 'value')}>${t(waits ? 'picker.choose' : 'tileSettings.change')}</mh-button>` : nothing}</div>`;
  }

  private renderLimits(value: LiveValue) {
    const { t, typing } = this;
    const unit = comparedIn(this.read(value), t);
    return html`<div class="limits">${(['from', 'to'] as const).map((limit) => {
      const problem = this.limitProblem(limit);
      return html`<mh-text-field label=${`${t(`live.${limit}`)}${unit ? ` (${unit})` : ''}`} .value=${typing?.field === limit ? typing.text : numberText(value[limit], t)}
        state=${problem ? 'error' : 'idle'} help=${problem ?? ''} @input=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.setLimit(limit, e.detail.value); }}></mh-text-field>`;
    })}</div>`;
  }

  private renderMoment(value: LiveValue, at: ValueLayer, moment: string, counts: boolean) {
    const { t, tokens, trial, typing } = this;
    const name = this.momentName(value, moment);
    const own = Object.hasOwn(value.colours, moment) ? value.colours[moment]! : null;
    const colour = own ?? this.shown;
    const open = this.moment === moment;
    const tried = trial?.name === this.name && trial.layer === at && trial.moment === moment;
    const field = `hex:${moment}`;
    const plain = (entryOf(this.name)?.kind as { plain?: boolean } | undefined)?.plain === true;
    const poor = this.poor().filter((one) => one.moment === moment).map(({ mode, how }) => {
      const advice = how === 'tooDark' && !goneBySun(value, moment, mode) ? 'live.tooDarkStill' : `live.${how}` as const;
      return `${this.layer === 'both' ? `${t(`theme.mode.${mode}`)}: ` : ''}${t(advice, { moment: name })}`;
    });
    return html`<li data-moment=${moment}><i data-colour=${swatchOf(colour, tokens)}></i><span class="text"><span class="name">${name}</span><span class="value">${colour}</span></span>
      <span class="acts"><button class="option change" aria-label=${t('live.changeName', { moment: name })} aria-expanded=${open ? 'true' : 'false'} @click=${() => { this.moment = open ? null : moment; }}>${t('live.change')}</button>
      <button class="option try" aria-label=${t('live.tryName', { moment: name })} aria-pressed=${tried ? 'true' : 'false'} aria-disabled=${counts ? nothing : 'true'} aria-describedby=${counts ? nothing : 'nowhere'}
        @click=${() => { if (counts) this.dispatchEvent(new CustomEvent<{ trial: Trial | null }>('live-try', { detail: { trial: tried ? null : { layer: at, name: this.name, moment } } })); }}><mh-icon name="visibility"></mh-icon>${t('live.try')}</button></span>
      <div class="told" aria-live="polite">${poor.map((text) => html`<p class="poor"><mh-icon name="warning"></mh-icon><span>${text}</span></p>`)}</div>
      ${open ? html`<div class="open">${renderColourPick({
        t, label: name, shown: colour, tokens, plain, typing: typing?.field === field ? typing.text : null, choose: (raw) => this.setMoment(moment, raw),
        type: (text) => { this.typing = { field, text }; this.setMoment(moment, text, this.keyOf(moment)); },
      })}${own === null ? nothing : html`<mh-button variant="text" small label=${t('values.resetName', { name })} @click=${() => this.toFixed(moment)}><mh-icon name="restart_alt"></mh-icon>${t('values.reset')}</mh-button>`}</div>` : nothing}</li>`;
  }

  private renderFollowed({ value, at }: { value: LiveValue; at: ValueLayer }) {
    const { t, picking } = this;
    const { source } = value;
    const { still } = this.house;
    // the other one of light and dark is on the dashboard, or that has a value of its own
    const counts = !still && followedIn(this.following.live, styleOf(this.file), this.mode)[this.name] === value;
    const now = source === 'lamp' ? null : this.nowWords(value);
    return html`<h3 id="what">${t('live.what')}</h3>
      <div class="options" role="group" aria-labelledby="what">${SOURCES.filter((one) => one === source || !isAsked(one) || this.house.slots).map((one) => html`<button class="option" data-source=${one} aria-pressed=${one === (picking ?? source) ? 'true' : 'false'} @click=${() => this.chooseSource(one)}>${t(`live.source.${one}`)}</button>`)}</div>
      ${picking ? this.renderPicking(picking) : html`${isAsked(source) ? this.renderWhat(value) : nothing}${source === 'value' ? this.renderLimits(value) : nothing}
        ${source === 'lamp' ? nothing : html`<h3 id="moments">${t('live.perMoment')}</h3>
          <ul aria-labelledby="moments">${LIVE_MOMENTS[source].map((moment) => this.renderMoment(value, at, moment, counts))}</ul>
          ${counts ? nothing : html`<p class="nowhere" id="nowhere">${still ? t(still) : t('live.tryNowhere', { mode: small(t(`theme.mode.${this.mode}`), t) })}</p>`}`}
        <mh-note icon=${source === 'sky' ? 'sunny' : 'info'}>${source === 'lamp' ? nothing : `${now === null ? t('live.nowNone') : t('live.now', { moment: now })} `}${t('live.never')}</mh-note>`}`;
  }

  override render() {
    const { t, following, house, trial } = this;
    if (!house) return html`<slot></slot>`;
    const { followed } = this;
    const full = followed ? null : this.against(withFollowed(following, this.layer, this.name, SKY_FILLED));
    const said = this.refused ?? full;
    const tried = followed && trial?.name === this.name && trial.layer === followed.at ? small(this.momentName(followed.value, trial.moment), t) : null;
    return html`<h3>${t('live.this')}</h3>
      <mh-choice-group label=${t('live.this')} .options=${[{ id: 'fixed', label: t('live.fixed') }, { id: 'follows', label: t('live.follows'), disabled: full !== null }]} .value=${live(followed ? 'follows' : 'fixed')}
        @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.choose(e.detail.value); }}></mh-choice-group>
      ${said ? html`<p class="full" role="status">${said}</p>` : nothing}
      ${followed ? this.renderFollowed(followed) : html`<slot></slot>`}
      <p class="unseen" aria-live="polite">${tried === null ? '' : t('live.trying', { moment: tried })}</p>`;
  }
}

if (!customElements.get('mh-live-value')) customElements.define('mh-live-value', MhLiveValue);

declare global {
  interface HTMLElementTagNameMap { 'mh-live-value': MhLiveValue }
}
