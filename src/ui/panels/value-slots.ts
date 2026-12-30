import { LitElement, css, html, nothing, type ReactiveController, type ReactiveControllerHost } from 'lit';
import { tilesFor } from '../../dashboard/classify';
import type { Device } from '../../homey/types';
import type { BoardView } from '../../layout/board';
import { valueRef } from '../../layout/types';
import { putSlot } from '../../value-text/complete';
import { openSlots, renameSlot, suggestSlotName, usedSlots } from '../../value-text/fields';
import { formatted } from '../../value-text/format';
import { CHOICE_WORD, parseValueText, tagsOf, type Place } from '../../value-text/parse';
import { slotMain } from '../../value-text/scope';
import { slotNameProblem, VALUE_TEXT_LIMITS, type SlotBinding, type SlotNameProblem, type Slots } from '../../value-text/types';
import type { UiContext } from '../app/context';
import type { IconName } from '../icons/icons';
import { deviceList, type DeviceRow, type ZoneGroup } from '../model/device-list';
import { iconFor } from '../model/icon-for';
import type { MhButton } from '../parts/button';
import { sharedStyles } from '../parts/shared-styles';
import type { MhTextField } from '../parts/text-field';
import { pickListStyles } from './device-list';
import '../parts/button';
import '../parts/icon';
import '../parts/text-field';
import './device-list';

const { slots: MOST, slotName: LONGEST_NAME } = VALUE_TEXT_LIMITS;
/** What is chosen for a text stands on no dashboard, so the list says in which room it is. */
const NO_BOARD: BoardView = { id: '', left: [], right: [] };

const beforeDot = (name: string): string => name.split('.', 1)[0]!;

/** The names that stand for a device in a text, in its order; of a text that cannot be read all that it had. */
function namesIn(text: string, slots: Slots): string[] {
  const parsed = parseValueText(text);
  if (!parsed.ok) return Object.keys(slots);
  const open = openSlots(parsed, slots);
  return [...new Set(parsed.names.map(({ name }) => beforeDot(name)))].filter((name) => Object.hasOwn(slots, name) || open.includes(name));
}

/** A text without the values of one device. In a condition its name stays, for the rest of the text depends on it. */
function withoutSlot(text: string, name: string): string {
  let left = '';
  let done = 0;
  for (const { from, to, closed } of tagsOf(text)) {
    const inside = text.slice(from + 1, to - 1);
    if (!closed || CHOICE_WORD.test(inside) || beforeDot(inside.split(':', 1)[0]!.trim()) !== name) continue;
    left += text.slice(done, from);
    done = to;
  }
  return left + text.slice(done);
}

/** The places without that one. */
export const without = (slots: Slots, name: string): Slots => Object.fromEntries(Object.entries(slots).filter(([other]) => other !== name));

/** A place that asks for a device, without a text around it. */
export interface AskedSlot {
  name: string;
  /** What it is for, in words. */
  label: string;
  /** Whether it asks for a device by itself, or for one value of a device. */
  value: 'device' | 'value';
  /** What the place is meant for: these devices come first, and the others can be chosen too. */
  fits?(device: Device): boolean;
  /** What asks for it works without it as well. */
  optional?: boolean;
  /** What it says as long as nothing is chosen for a place that can do without, instead of that nothing was yet. */
  none?: string;
}

/** Draws again when the devices of the house change, and when a value of one of those does. */
export class Follows implements ReactiveController {
  private readonly host: ReactiveControllerHost & { readonly isConnected: boolean; ctx: UiContext };
  private readonly deviceIds: () => readonly string[];
  private followed: { store: UiContext['store']; deviceIds: readonly string[] } | null = null;
  private stops: (() => void)[] = [];

  constructor(host: Follows['host'], deviceIds: () => readonly string[] = () => []) {
    this.host = host;
    this.deviceIds = deviceIds;
    host.addController(this);
  }

  hostConnected(): void {
    this.host.requestUpdate();
  }

  hostDisconnected(): void {
    for (const stop of this.stops.splice(0)) stop();
    this.followed = null;
  }

  hostUpdated(): void {
    const store = this.host.ctx?.store;
    const deviceIds = [...new Set(this.deviceIds())];
    const { followed } = this;
    if (!store || !this.host.isConnected || (followed?.store === store && followed.deviceIds.length === deviceIds.length && deviceIds.every((id) => followed.deviceIds.includes(id)))) return;
    this.hostDisconnected();
    this.followed = { store, deviceIds };
    const redraw = (): void => this.host.requestUpdate();
    this.stops = [store.subscribeStructure(redraw), ...deviceIds.map((id) => store.subscribeDevice(id, redraw))];
  }
}

