import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import { isDeviceTile, type CapRef, type Dashboard, type DeviceTileSpec, type GestureAction, type Section, type TapAction, type TileSpec } from '../../dashboard/types';
import { isButton } from '../../homey/buttons';
import { offeredFlows } from '../../homey/flows';
import type { Translate } from '../../i18n';
import { smartOf } from '../../layout/smart';
import { ROOMS_ID, type HubLayout, type SectionLayout, type TileLayout } from '../../layout/types';
import { canFill } from '../../plan/area';
import { setCorner, setPart, type PartChange, type PlanPart } from '../../plan/draw';
import { LEAST_ITEM } from '../../plan/furniture';
import { boxOfThing, changeOf, moveThing, settledNow, spotAt, type PlanNow, type PlanThing } from '../../plan/parts';
import { PLAN_LIMITS, type PlanDoor, type PlanFloor, type PlanItem, type PlanRoom, type PlanRoomTap, type PlanSpot } from '../../plan/types';
import { NO_ROOM, roomsOf, zoneIcon } from '../../rooms/rooms';
import { roomIdOf } from '../../rooms/zones';
import { gesturesOf, type Gesture, type Gestures } from '../../smart/gestures';
import type { UiContext } from '../app/context';
import type { IconName } from '../icons/icons';
import { lookFor, PlanModel, type PointView } from '../model/plan-view';
import { popupChoices, type PopupFrom, type PopupGroup } from '../model/popup-view';
import { hasList, popupLabel, type TapList } from '../model/smart-settings';
import { tileView } from '../model/tile-view';
import type { ChoiceOption } from '../parts/choice-group';
import { focusables } from '../parts/focus-trap';
import { sharedStyles } from '../parts/shared-styles';
import { pickListStyles } from './device-list';
import { panelStyles } from './panel-styles';
import { floorName, type PlanEditDetail, type PlanWhere } from './plan-floors';
import { changed, heardAgain, partStyles, PlanFields, PlanPanelPart, withSpot, type PlanChange, type PlanOutlineDetail, type PlanSpotDetail } from './plan-parts/part';
import { SPOT_AREA } from './plan-parts/spot-area';
import { SPOT_TEXT } from './plan-parts/spot-text';
import type { PlanLinkDetail } from './plan-parts/link-rooms';
import '../parts/button';
import '../parts/choice-group';
import '../parts/icon';
import '../parts/radio-list';
import '../parts/switch';
import '../parts/text-field';
import './plan-parts/door-part';
import './plan-parts/link-rooms';
import './plan-parts/shape-part';
import './plan-parts/spot-area';
import './plan-parts/spot-text';
import './plan-parts/words-part';
import './smart-parts';
import { guardKind, type MhGesturePart, type SetGesture } from './smart-parts';

// The panel beside a floor plan of what is chosen on it: a point, a room, a door, furniture, a shape or a text.

/** A strip of light, in units, until somebody says how long it is. */
const STRIP = 200;
/** What nothing of a list is, where one can be chosen from it. */
const NONE = '';
const NONE_LINKED: PlanLinkDetail['made'] = [];

/** The lists that a choice opens in the place of everything else; those of a gesture are of the tile. */
type Stand = TapList | 'zone' | 'contact' | 'floor' | 'room-board' | 'room-popup' | 'link';
/** What has the focus again when a list closes; of a gesture its part knows. */
const OPENERS: Readonly<Record<Exclude<Stand, TapList>, string>> = { zone: '#zone', contact: '#contact', floor: '#more', 'room-board': '#tap', 'room-popup': '#tap', link: 'mh-plan-link-rooms' };

const isSame = (a: PlanThing | null, b: PlanThing | null): boolean => a?.kind === b?.kind && a?.id === b?.id;
const between = (least: number, most: number, value: number): number => Math.min(most, Math.max(least, value));
/** As if its devices can be reached: what there is to choose does not go by that. */
const inReach = (ctx: UiContext): UiContext => ({ ...ctx, store: { ...ctx.store, getDevice: (id) => { const device = ctx.store.getDevice(id); return device && { ...device, available: true }; } } });

/** One thing to choose: `small` is what goes with its name, `now` that it is what is chosen already. */
export interface PlanPick { id: string; icon: IconName; name: string; small?: string | undefined; now?: boolean }

/** A list to choose one thing from; reports `pick` { id }. */
export class MhPlanList extends LitElement {
  static override properties = { picks: { attribute: false } };

  declare picks: readonly PlanPick[];

  constructor() {
    super();
    this.picks = [];
  }

  static override styles = [sharedStyles, pickListStyles, css`.row-main > mh-icon { flex: none; color: var(--c-primary); --icon-size: var(--icon-m); }`];

  override render() {
    return html`<div class="list">${this.picks.map(({ id, icon, name, small, now }) => html`<div class="row"><button class="row-main" aria-current=${now ? 'true' : nothing}
      @click=${() => { this.dispatchEvent(new CustomEvent('pick', { detail: { id }, bubbles: true, composed: true })); }}>
      <span class="icon"><mh-icon name=${icon}></mh-icon></span><span class="text">${name}${small ? html` <small>${small}</small>` : nothing}</span>${now ? html`<mh-icon name="check"></mh-icon>` : nothing}</button></div>`)}</div>`;
  }
}

/**
 * All that can be set of the one thing that is chosen on a floor plan. Every choice, and every key that makes something in a
 * field, is told at once as `plan-edit` { edit, group?, said? }, where `group` makes one step back of what is typed in one field;
 * `plan-no` { no, group? } says why something cannot be. `plan-off` asks to take it away, and `plan-more` { floor } for another place of
 * its tile on that floor. What is chosen from a long list opens that in the place of the rest, with a way back.
 */
