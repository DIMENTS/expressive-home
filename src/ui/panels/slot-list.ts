import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { formatted } from '../../value-text/format';
import { slotMain } from '../../value-text/scope';
import { VALUE_TEXT_LIMITS, type Slots } from '../../value-text/types';
import type { UiContext } from '../app/context';
import type { MhButton } from '../parts/button';
import { sharedStyles } from '../parts/shared-styles';
import { pickListStyles } from './device-list';
import { chosenWords, Follows, renderSlot, slotRowStyles, without, type AskedSlot, type MhSlotPicker } from './value-slots';
import '../parts/button';
import '../parts/icon';
import './value-slots';

export type { AskedSlot } from './value-slots';

const { slots: MOST } = VALUE_TEXT_LIMITS;

/**
 * The places that a theme, or the house, asks a device for: each in its own words with the device that was chosen and what
 * it shows now, or that none was yet. Choosing one takes the place of the list, and going back puts the focus on the place
 * again. Every change is reported as `slots` { slots }: always all of them, also those that are not asked for now, for they
 * are kept as a whole. None of those ever makes way by itself: when there is no room for another choice, the list says so,
 * shows what else takes the room, and lets go of it only when somebody chooses that. Nothing here ever tells a device to
 * do something.
 */
export class MhSlotList extends LitElement {
  static override properties = { ctx: { attribute: false }, asked: { attribute: false }, slots: { attribute: false }, for: { type: String }, picking: { state: true } };

  declare ctx: UiContext;
  declare asked: readonly AskedSlot[];
  /** What was chosen before; a place that is not asked for stays out of sight, until there is no room for another one. */
  declare slots: Slots;
  /** Whose places they are, said above them; null when the window around them says it. */
  declare for: 'theme' | 'house' | null;
  /** The place that a device is being chosen for. */
  declare picking: string | null;
  protected readonly follows = new Follows(this, () => this.asked.flatMap(({ name }) => (this.has(name) ? [this.slots[name]!.deviceId] : [])));