export const slotRowStyles = css`
  .row { gap: var(--space-12); padding: var(--space-8) var(--space-12); }
  code { font-family: var(--share-code-font); overflow-wrap: anywhere; }
`;

/** What was chosen, in words: the device with the value of it, and where that is; of one that is gone the names it had. */
export function chosenWords({ deviceId, capabilityId }: SlotBinding, { store, t, names }: UiContext): { device: Device | undefined; icon: IconName; what: string; where: string } {
  const device = store.getDevice(deviceId);
  const known = names?.() ?? {};
  const said = (ref: string): string | undefined => (Object.hasOwn(known, ref) ? known[ref] : undefined);
  const room = device?.zoneId != null ? store.getSnapshot()?.zones[device.zoneId]?.name : undefined;
  const name = device ? device.name.trim() || t('tile.unnamed') : said(deviceId) ?? t('tile.gone');
  const value = capabilityId === undefined ? undefined : device?.capabilities[capabilityId]?.title ?? said(valueRef(deviceId, capabilityId));
  return {
    device, icon: device ? iconFor(tilesFor(device)[0]!, device) : 'link_off', what: value ? t('tile.join', { a: name, b: value }) : name,
    where: device ? room ?? t('add.noZone') : said(deviceId) === undefined ? '' : t('tile.gone'),
  };
}

/** A device, under its name in the text when there is one, with what it is and where; `action` is what can be done with it. */
export function renderSlot(name: string | null, binding: SlotBinding | undefined, ctx: UiContext, action: unknown) {
  const { icon, what, where } = binding ? chosenWords(binding, ctx) : { icon: 'link_off' as const, what: ctx.t('valueSlots.none'), where: '' };
  return html`<div class="row" data-slot=${name ?? nothing}><span class="icon"><mh-icon name=${icon}></mh-icon></span>
    <span class="text"><span>${name === null ? nothing : html`<code>${name}</code>: `}${what}</span> ${where ? html`<small>${where}</small>` : nothing}</span>${action}</div>`;
}

/**
 * The devices in a text with values, each under its name in it, and the names that still wait for one. A device is
 * chosen in `mh-slot-picker`, in the place of the text: `pick-slot` { name } asks for it, with null for a new one.
 */
export class MhValueSlots extends LitElement {
  static override properties = { ctx: { attribute: false }, text: { attribute: false }, slots: { attribute: false } };

  declare ctx: UiContext;
  declare text: string;
  /** The devices it can name; those that it does not name stay out of sight. */
  declare slots: Slots;
  protected readonly follows = new Follows(this);

  constructor() {
    super();
    this.text = '';
    this.slots = {};
  }

  static override styles = [sharedStyles, pickListStyles, slotRowStyles, css`
    :host { display: block; color: var(--c-on-surface); }
    h3 { margin-top: 0; }
    .add { margin-top: var(--space-8); }
  `];

  /** Puts the focus on what changes the device with that name, or else on what adds one. */
  async focusOn(name: string | null): Promise<void> {
    await this.updateComplete;
    const row = [...this.shadowRoot!.querySelectorAll<HTMLElement>('[data-slot]')].find((one) => one.dataset['slot'] === name);
    const button = (row ?? this.shadowRoot!).querySelector<MhButton>(row ? 'mh-button' : '.add');
    await button?.updateComplete;
    button?.focus();
  }

  private pick(name: string | null): void {
    this.dispatchEvent(new CustomEvent('pick-slot', { detail: { name }, bubbles: true, composed: true }));
  }

  private renderButton(name: string, full: boolean) {
    const { t } = this.ctx;
    const waits = !Object.hasOwn(this.slots, name);
    const label = waits ? t('tile.join', { a: t('picker.choose'), b: name }) : t('valueSlots.changeOf', { name });
    return html`<mh-button variant="tonal" small label=${label} ?disabled=${waits && full} @click=${() => this.pick(name)}>${t(waits ? 'picker.choose' : 'tileSettings.change')}</mh-button>`;
  }

  override render() {
    const { ctx, slots, text } = this;
    if (!ctx) return nothing;
    const { t } = ctx;
    const names = namesIn(text, slots);
    const chosen = names.filter((name) => Object.hasOwn(slots, name)).length;
    const full = names.length >= MOST;
    return html`<h3>${t('valueSlots.title')}</h3>
      <div class="list">${names.map((name) => renderSlot(name, Object.hasOwn(slots, name) ? slots[name] : undefined, ctx, this.renderButton(name, chosen >= MOST)))}</div>
      <mh-button class="add" variant="text" ?disabled=${full} @click=${() => this.pick(null)}><mh-icon name="add"></mh-icon>${t('valueSlots.add')}</mh-button>
      ${full ? html`<p class="none">${t('valueSlots.full', { max: MOST })}</p>` : nothing}`;
  }
}