export class MhPlanProps extends LitElement {
  static override properties = {
    section: { attribute: false }, layout: { attribute: false }, dashboard: { attribute: false }, now: { attribute: false }, floor: { type: String }, thing: { attribute: false },
    point: { attribute: false }, where: { attribute: false }, ctx: { attribute: false }, drawing: { type: Boolean },
    stand: { state: true }, gesture: { state: true }, wantsArea: { state: true }, wantsText: { state: true }, said: { state: true },
  };

  /** The section as it is drawn. */
  declare section: Section | null;
  declare layout: HubLayout | null;
  /** The dashboard that is made by itself, for what can be opened as a pop-up. */
  declare dashboard: Dashboard | null;
  /** The plan with the places of all tiles, as it is seen. */
  declare now: PlanNow | null;
  /** The floor it stands on, by its id. */
  declare floor: string;
  declare thing: PlanThing | null;
  /** What a point shows. */
  declare point: PointView | null;
  declare where: PlanWhere | null;
  declare ctx: UiContext | null;
  /** An outline is being drawn for the point, also when another panel asked for it. */
  declare drawing: boolean;
  /** The list that is open; null: all that there is to set. */
  private declare stand: Stand | null;
  private declare gesture: Gesture;
  /** It was chosen that an area takes the colour of a point, and there is none yet. */
  private declare wantsArea: boolean;
  /** A text of ones own was chosen, and nothing of it could be stored yet. */
  private declare wantsText: boolean;
  /** What came of the last button, for a screen reader. */
  private declare said: string;

  /** Of the values that a point could show, whatever it shows now. */
  private readonly model = new PlanModel();
  private shown: PlanThing | null = null;
  /** The point had a text of ones own when it was drawn last. */
  private labelled = false;
  private readonly fields = new PlanFields(this, { now: () => this.now, thing: () => this.thing, t: () => this.t, put: (to, group) => { this.put(to, group); } });
  /** What was linked last in the list of all rooms, for as long as the same thing is chosen. */
  private linked: { of: PlanThing | null; made: PlanLinkDetail['made'] } | null = null;

  /** What there is of each kind, one line for each. */
  private readonly parts: { readonly [K in PlanThing['kind']]: (id: string, floor: PlanFloor) => TemplateResult | typeof nothing } = {
    point: (id) => this.renderPoint(id),
    room: (id, { rooms }) => this.found(rooms, id, (room) => this.renderRoom(room)),
    door: (id, { doors }) => this.found(doors, id, (door) => this.renderDoor(door)),
    item: (id, { items }) => this.found(items, id, (item) => this.renderItem(item)),
    shape: (_id, { id }) => html`<mh-plan-shape-part .now=${this.now} .floor=${id} .thing=${this.thing} .ctx=${this.ctx}></mh-plan-shape-part>${this.renderPlace()}`,
    text: (_id, { id }) => html`<mh-plan-words-part .now=${this.now} .floor=${id} .thing=${this.thing} .ctx=${this.ctx}></mh-plan-words-part>${this.renderPlace()}`,
  };

  constructor() {
    super();
    this.section = null;
    this.layout = null;
    this.dashboard = null;
    this.now = null;
    this.floor = '';
    this.thing = null;
    this.point = null;
    this.where = null;
    this.ctx = null;
    this.drawing = false;
    this.stand = null;
    this.gesture = 'tap';
    this.wantsArea = this.wantsText = false;
    this.said = '';
  }

  static override styles = [sharedStyles, panelStyles, partStyles, css`
    :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-20); }
    .stand { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-8); }
    .chosen { display: flex; align-items: center; gap: var(--space-12); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); }
    .chosen > mh-icon { flex: none; color: var(--c-on-surface-variant); --icon-size: var(--icon-l); }
    .grow { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .back { display: flex; align-items: center; gap: var(--space-4); }
    .back h3 { margin: 0; }
  `];

  protected override willUpdate(changes: PropertyValues): void {
    const spot = this.thing?.kind === 'point' && this.now ? spotAt(this.now, this.thing.id)?.spot : undefined;
    const labelled = spot?.label !== undefined;
    // it is there, or nothing came of what was drawn
    if (spot?.look === 'area' || (changes.has('drawing') && !this.drawing)) this.wantsArea = false;
    // a text that was made empty is still being written
    if (labelled && !this.labelled) this.wantsText = false;
    this.labelled = labelled;
    if (!changes.has('thing') || isSame(this.shown, this.thing)) return;
    this.shown = this.thing;
    [this.stand, this.wantsArea, this.wantsText, this.said, this.gesture] = [null, false, false, '', 'tap'];
  }

  // ----- what it is about -----

  private get t(): Translate {
    return this.ctx!.t;
  }

  private get floorShown(): PlanFloor | undefined {
    return this.now?.view.floors.find(({ id }) => id === this.floor);
  }

  private get stored(): SectionLayout | undefined {
    return this.layout?.dashboards.find(({ id }) => id === this.where?.dashboardId)?.sections?.find(({ id }) => id === this.where?.sectionId);
  }

  private get boards(): readonly { id: string; name: string }[] {
    return this.ctx!.widgets?.boards() ?? [];
  }

  private found<T extends { id: string }>(parts: readonly T[], id: string, render: (part: T) => TemplateResult): TemplateResult | typeof nothing {
    const part = parts.find((one) => one.id === id);
    return part ? render(part) : nothing;
  }