  constructor() {
    super();
    this.asked = [];
    this.slots = {};
    this.for = null;
    this.picking = null;
    this.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !this.back()) return;
      // one step back, and the window around it stays
      event.preventDefault();
      event.stopPropagation();
    });
  }

  static override styles = [sharedStyles, pickListStyles, slotRowStyles, css`
    :host { display: block; color: var(--c-on-surface); }
    h3 { margin-top: 0; }
    p { margin: 0 var(--space-4) var(--space-8); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    .left { font-weight: var(--weight-strong); }
    .full { margin: var(--space-8) var(--space-4) 0; }
    .elsewhere { margin-top: var(--space-16); }
    .head { display: flex; align-items: center; gap: var(--space-4); margin-bottom: var(--space-12); }
    .head h3 { margin: 0; min-width: 0; overflow-wrap: anywhere; }
  `];

  /** One step back, for the window around it; false when no device is being chosen. */
  back(): boolean {
    const picker = this.shadowRoot?.querySelector<MhSlotPicker>('mh-slot-picker') ?? null;
    picker?.back();
    return picker !== null;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (this.picking === null) return;
    // what is not asked for any more, or has no room any more, is not chosen for either
    if ((changed.has('asked') && !this.asks(this.picking)) || (changed.has('slots') && this.full && !this.has(this.picking))) this.picking = null;
  }

  private has(name: string): boolean {
    return Object.hasOwn(this.slots, name);
  }

  private asks(name: string): boolean {
    return this.asked.some((one) => one.name === name);
  }

  /** Whether there is no room for another place; what is not asked for takes room as well. */
  private get full(): boolean {
    return Object.keys(this.slots).length >= MOST;
  }

  private async pick(name: string): Promise<void> {
    this.picking = name;
    await this.updateComplete;
    await this.shadowRoot!.querySelector<MhSlotPicker>('mh-slot-picker')?.focusFirst();
  }

  private async unpick(): Promise<void> {
    const name = this.picking;
    this.picking = null;
    await this.focusOn(name);
  }

  /** Lets go of a place that is not asked for: its row goes, and the first choice that waited for room is next. */
  private async release(name: string): Promise<void> {
    this.changed(without(this.slots, name));
    await this.focusOn(this.asked.find((one) => !this.has(one.name))?.name ?? null);
  }

  /** Puts the focus on what changes the device of that place. */
  private async focusOn(name: string | null): Promise<void> {
    await this.updateComplete;
    const row = [...this.shadowRoot!.querySelectorAll<HTMLElement>('[data-slot]')].find((one) => one.dataset['slot'] === name);
    const button = row?.querySelector<MhButton>('mh-button');
    await button?.updateComplete;
    button?.focus();
  }

  private changed(slots: Slots): void {
    this.slots = slots;
    this.dispatchEvent(new CustomEvent('slots', { detail: { slots }, bubbles: true, composed: true }));
  }

  private renderPlace({ name, label, optional, none }: AskedSlot) {
    const { ctx, full, slots } = this;
    const { t } = ctx;
    const binding = this.has(name) ? slots[name] : undefined;
    const { device, icon, what, where } = binding ? chosenWords(binding, ctx) : { device: undefined, icon: 'link_off' as const, what: (optional && none) || t('slots.empty'), where: optional && !none ? t('template.slot.optional') : '' };
    const now = device ? formatted(slotMain(device, binding!.capabilityId, t), [], t, new Date()) : where;
    const act = binding ? t('valueSlots.changeOf', { name: label }) : t('tile.join', { a: t('picker.choose'), b: label });
    return html`<div class="row" data-slot=${name}><span class="icon"><mh-icon name=${icon}></mh-icon></span>
      <span class="text"><span>${label}</span> <small>${now ? t('tile.join', { a: what, b: now }) : what}</small></span>
      <mh-button variant="tonal" small label=${act} ?disabled=${!binding && full} @click=${() => this.pick(name)}>${t(binding ? 'tileSettings.change' : 'picker.choose')}</mh-button></div>`;
  }

  /** What takes the room without being asked for here, each with a way to let go of it. */
  private renderElsewhere() {
    const { ctx, slots } = this;
    const { t } = ctx;
    const names = Object.keys(slots).filter((name) => !this.asks(name));
    if (names.length === 0) return nothing;
    const action = (name: string) => html`<mh-button variant="danger" small label=${t('slots.clear', { name: t('tile.join', { a: name, b: chosenWords(slots[name]!, ctx).what }) })}
      @click=${() => this.release(name)}>${t('slots.clearShort')}</mh-button>`;
    return html`<div class="elsewhere" role="group" aria-labelledby="elsewhere"><h3 id="elsewhere">${t('slots.elsewhere')}</h3><p>${t('slots.elsewhereLead')}</p>
      <div class="list">${names.map((name) => renderSlot(name, slots[name], ctx, action(name)))}</div></div>`;
  }

  private renderPicker(asked: AskedSlot) {
    const { ctx, slots } = this;
    const { t } = ctx;
    return html`<div role="group" aria-labelledby="for">
      <div class="head"><mh-button variant="icon" label=${t('picker.back')} @click=${() => this.back()}><mh-icon name="arrow_back"></mh-icon></mh-button><h3 id="for">${t('slots.choose', { name: asked.label })}</h3></div>
      <mh-slot-picker .ctx=${ctx} .asked=${asked} .slots=${slots} @slots=${(e: CustomEvent<{ slots: Slots }>) => { e.stopPropagation(); this.changed(e.detail.slots); }}
        @back=${(e: Event) => { e.stopPropagation(); void this.unpick(); }}></mh-slot-picker></div>`;
  }

  override render() {
    const { asked, ctx, picking } = this;
    if (!ctx || asked.length === 0) return nothing;
    const { t } = ctx;
    const about = asked.find(({ name }) => name === picking);
    if (about) return this.renderPicker(about);
    const empty = asked.filter(({ name }) => !this.has(name));
    const left = empty.filter(({ optional }) => !optional).length;
    return html`${this.for ? html`<h3>${t(this.for === 'theme' ? 'slots.themeTitle' : 'slots.houseTitle')}</h3>` : nothing}
      ${this.for === 'theme' ? html`<p class="lead">${t('slots.themeLead')}</p>` : nothing}
      ${left > 0 ? html`<p class="left">${t(left === 1 ? 'slots.open.one' : 'slots.open.other', { n: left })}</p>` : nothing}
      <div class="list">${asked.map((one) => this.renderPlace(one))}</div>
      ${this.full && empty.length > 0 ? html`<p class="full">${t('slots.full', { max: MOST })}</p>${this.renderElsewhere()}` : nothing}`;
  }
}

if (!customElements.get('mh-slot-list')) customElements.define('mh-slot-list', MhSlotList);

declare global {
  interface HTMLElementTagNameMap { 'mh-slot-list': MhSlotList }
}