/**
 * Chooses a device for a text with values, in the place of that text: for a new name, for one that waits for it, or
 * another one for a name that has one, which can also be given another name or be taken out. Every change is reported as
 * `slots` { text, slots }; after a choice `back` { name, caret } follows, with the name of the row it was about and, for
 * a new one, where typing goes on. The button to go back is of the window around it, which calls `back()`.
 *
 * Without a text, `asked` is the place it is about: its name stays as it is, and only what is chosen for it changes.
 */
export class MhSlotPicker extends LitElement {
  static override properties = {
    ctx: { attribute: false }, text: { attribute: false }, slots: { attribute: false }, name: { attribute: false }, at: { attribute: false }, asked: { attribute: false }, short: { type: Boolean, reflect: true },
    query: { state: true }, opened: { state: true }, typed: { state: true },
  };

  declare ctx: UiContext;
  declare text: string;
  declare slots: Slots;
  /** The name in the text it is about; null for a new one. */
  declare name: string | null;
  /** Where in the text a new one comes; null is the end. */
  declare at: Place | null;
  /** Without a text: the place it is about, instead of a name in it. */
  declare asked: AskedSlot | null;
  /** In a low window: the devices scroll by themselves, so that what is around them stays in sight. */
  declare short: boolean;
  declare query: string;
  /** The device whose values are shown. */
  declare opened: string | null;
  /** Another name as it is typed, for as long as it cannot be one. */
  declare typed: string | null;
  protected readonly follows = new Follows(this, () => (this.opened === null ? [] : [this.opened]));

  constructor() {
    super();
    this.text = '';
    this.slots = {};
    this.name = null;
    this.at = null;
    this.asked = null;
    this.short = false;
    this.query = '';
    this.opened = null;
    this.typed = null;
  }

  static override styles = [sharedStyles, pickListStyles, slotRowStyles, css`
    :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-16); color: var(--c-on-surface); }
    :host([short]) .devices { height: var(--icon-scroll-height); overflow: auto; overscroll-behavior: contain; padding: var(--space-2); }
  `];

  /** The name of what it is about; null for a new one. */
  private get about(): string | null {
    return this.asked?.name ?? this.name;
  }

  /** Puts the focus where this begins: in the name of what is there, or else in the search. */
  async focusFirst(): Promise<void> {
    await this.updateComplete;
    const there = !this.asked && this.name !== null && Object.hasOwn(this.slots, this.name);
    const field = this.shadowRoot!.querySelector<MhTextField>(there ? '.name' : '.search');
    await field?.updateComplete;
    field?.focus();
  }

  /** Done here: what was chosen is in the text already, or nothing was. */
  back(caret?: number): void {
    this.emit('back', { name: this.about, ...(caret === undefined ? {} : { caret }) });
  }