  /** The name of a room of the hub; null when it is gone. */
  private zoneName(id: string): string | null {
    const zones = this.ctx!.store.getSnapshot()?.zones ?? {};
    return Object.hasOwn(zones, id) ? zones[id]!.name.trim() || this.t('rooms.unnamed') : null;
  }

  /** What can be opened as a pop-up from here. */
  private popups(from: PopupFrom, gesture?: Gesture): PopupGroup[] {
    const { layout, dashboard, ctx } = this;
    const snapshot = ctx!.store.getSnapshot();
    return layout && snapshot ? popupChoices({ layout, dashboard, snapshot, t: this.t }, from, gesture) : [];
  }

  // ----- telling of a change -----

  private report(type: string, detail?: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  private edit(edit: PlanEditDetail['edit'], group?: string, said?: string): void {
    this.report('plan-edit', { edit, ...(group ? { group } : {}), ...(said ? { said } : {}) } satisfies PlanEditDetail);
  }

  /** The plan from now on, or why it cannot be so. */
  private put(to: PlanChange, group?: string, said?: string): void {
    const { now, where } = this;
    if (!now || !where) return;
    const change = typeof to === 'string' ? null : changeOf(now, settledNow(now, to));
    if (typeof to === 'string') this.report('plan-no', { no: to, group });
    else if (change) this.edit({ type: 'set-plan', ...where, ...change }, group, said);
    // what was chosen and is not taken goes back to what it was
    this.requestUpdate();
  }

  private set<K extends PlanPart['kind']>(kind: K, id: string, change: PartChange<K>, group?: string): void {
    const { now } = this;
    if (now) this.put(changed(now, setPart(now.view, this.floor, { kind, id }, change, now.spots)), group);
  }

  private setSpot(id: string, change: PlanSpotDetail['change'], group?: string, said?: string): void {
    if (this.now) this.put(withSpot(this.now, id, change), group, said);
  }

  /** The outline that is drawn for the point is not needed any more. */
  private stopDrawing(): void {
    this.report('plan-outline', { done: null } satisfies PlanOutlineDetail);
  }

  /** What a part of its own makes of the point. One that is not taken as an area is not shown as one either. */
  private async onSpot(event: CustomEvent<PlanSpotDetail>, id: string): Promise<void> {
    event.stopPropagation();
    const { change, group, said } = event.detail;
    if ('label' in change && !change.label) this.wantsText = true;
    this.setSpot(id, change, group, said);
    if (!('look' in change)) return;
    this.stopDrawing();
    await this.updateComplete;
    this.wantsArea = false;
  }

  // ----- the lists -----

  private async open(stand: Stand): Promise<void> {
    this.stand = stand;
    await this.updateComplete;
    this.shadowRoot?.querySelector<HTMLElement>('.back mh-button')?.focus();
  }

  /** Back to all that there is to set, with the focus on what opened the list; not when something else was chosen meanwhile. */
  private async toMain(): Promise<void> {
    const { stand: from, thing } = this;
    if (from === null) return;
    this.stand = null;
    await this.updateComplete;
    if (!this.isConnected || !isSame(thing, this.thing) || this.stand !== null) return;
    if (!hasList(from)) { this.shadowRoot?.querySelector<HTMLElement>(OPENERS[from])?.focus(); return; }
    const part = this.shadowRoot?.querySelector<MhGesturePart>('mh-gesture-part');
    await part?.focusOn(from);
    part?.show(from);
  }

  /** Into the first field of what is chosen, with everything in it selected, so that typing begins anew. */
  async toField(): Promise<void> {
    const parts = await this.drawn();
    const field = [...parts.map((part) => part.renderRoot), this.renderRoot].flatMap((root) => root.querySelector('mh-text-field') ?? [])[0];
    await field?.updateComplete;
    field?.focus();
    field?.shadowRoot?.querySelector('input')?.select();
  }

  /** Takes the focus to what comes first here. */
  async toFirst(): Promise<void> {
    await this.drawn();
    focusables(this.renderRoot as ShadowRoot)[0]?.focus();
  }

  /** The parts of it, once those are drawn as well. */
  private async drawn(): Promise<PlanPanelPart[]> {
    await this.updateComplete;
    const parts = [...this.renderRoot.children].filter((part) => part instanceof PlanPanelPart);
    await Promise.all(parts.map((part) => part.updateComplete));
    return parts;
  }

  /** What is chosen is let go of while somebody may still be typing in it. `now`: how the plan is by then. */
  leaveField(now: PlanNow): void {
    this.renderRoot.querySelector('mh-plan-words-part')?.leaveField(now);
  }

  private readonly onStandKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    void this.toMain();
  };

  private picks(picks: readonly PlanPick[], choose: (id: string) => void): TemplateResult {
    return html`<mh-plan-list .picks=${picks} @pick=${(event: CustomEvent<{ id: string }>) => { event.stopPropagation(); choose(event.detail.id); void this.toMain(); }}></mh-plan-list>`;
  }

  /** What a list is called, and the list. */
  private standOf(stand: Stand, id: string, floor: PlanFloor): [heading: string, list: TemplateResult] | null {
    const { t } = this;
    const room = floor.rooms.find((one) => one.id === id);
    const door = floor.doors.find((one) => one.id === id);
    const tap = (event: CustomEvent<{ tap: TapAction }>): void => { event.stopPropagation(); this.set('room', id, { tap: event.detail.tap as PlanRoomTap }); void this.toMain(); };
    switch (stand) {
      case 'zone': return room ? [t('plan.room.zone'), this.renderZones(room)] : null;
      case 'room-board': return [t('plan.room.tap'), html`<mh-place-picker .t=${t} .boards=${this.boards.filter((board) => board.id !== ROOMS_ID)} @choose-tap=${tap}></mh-place-picker>`];
      case 'room-popup': return [t('plan.room.tap'), html`<mh-popup-picker .t=${t} .groups=${this.popups({ sectionId: this.where!.sectionId, roomId: id })} @choose-tap=${tap}></mh-popup-picker>`];
      case 'contact': return door ? [t('plan.door.contact'), this.renderContacts(door)] : null;
      case 'floor': return [t('plan.more'), this.renderFloors()];
      // it has a way back of its own
      case 'link': return null;
      default: return this.gestureStand(stand, id);
    }
  }

  private renderStand([heading, list]: [string, TemplateResult]): TemplateResult {
    return html`<div class="stand" role="group" aria-label=${heading} @keydown=${this.onStandKey}>
      <div class="back"><mh-button variant="icon" label=${this.t('picker.back')} @click=${() => { void this.toMain(); }}><mh-icon name="arrow_back"></mh-icon></mh-button><h3>${heading}</h3></div>${list}</div>`;
  }

  // ----- parts of the panel -----

  private renderGroup(title: string, options: ChoiceOption[], value: string, choose: (id: string) => void, more: TemplateResult | typeof nothing = nothing): TemplateResult {
    return html`<section><h3>${title}</h3><mh-choice-group wrap ?fit=${options.length > 4} label=${title} .value=${live(value)} .options=${options}
      @change=${(event: CustomEvent<{ value: string }>) => { event.stopPropagation(); choose(event.detail.value); }}></mh-choice-group>${more}</section>`;
  }

  private renderSwitch(title: string, text: string, on: boolean, choose: (on: boolean) => void): TemplateResult {
    return html`<div class="row"><span class="label">${title}${text ? html`<small>${text}</small>` : nothing}</span><mh-switch label=${title} .checked=${live(on)}
      @change=${(event: CustomEvent<{ checked: boolean }>) => { event.stopPropagation(); choose(event.detail.checked); }}></mh-switch></div>`;
  }

  /** What is chosen from a list, with a way to that. */
  private renderPicked(stand: Stand, id: string, about: string, icon: IconName, value: string): TemplateResult {
    const { t } = this;
    const change = t('tileSettings.change');
    return html`<div class="chosen"><mh-icon name=${icon}></mh-icon><span class="grow">${value}</span>
      <mh-button id=${id} variant="tonal" small label=${t('tile.join', { a: about, b: change })} @click=${() => { void this.open(stand); }}>${change}</mh-button></div>`;
  }

  /** Where it stands; `size`: how large it is too, and `more` what goes with that. */
  private renderPlace({ size, more = nothing }: { size?: (from: PlanNow, w: number, h: number) => PlanChange; more?: TemplateResult | typeof nothing } = {}): TemplateResult {
    const { t, thing } = this;
    const box = thing && this.now && boxOfThing(this.now, this.floor, thing);
    if (!box) return html``;
    const at = (from: PlanNow, x: number | null, y: number | null): PlanChange => {
      const stood = boxOfThing(from, this.floor, thing);
      return stood ? moveThing(from, this.floor, thing, [x ?? stood.x, y ?? stood.y]) : 'gone';
    };
    const as = (from: PlanNow, w: number | null, h: number | null): PlanChange => {
      const was = boxOfThing(from, this.floor, thing);
      return was && size ? size(from, w ?? was.w, h ?? was.h) : 'gone';
    };
    return html`<section><h3>${t('plan.place')}</h3><div class="rows"><div class="fields">
      ${this.fields.number(t('plan.place.x'), box.x, (from, value) => at(from, value, null))}${this.fields.number(t('plan.place.y'), box.y, (from, value) => at(from, null, value))}
      ${size ? html`${this.fields.number(t('plan.place.w'), box.w, (from, value) => as(from, value, null))}${this.fields.number(t('plan.place.h'), box.h, (from, value) => as(from, null, value))}` : nothing}
    </div>${more}</div></section>`;
  }

  /** The floor that something leads to; not where there is no other one. */
  private renderTo(to: string | undefined, choose: (to: string | null) => void): TemplateResult | typeof nothing {
    const { t } = this;
    const { view } = this.now!;
    const others = view.floors.filter(({ id }) => id !== this.floor);
    if (others.length === 0) return nothing;
    const title = t('plan.door.to');
    return html`<section><h3>${title}</h3><div class="row stack"><mh-radio-list label=${title} .value=${live(to ?? NONE)}
      .options=${[{ id: NONE, label: t('plan.door.nowhere') }, ...others.map((floor) => ({ id: floor.id, label: floorName(view, floor, t) }))]}
      @change=${(event: CustomEvent<{ value: string }>) => { event.stopPropagation(); choose(event.detail.value === NONE ? null : event.detail.value); }}></mh-radio-list></div></section>`;
  }

  // ----- a point -----