  private emit(type: 'slots' | 'back', detail: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  private set(text: string, slots: Slots): void {
    this.text = text;
    this.slots = slots;
    this.emit('slots', { text, slots });
  }

  private choose(deviceId: string, capabilityId: string | null): void {
    const { about: name, text, slots, ctx: { store, t } } = this;
    const binding: SlotBinding = capabilityId === null ? { deviceId } : { deviceId, capabilityId };
    if (name !== null) {
      this.set(text, { ...slots, [name]: binding });
      this.back();
      return;
    }
    const fresh = suggestSlotName(store.getDevice(deviceId)?.name ?? '', namesIn(text, slots), t('valueSlots.fallback'));
    const put = putSlot(text, this.at ?? { from: text.length, to: text.length }, fresh);
    this.name = fresh;
    this.set(put.text, { ...usedSlots(parseValueText(text), slots), [fresh]: binding });
    this.back(put.caret);
  }

  private rename(typed: string): void {
    const { name, text, slots } = this;
    const wrong = name === null || this.problemOf(typed) !== null;
    this.typed = wrong ? typed : null;
    if (wrong || typed === name) return;
    this.name = typed;
    // in its own place, and instead of one that the text no longer names
    this.set(renameSlot(text, name, typed), Object.fromEntries(Object.entries(without(slots, typed)).map(([other, binding]) => [other === name ? typed : other, binding])));
  }

  private problemOf(typed: string): SlotNameProblem | null {
    return slotNameProblem(typed, namesIn(this.text, this.slots).filter((other) => other !== this.name));
  }

  private renderNamed(name: string) {
    const { ctx, slots, text, typed } = this;
    const { t } = ctx;
    const binding = Object.hasOwn(slots, name) ? slots[name] : undefined;
    const rest = withoutSlot(text, name);
    const wrong = typed === null ? null : this.problemOf(typed);
    const remove = (): void => {
      this.set(rest, without(slots, name));
      this.back();
    };
    return html`${renderSlot(name, binding, ctx, html`<mh-button variant="danger" small ?disabled=${!binding && rest === text} @click=${remove}>${t('valueSlots.remove')}</mh-button>`)}
      <mh-text-field class="name" label=${t('valueSlots.name')} .value=${typed ?? name} maxlength=${LONGEST_NAME} state=${wrong ? 'error' : 'idle'}
        help=${wrong ? t(`valueSlots.error.${wrong}`) : t('valueSlots.nameHelp', { word: `{${name}}` })}
        @input=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.rename(e.detail.value); }} @submit=${(e: Event) => { e.stopPropagation(); if (typed === null) this.back(); }}></mh-text-field>`;
  }

  /** What is chosen for a place without a text, which can be let go of; an empty one shows nothing. */
  private renderAsked({ name, label }: AskedSlot) {
    const { ctx, slots, text } = this;
    const { t } = ctx;
    if (!Object.hasOwn(slots, name)) return nothing;
    const clear = (): void => {
      this.set(text, without(slots, name));
      this.back();
    };
    return renderSlot(null, slots[name], ctx, html`<mh-button variant="danger" small label=${t('slots.clear', { name: label })} @click=${clear}>${t('slots.clearShort')}</mh-button>`);
  }

  /** The devices for a place without a text: only with what it asks for, and what fits before the others. */
  private groupsFor({ value, fits }: AskedSlot, groups: ZoneGroup[]): ZoneGroup[] {
    const { store, t } = this.ctx;
    const usable = (rows: DeviceRow[]): DeviceRow[] => (value === 'value' ? rows.filter((row) => row.values.some(({ readable }) => readable)) : rows.map((row) => ({ ...row, values: [] })));
    const filled = (all: ZoneGroup[]): ZoneGroup[] => all.filter(({ devices }) => devices.length > 0);
    const asked = filled(groups.map((group) => ({ ...group, devices: usable(group.devices) })));
    if (!fits) return asked;
    const suits = ({ id }: DeviceRow): boolean => { const device = store.getDevice(id); return device !== undefined && fits(device); };
    const rows = asked.flatMap(({ devices }) => devices);
    return filled([
      { zoneId: null, name: t('slots.fits'), devices: rows.filter(suits) },
      { zoneId: null, name: t('slots.others'), devices: rows.filter((row) => !suits(row)) },
    ]);
  }

  /** The devices, with what the one that is unfolded shows by itself. */
  private groups(): ZoneGroup[] {
    const { asked, ctx: { store, t }, opened, query } = this;
    const snapshot = store.getSnapshot();
    const device = opened === null ? undefined : store.getDevice(opened);
    const all = snapshot ? deviceList(snapshot, NO_BOARD, query, t) : [];
    const groups = asked ? this.groupsFor(asked, all) : all;
    if (!device) return groups;
    const main = formatted(slotMain(device, undefined, t), [], t, new Date());
    return groups.map((group) => ({ ...group, devices: group.devices.map((row) => (row.id === opened ? { ...row, main } : row)) }));
  }

  override render() {
    const { asked, ctx, name } = this;
    if (!ctx) return nothing;
    const { t } = ctx;
    return html`${asked ? this.renderAsked(asked) : name === null ? nothing : this.renderNamed(name)}
      <mh-text-field class="search" label=${t('add.search')} placeholder=${t('add.search')} icon="search" type="search" quiet .value=${this.query}
        @input=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.query = e.detail.value; }} @submit=${(e: Event) => e.stopPropagation()}></mh-text-field>
      <div class="devices"><mh-device-list mode="choose" ?whole=${asked?.value !== 'value'} .t=${t} .groups=${this.groups()}
        @expand=${(e: CustomEvent<{ deviceId: string | null }>) => { e.stopPropagation(); this.opened = e.detail.deviceId; }}
        @choose=${(e: CustomEvent<{ deviceId: string; capabilityId: string | null }>) => { e.stopPropagation(); this.choose(e.detail.deviceId, e.detail.capabilityId); }}></mh-device-list></div>`;
  }
}

if (!customElements.get('mh-value-slots')) customElements.define('mh-value-slots', MhValueSlots);
if (!customElements.get('mh-slot-picker')) customElements.define('mh-slot-picker', MhSlotPicker);

declare global {
  interface HTMLElementTagNameMap { 'mh-value-slots': MhValueSlots; 'mh-slot-picker': MhSlotPicker }
}