  private renderPoint(id: string): TemplateResult | typeof nothing {
    const { t, point, now } = this;
    const found = now && spotAt(now, id);
    if (!found || !point) return nothing;
    const { spec } = point;
    if (!spec) return this.renderPlace();
    const device = isDeviceTile(spec) ? this.ctx!.store.getDevice(spec.deviceId) : undefined;
    const lamp = lookFor(spec, device) === 'dot';
    const able = this.ableTo(id, found.spot);
    const { look, label, text = 'name' } = found.spot;
    const area = SPOT_AREA && (look === 'area' || this.wantsArea || this.drawing);
    const shown = area ? 'area' : point.look;
    const looks = (['dot', 'icon', 'area', 'value'] as const).filter((one) => one === shown || one === 'icon' || (one === 'dot' ? lamp : one === 'area' ? SPOT_AREA : able.value));
    const fills = canFill(spec, device);
    // what is in the pill of a value is not under it as well
    const values = able.value && point.look !== 'value';
    const own = SPOT_TEXT && (label !== undefined || this.wantsText);
    const under = own ? 'own' : values || text === 'name' || text === 'none' ? text : text === 'both' ? 'name' : 'none';
    const part = { now: this.now, floor: this.floor, thing: this.thing, ctx: this.ctx };
    const onSpot = (event: CustomEvent<PlanSpotDetail>): void => { void this.onSpot(event, id); };
    return html`
      ${this.renderGroup(t('plan.look'), looks.map((one) => ({ id: one, label: t(`plan.look.${one}`), ...(one === 'area' && !fills ? { disabled: true } : {}) })), shown,
        (one) => {
          this.wantsArea = one === 'area';
          if (one === 'area') return;
          this.setSpot(id, { look: one as PointView['look'], area: undefined });
          this.stopDrawing();
        }, html`${able.real ? html`<p class="help">${t('plan.look.real')}</p>` : nothing}${SPOT_AREA && !fills ? html`<p class="help">${t('plan.area.cannot')}</p>` : nothing}`)}
      ${area ? html`<mh-plan-spot-area .now=${part.now} .floor=${part.floor} .thing=${part.thing} .point=${point} .ctx=${part.ctx} .drawing=${this.drawing} @plan-spot=${onSpot}></mh-plan-spot-area>` : nothing}
      ${area ? nothing : this.renderGroup(t('plan.size'), (['small', 'normal', 'large'] as const).map((size) => ({ id: size, label: t(`plan.size.${size}`) })), point.size,
        (size) => { this.setSpot(id, { size: size === 'normal' ? undefined : size as 'small' | 'large' }); })}
      ${this.renderGroup(t('plan.text'), (['name', ...(values ? ['value', 'both'] as const : []), 'none', ...(SPOT_TEXT ? ['own'] as const : [])] as const).map((one) => ({ id: one, label: t(`plan.text.${one}`) })), under,
        (one) => {
          this.wantsText = one === 'own';
          if (one !== 'own') this.setSpot(id, { text: one === 'name' ? undefined : one as PlanSpot['text'], label: undefined });
        })}
      ${own ? html`<mh-plan-spot-text .now=${part.now} .floor=${part.floor} .thing=${part.thing} .point=${point} .ctx=${part.ctx} @plan-spot=${onSpot}></mh-plan-spot-text>` : nothing}
      ${this.renderPlace()}
      ${this.renderGestures(spec)}
      ${lamp && !area ? this.renderLight(id, found.spot, point) : nothing}`;
  }

  /** What there is to say of this tile: a value, and a state that is always there. */
  private ableTo(id: string, spot: PlanSpot): { value: boolean; real: boolean } {
    const { section, now, ctx } = this;
    const { tileId } = spotAt(now!, id)!;
    const [as] = section ? this.model.points({ ...section, plan: { view: now!.view, spots: { [tileId]: [{ ...spot, look: 'value' }] }, gone: [] } }, this.floor, inReach(ctx!), true) : [];
    return { value: as?.look === 'value', real: !!as?.real };
  }

  private renderLight(id: string, { strip, glow }: PlanSpot, { look }: PointView): TemplateResult {
    const { t } = this;
    const { w, h } = this.floorShown!;
    const long = (length: number, turn: 0 | 90): PlanSpot['strip'] => ({ length: between(LEAST_ITEM, turn === 90 ? h : w, length), turn });
    const shape = !strip ? 'round' : strip.turn === 90 ? 'upright' : 'across';
    return html`<section><h3>${t('plan.light')}</h3><div class="rows">
      ${this.renderSwitch(t('plan.light.glow'), '', glow !== false, (on) => { this.setSpot(id, { glow: on ? undefined : false }); })}
      ${look === 'dot' ? html`<div class="row stack"><span class="label" aria-hidden="true">${t('plan.light.shape')}</span><mh-radio-list label=${t('plan.light.shape')} .value=${live(shape)} .options=${(['round', 'across', 'upright'] as const).map((one) => ({ id: one, label: t(`plan.light.${one}`) }))}
          @change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            const { value } = event.detail;
            this.setSpot(id, { strip: value === 'round' ? undefined : long(strip?.length ?? STRIP, value === 'upright' ? 90 : 0) });
          }}></mh-radio-list></div>
        ${strip ? this.fields.number(t('plan.light.length'), strip.length, (from, value) => withSpot(from, id, { strip: long(value, strip.turn) })) : nothing}` : nothing}
    </div></section>`;
  }

  // ----- what its tile does -----

  /** The tile of a point as it is stored, and its spec. */
  private tileOf(id: string): { tile: TileLayout; spec: DeviceTileSpec } | null {
    const found = this.now && spotAt(this.now, id);
    const tile = this.stored?.tiles.find((one) => one.id === found?.tileId);
    return tile && isDeviceTile(tile.spec) ? { tile, spec: tile.spec } : null;
  }

  /** The flows a gesture can start: the buttons of the app's flow card always, the rest with the right to. */
  private startable() {
    const ctx = this.ctx!;
    const snapshot = ctx.store.getSnapshot();
    const { canStartFlows } = ctx.status();
    return snapshot ? offeredFlows(snapshot).filter((flow) => isButton(flow.id) || canStartFlows) : [];
  }

  /**
   * What the gestures do, whatever is with the device at the moment: on a red tile every gesture with a choice of its own
   * opens the window, and on one that cannot be reached they all do.
   */
  private gesturesNow(tile: TileLayout, spec: DeviceTileSpec): Gestures {
    const { store, popups } = this.ctx!;
    const snapshot = store.getSnapshot();
    const device = store.getDevice(spec.deviceId);
    const view = tileView(spec, device && { ...device, available: true }, this.t);
    return gesturesOf({ ...spec, ...smartOf(tile, spec) }, view.state === 'danger' ? { ...view, state: 'neutral' } : view, device, {
      boards: [...this.boards], flows: snapshot?.flows ?? [], zones: Object.fromEntries(Object.values(snapshot?.zones ?? {}).map((zone) => [zone.id, zone.name])),
      popup: (target) => popups?.name(target) ?? null,
    });
  }

  private setGesture(tileId: string, { gesture, action }: SetGesture): void {
    this.edit({ type: 'set-tile', dashboardId: this.where!.dashboardId, tileId, patch: gesture === 'tap' ? { tap: action } : gesture === 'hold' ? { hold: action } : { double: action } });
    void this.toMain();
  }

  private boardName(id: string): string | null {
    return this.boards.find((board) => board.id === id)?.name ?? null;
  }

  /** The place that a gesture goes to; null when it is gone, or goes to none. */
  private placeName(action: TapAction | GestureAction | undefined): string | null {
    if (action?.do === 'board') return this.boardName(action.boardId);
    const rooms = this.boardName(ROOMS_ID);
    return action?.do === 'rooms' ? rooms : action?.do === 'room' && rooms !== null ? this.zoneName(action.zoneId) : null;
  }

  private renderGestures(spec: TileSpec): TemplateResult | typeof nothing {
    const own = this.thing && this.tileOf(this.thing.id);
    if (!own || !isDeviceTile(spec)) return nothing;
    const { t, gesture } = this;
    const { tile } = own;
    const ctx = this.ctx!;
    const snapshot = ctx.store.getSnapshot();
    const action = tile[gesture];
    const flow = action?.do === 'flow' ? snapshot?.flows.find(({ id }) => id === action.flowId) : undefined;
    const popupName = action?.do === 'popup' ? popupLabel(action, this.popups(tile.id, gesture), snapshot?.zones ?? {}, t) : null;
    const flowsNote = t(!ctx.status().served ? 'flows.locked' : snapshot?.flowAccess === 'refused' ? 'flows.refused' : 'flows.lockedServed');
    return html`<div><mh-gesture-part .t=${t} gesture=${gesture} .gestures=${this.gesturesNow(tile, own.spec)} .actions=${{ tap: tile.tap, hold: tile.hold, double: tile.double }}
        .guard=${guardKind(ctx.store.getDevice(own.spec.deviceId))} .canFlows=${this.startable().length > 0} flowsNote=${flowsNote}
        .flowName=${flow ? flow.name.trim() || t('flows.unnamed') : null} .placeName=${this.placeName(action)} .popupName=${popupName}
        @show-gesture=${(event: CustomEvent<{ gesture: Gesture }>) => { event.stopPropagation(); this.gesture = event.detail.gesture; }}
        @set-gesture=${(event: CustomEvent<SetGesture>) => { event.stopPropagation(); this.setGesture(tile.id, event.detail); }}
        @pick-gesture=${(event: CustomEvent<{ gesture: Gesture; what: TapList }>) => { event.stopPropagation(); this.gesture = event.detail.gesture; void this.open(event.detail.what); }}></mh-gesture-part>
      <p class="help">${t('plan.tap.text')}</p></div>`;
  }

  private gestureStand(what: TapList, id: string): [string, TemplateResult] | null {
    const own = this.tileOf(id);
    if (!own) return null;
    const { t, gesture } = this;
    const snapshot = this.ctx!.store.getSnapshot();
    const choose = (event: CustomEvent<{ tap: TapAction }>): void => { event.stopPropagation(); this.setGesture(own.tile.id, { gesture, action: event.detail.tap }); };
    switch (what) {
      case 'flow': return [t('smart.tap.flowTitle'), html`<mh-flow-picker .t=${t} .flows=${this.startable()} @choose-tap=${choose}></mh-flow-picker>`];
      case 'place': return [t('smart.tap.placeTitle'), html`<mh-place-picker .t=${t} .boards=${this.boards} .rooms=${snapshot ? roomsOf(snapshot, t).filter((room) => room.id !== NO_ROOM) : []} @choose-tap=${choose}></mh-place-picker>`];
      case 'popup': return [t('smart.tap.popupTitle'), html`<mh-popup-picker .t=${t} .groups=${this.popups(own.tile.id, gesture)} @choose-tap=${choose}></mh-popup-picker>`];
    }
  }

  // ----- another place, and none -----

  private readonly onMore = (): void => {
    if (this.now!.view.floors.length > 1) void this.open('floor');
    else this.report('plan-more', { floor: this.floor });
  };

  private renderFloors(): TemplateResult {
    const { view } = this.now!;
    return this.picks(view.floors.map((floor) => ({ id: floor.id, icon: 'layers' as const, name: floorName(view, floor, this.t) })), (floor) => { this.report('plan-more', { floor }); });
  }

  /** What takes it away, and of a point that is still there, what puts its tile in one more place. */
  private renderWays({ kind, id }: PlanThing): TemplateResult {
    const { t, now, point } = this;
    const tile = kind === 'point' ? spotAt(now!, id)?.tileId : undefined;
    const full = tile !== undefined && now!.spots[tile]!.length >= PLAN_LIMITS.spots;
    return html`<div><div class="ways">
      <mh-button variant="danger" @click=${() => { this.report('plan-off'); }}><mh-icon name="delete"></mh-icon>${t(kind === 'point' ? 'plan.off' : 'plan.delete')}</mh-button>
      ${tile !== undefined && point?.spec ? html`<mh-button id="more" variant="tonal" ?disabled=${full} @click=${this.onMore}><mh-icon name="add"></mh-icon>${t('plan.more')}</mh-button>` : nothing}
    </div>${full ? html`<p class="help">${t('plan.more.max')}</p>` : nothing}</div>`;
  }

  // ----- a room -----

  private renderRoom(room: PlanRoom): TemplateResult {
    const { t } = this;
    const { id, name, zone, shape, floorTap } = room;
    const title = t('plan.room.name');
    const size = (from: PlanNow, w: number, h: number): PlanChange => {
      const box = boxOfThing(from, this.floor, { kind: 'room', id })!;
      return changed(from, setCorner(from.view, this.floor, { kind: 'room', id }, 2, [box.x + w, box.y + h], from.spots));
    };
    const zoneTitle = t('plan.room.zone');
    return html`<section><h3>${title}</h3><mh-text-field label=${title} hideLabel icon="edit" maxlength=${PLAN_LIMITS.text} .value=${this.fields.typed(title) ?? name}
        @input=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          const { value } = event.detail;
          this.fields.type(title, value, (from) => changed(from, setPart(from.view, this.floor, { kind: 'room', id }, { name: value }, from.spots)));
        }} @submit=${(event: Event) => { event.stopPropagation(); this.fields.leave(); }} @focusout=${this.fields.leave}></mh-text-field></section>
      <section><h3>${zoneTitle}</h3><div class="row stack">${this.renderPicked('zone', 'zone', zoneTitle, 'meeting_room', zone === undefined ? t('plan.room.noZone') : this.zoneName(zone) ?? t('smart.tap.roomGone'))}</div></section>
      ${this.renderLinks(false)}
      ${this.renderRoomTap(room)}
      ${this.renderSwitch(t('plan.room.floorTap'), t('plan.room.floorText'), floorTap === true, (on) => { this.set('room', id, { floorTap: on ? true : null }); })}
      ${this.renderPlace('points' in shape ? {} : { size })}
      <mh-plan-shape-part .now=${this.now} .floor=${this.floor} .thing=${this.thing} .ctx=${this.ctx}></mh-plan-shape-part>`;
  }

  /** All rooms of the plan and those of the hub at once: what opens that, or the list itself. */
  private renderLinks(list: boolean): TemplateResult {
    const { linked, shown } = this;
    return html`<mh-plan-link-rooms .now=${this.now} .floor=${this.floor} .thing=${this.thing} .ctx=${this.ctx} .list=${list} .made=${linked && linked.of === shown ? linked.made : NONE_LINKED} @plan-link=${(event: CustomEvent<PlanLinkDetail>) => {
      event.stopPropagation();
      this.linked = { of: shown, made: event.detail.made };
      if (event.detail.list) this.stand = 'link';
      else void this.toMain();
    }}></mh-plan-link-rooms>`;
  }

  /** Without a choice a tap opens the room of the hub that it is, and does nothing when it is none. */
  private renderRoomTap({ id, zone, tap }: PlanRoom): TemplateResult {
    const { t } = this;
    const title = t('plan.room.tap');
    const chosen = tap && tap.do !== 'room' ? tap.do : zone === undefined ? 'nothing' : 'room';
    const opens = zone !== undefined && this.boardName(ROOMS_ID) !== null && this.zoneName(zone) !== null;
    const board = tap?.do === 'board' ? { stand: 'room-board' as const, icon: 'dashboard' as const, name: this.boardName(tap.boardId) } : null;
    const popup = tap?.do === 'popup'
      ? { stand: 'room-popup' as const, icon: 'bottom_sheets' as const, name: popupLabel(tap, this.popups({ sectionId: this.where!.sectionId, roomId: id }), this.ctx!.store.getSnapshot()?.zones ?? {}, t) } : null;
    const list = board ?? popup;
    const options = (['room', 'popup', 'board', 'nothing'] as const).map((one): ChoiceOption => ({ id: one, label: t(`plan.room.tap.${one}`), ...(one === 'room' && !opens ? { disabled: true } : {}) }));
    return html`<section><h3>${title}</h3><div class="row stack">
      <mh-radio-list id="tap" label=${title} .value=${live(chosen)} .options=${options} @change=${(event: CustomEvent<{ value: NonNullable<PlanRoomTap>['do'] }>) => {
        event.stopPropagation();
        const { value } = event.detail;
        if (value === 'board' || value === 'popup') void this.open(value === 'board' ? 'room-board' : 'room-popup');
        else this.set('room', id, { tap: value === 'room' ? null : { do: 'nothing' } });
      }}></mh-radio-list>
      ${list ? this.renderPicked(list.stand, 'tap-list', title, list.icon, list.name ?? t('plan.room.tap.gone')) : nothing}
    </div>${chosen === 'room' && !opens ? html`<p class="help">${t('plan.room.tap.gone')}</p>` : nothing}</section>`;
  }

  private renderZones({ id, zone }: PlanRoom): TemplateResult {
    const { t } = this;
    const snapshot = this.ctx!.store.getSnapshot();
    const rooms = snapshot ? roomsOf(snapshot, t).filter((room) => room.id !== NO_ROOM) : [];
    const name = zone === undefined ? null : this.zoneName(zone);
    // one that nothing is in now is not among them, but it is chosen
    const empty = name !== null && !rooms.some((room) => room.id === zone) ? [{ id: zone!, name, icon: zoneIcon(snapshot?.zones[zone!]?.icon) }] : [];
    return this.picks([
      { id: NONE, icon: 'block', name: t('plan.room.noZone'), now: zone === undefined },
      ...[...rooms, ...empty].map((room): PlanPick => ({ id: room.id, icon: room.icon, name: room.name, now: room.id === zone })),
    ], (to) => { this.set('room', id, { zone: to === NONE ? null : to }); });
  }

  // ----- a door or a window -----

  /** Every contact of the house, by name, with the room that it is in. */
  private contacts(): { ref: CapRef; name: string; room: string | undefined }[] {
    const { t } = this;
    const { store } = this.ctx!;
    const snapshot = store.getSnapshot();
    return store.getDevices().flatMap((device) => {
      const found = device.capabilityOrder.map((id) => device.capabilities[id]).filter((cap) => cap?.baseId === 'alarm_contact');
      const zone = snapshot ? roomIdOf(device, snapshot) : NO_ROOM;
      const name = device.name.trim() || t('tile.unnamed');
      return found.map((cap) => ({
        ref: { deviceId: device.id, capabilityId: cap!.id }, name: found.length > 1 ? t('tile.join', { a: name, b: cap!.title }) : name, room: zone === NO_ROOM ? undefined : this.zoneName(zone) ?? undefined,
      }));
    }).sort((a, b) => a.name.localeCompare(b.name, t.locale));
  }

  /** What is chosen, also when that is gone: then by the last name there was of it. */
  private contactText({ deviceId, capabilityId }: CapRef): string {
    const { t } = this;
    const found = this.contacts().find(({ ref }) => ref.deviceId === deviceId && ref.capabilityId === capabilityId);
    if (found) return found.room === undefined ? found.name : t('tile.join', { a: found.name, b: found.room });
    const names = this.ctx!.names?.() ?? {};
    const was = Object.hasOwn(names, deviceId) ? names[deviceId]!.trim() : '';
    return was ? t('tile.join', { a: was, b: t('tile.gone') }) : t('tile.gone');
  }

  private renderContacts({ id, contact }: PlanDoor): TemplateResult {
    const contacts = this.contacts();
    return this.picks([
      { id: NONE, icon: 'block', name: this.t('plan.door.noContact'), now: contact === undefined },
      ...contacts.map(({ ref, name, room }, i): PlanPick => ({ id: String(i), icon: 'sensor_door', name, small: room, now: ref.deviceId === contact?.deviceId && ref.capabilityId === contact.capabilityId })),
    ], (at) => { this.set('door', id, { contact: at === NONE ? null : contacts[Number(at)]!.ref }); });
  }

  private renderDoor({ id, kind, contact, to }: PlanDoor): TemplateResult {
    const { t } = this;
    const title = t('plan.door.contact');
    return html`<mh-plan-door-part .now=${this.now} .floor=${this.floor} .thing=${this.thing} .ctx=${this.ctx}></mh-plan-door-part>
      <section><h3>${title}</h3><div class="row stack">${this.renderPicked('contact', 'contact', title, 'sensor_door', contact ? this.contactText(contact) : t('plan.door.noContact'))}</div></section>
      ${kind === 'door' ? this.renderTo(to, (floor) => { this.set('door', id, { to: floor }); }) : nothing}`;
  }

  // ----- furniture -----

  /** It is said once it is so: a plan that is full does not take it. */
  private async quarter({ id, kind, turn }: PlanItem): Promise<void> {
    const { t } = this;
    this.set('item', id, { quarter: true });
    await this.updateComplete;
    const now = this.floorShown?.items.find((item) => item.id === id);
    if (now && now.turn !== turn) this.said = heardAgain(this.said, t('plan.drew.turned', { name: t(`plan.item.${kind}`), deg: now.turn }));
  }

  private renderItem(item: PlanItem): TemplateResult {
    const { id, kind, to } = item;
    const size = (from: PlanNow, w: number, h: number): PlanChange => changed(from, setPart(from.view, this.floor, { kind: 'item', id }, { w, h }, from.spots));
    return html`${this.renderPlace({
      size, more: html`<div class="ways"><mh-button variant="tonal" @click=${() => { void this.quarter(item); }}><mh-icon name="rotate_right"></mh-icon>${this.t('plan.place.turn')}</mh-button></div>`,
    })}${kind === 'stairs' ? this.renderTo(to, (floor) => { this.set('item', id, { to: floor }); }) : nothing}`;
  }

  override render() {
    const { ctx, now, thing, where, stand } = this;
    const floor = this.floorShown;
    if (!ctx || !now || !thing || !where || !floor || !boxOfThing(now, floor.id, thing)) return nothing;
    const list = stand && this.standOf(stand, thing.id, floor);
    return html`${stand === 'link' ? this.renderLinks(true) : list ? this.renderStand(list) : html`${this.parts[thing.kind](thing.id, floor)}${this.renderWays(thing)}`}<p class="unseen" role="status">${this.said}</p>`;
  }
}

if (!customElements.get('mh-plan-list')) customElements.define('mh-plan-list', MhPlanList);
if (!customElements.get('mh-plan-props')) customElements.define('mh-plan-props', MhPlanProps);

declare global {
  interface HTMLElementTagNameMap { 'mh-plan-list': MhPlanList; 'mh-plan-props': MhPlanProps }
}
