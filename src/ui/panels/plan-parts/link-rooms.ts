import { css, html, nothing, type PropertyDeclarations, type PropertyValues, type TemplateResult } from 'lit';
import type { Translate } from '../../../i18n';
import { linksFor, withLinks, type RoomChoice, type RoomLink } from '../../../plan/links';
import type { PlanNow } from '../../../plan/parts';
import type { PlanFloor, PlanRoom } from '../../../plan/types';
import { NO_ROOM, roomsOf } from '../../../rooms/rooms';
import type { UiContext } from '../../app/context';
import { fieldStyles } from '../block-props';
import { floorName } from '../plan-floors';
import { PlanPanelPart } from './part';
import '../../parts/button';
import '../../parts/icon';

// The rooms of the plan that are called as those of the hub, linked in one go.

/** What no room of the hub is, where one can be chosen. */
const NONE = '';

/** `plan-link`: the list opens, or closes again. `made`: what was linked with it last, and what is linked no more. */
export interface PlanLinkDetail { list: boolean; made: readonly RoomChoice[] }

interface HubRoom { id: string; name: string }
/** A room in the list with what it is linked to there; `fits`: the room of the hub that has its name, for one that has none yet. */
interface Offer extends RoomChoice { room: PlanRoom; fits: string | null }

const keyOf = ({ floorId, roomId }: Omit<RoomChoice, 'zoneId'>): string => `${floorId} ${roomId}`;

/**
 * It stands beside a plan with nothing chosen, and in the panel of a room. `list`: all rooms are shown to be linked, with a
 * way back and in the place of the rest; without it only what opens that. It asks for either with `plan-link`, and takes the
 * focus on what opened the list with `focus()`.
 */
export class MhPlanLinkRooms extends PlanPanelPart {
  static override properties: PropertyDeclarations = { list: { type: Boolean }, made: { attribute: false }, own: { state: true } };

  declare list: boolean;
  /** What was done with the list last: another one than this can have shown it. */
  declare made: readonly RoomChoice[];
  /** What somebody chose in the list, by the room; null is none. */
  private declare own: ReadonlyMap<string, string | null>;

  /** What was asked for, and what of it is new; the list closes once the plan is so, and stays when that cannot be. */
  private asked: { all: readonly RoomChoice[]; made: readonly RoomChoice[] } | null = null;
  /** The rooms of the hub that it listens to, and how that stops. */
  private heard: UiContext['store'] | null = null;
  private stop: (() => void) | undefined;
  /** What opens the list has the focus again after it, whatever is left to link. */
  private stays = false;

  constructor() {
    super();
    this.list = false;
    this.made = [];
    this.own = new Map();
  }

  static override styles = [...PlanPanelPart.styles, fieldStyles, css`
    .stand { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-20); min-width: 0; }
    .back { display: flex; align-items: center; gap: var(--space-4); margin-bottom: var(--space-8); }
    .back h3 { margin: 0; }
    .found { margin: 0; font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong); }
    .rows { gap: var(--space-14); }
    .field .top { flex-wrap: wrap; column-gap: var(--space-12); row-gap: 0; }
    .field label { min-width: 0; overflow-wrap: anywhere; }
    .field .help { margin-top: 0; }
    .fits { margin-left: auto; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-primary); }
    /* in sight however many rooms there are, and never over the field that has the focus */
    .stand > .ways {
      position: sticky; bottom: var(--_under, 0px); padding: var(--space-8) 0 calc(var(--space-8) + env(safe-area-inset-bottom)); background: var(--sheet-bg);
      /* a sheet that scrolls keeps it above its own edge, where the list would show again */
      box-shadow: 0 calc(var(--space-12) + env(safe-area-inset-bottom)) var(--sheet-bg);
    }
    select { scroll-margin-bottom: calc(var(--button-height) + var(--space-40) + env(safe-area-inset-bottom)); }
  `];

  override focus(): void {
    void this.updateComplete.then(() => { this.renderRoot.querySelector<HTMLElement>(this.list ? '.back mh-button' : '#open')?.focus(); });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.listen(null);
  }

  /** Nothing that it was given changes when a room comes to the hub, goes or has another name. */
  private listen(store: UiContext['store'] | null): void {
    if (store === this.heard) return;
    this.stop?.();
    this.heard = store;
    this.stop = store?.subscribeStructure(() => { this.requestUpdate(); });
  }

  protected override willUpdate(changes: PropertyValues): void {
    if (this.list) this.stays = true;
    else if (changes.has('list')) [this.own, this.asked] = [new Map(), null];
  }

  protected override updated(changes: PropertyValues): void {
    if (this.isConnected) this.listen(this.ctx?.store ?? null);
    // only once its options are there can a list show which one it is
    for (const select of this.renderRoot.querySelectorAll('select')) select.value = select.dataset['value']!;
    if (changes.has('list') && (this.list || changes.get('list') === true)) this.focus();
    const { asked, now } = this;
    if (!this.list || !asked || !now || withLinks(now.view, asked.all) !== now.view) return;
    [this.asked, this.made] = [null, asked.made];
    this.ask(false);
  }

  private ask(list: boolean): void {
    this.dispatchEvent(new CustomEvent<PlanLinkDetail>('plan-link', { detail: { list, made: this.made }, bubbles: true, composed: true }));
  }

  /** The rooms of the hub that the dashboard has. */
  private hubRooms({ store, t }: UiContext): HubRoom[] {
    const snapshot = store.getSnapshot();
    return snapshot ? roomsOf(snapshot, t).filter(({ id }) => id !== NO_ROOM) : [];
  }

  /** The name of a room of the hub; null when it is gone. */
  private nameOf({ store, t }: UiContext, id: string): string | null {
    const zones = store.getSnapshot()?.zones ?? {};
    return Object.hasOwn(zones, id) ? zones[id]!.name.trim() || t('rooms.unnamed') : null;
  }

  private offers(floor: PlanFloor, found: readonly RoomLink[], ctx: UiContext): Offer[] {
    return floor.rooms.map((room) => {
      const at = { floorId: floor.id, roomId: room.id };
      const fits = found.find((link) => keyOf(link) === keyOf(at))?.zoneId ?? null;
      const own = this.own.get(keyOf(at));
      // what went after it was chosen is no choice any more
      const gone = typeof own === 'string' && own !== room.zone && this.nameOf(ctx, own) === null;
      return { ...at, room, fits, zoneId: own === undefined || gone ? room.zone ?? fits : own };
    });
  }

  private choose(offer: Offer, zoneId: string): void {
    this.asked = null;
    this.own = new Map(this.own).set(keyOf(offer), zoneId === NONE ? null : zoneId);
  }

  private link(offers: readonly Offer[], { t }: UiContext): void {
    const made = offers.flatMap(({ floorId, roomId, zoneId, room }) => (zoneId === (room.zone ?? null) ? [] : [{ floorId, roomId, zoneId }]));
    this.asked = { all: offers, made };
    this.tell('plan-draw', { drawn: { ok: true, view: withLinks(this.now!.view, offers) }, said: this.done(made, t) });
  }

  /** How many are linked by that; when none are, how many are linked no more. */
  private done(made: readonly RoomChoice[], t: Translate): string {
    const { length: linked } = made.filter(({ zoneId }) => zoneId !== null);
    const n = linked || made.length;
    return n === 0 ? '' : t(`plan.link.${linked > 0 ? 'done' : 'undone'}.${n === 1 ? 'one' : 'other'}`, { n });
  }

  private readonly onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    this.ask(false);
  };

  /** `id`: one that nothing else here has. */
  private renderOffer(offer: Offer, id: string, rooms: readonly HubRoom[], ctx: UiContext): TemplateResult {
    const { t } = ctx;
    const { room, zoneId, fits } = offer;
    // one that nothing is in now, or that is gone, is not among them, but it is what the room has
    const more = [...new Set([room.zone, zoneId])].flatMap((own) => (own && !rooms.some((one) => one.id === own) ? [{ id: own, name: this.nameOf(ctx, own) ?? t('smart.tap.roomGone') }] : []));
    const fitting = zoneId !== null && zoneId === fits;
    const dead = zoneId !== null && this.nameOf(ctx, zoneId) === null && (room.tap?.do ?? 'room') === 'room';
    const about = `${id}-about`;
    return html`<div class="field"><div class="top"><label for=${id}>${room.name.trim() || t('plan.kind.room')}</label>${fitting ? html`<span class="fits" id=${about}>${t('plan.link.fits')}</span>` : nothing}</div>
      <div class="select"><select id=${id} data-value=${zoneId ?? NONE} aria-describedby=${fitting || dead ? about : nothing} @change=${(event: Event) => { this.choose(offer, (event.target as HTMLSelectElement).value); }}>
        <option value=${NONE}>${t('plan.room.noZone')}</option>${[...rooms, ...more].map((one) => html`<option value=${one.id}>${one.name}</option>`)}
      </select><mh-icon name="keyboard_arrow_down"></mh-icon></div>
      ${dead ? html`<p class="help" id=${about}>${t('plan.room.tap.gone')}</p>` : nothing}</div>`;
  }

  private renderList({ view }: PlanNow, rooms: readonly HubRoom[], found: readonly RoomLink[], ctx: UiContext): TemplateResult {
    const { t } = ctx;
    const title = t('plan.link.title');
    const floors = view.floors.map((floor) => ({ floor, offers: this.offers(floor, found, ctx) }));
    return html`<div class="stand" role="group" aria-label=${title} @keydown=${this.onKey}>
      <div><div class="back"><mh-button variant="icon" label=${t('picker.back')} @click=${() => { this.ask(false); }}><mh-icon name="arrow_back"></mh-icon></mh-button><h3>${title}</h3></div>
        <p class="help">${t('plan.link.text')}</p></div>
      ${floors.map(({ floor, offers }, i) => (offers.length === 0 ? nothing : html`<section role=${floors.length > 1 ? 'group' : nothing} aria-labelledby=${floors.length > 1 ? `floor-${i}` : nothing}>${floors.length > 1 ? html`<h3 id=${`floor-${i}`}>${floorName(view, floor, t)}</h3>` : nothing}
        <div class="rows">${offers.map((offer, j) => this.renderOffer(offer, `room-${i}-${j}`, rooms, ctx))}</div></section>`))}
      <div class="ways"><mh-button @click=${() => { this.link(floors.flatMap(({ offers }) => offers), ctx); }}>${t('plan.link.do')}</mh-button>
        <mh-button variant="text" @click=${() => { this.ask(false); }}>${t('section.dialog.cancel')}</mh-button></div></div>`;
  }

  override render(): TemplateResult | typeof nothing {
    const { ctx, now, made } = this;
    if (!ctx || !now) return nothing;
    const { t } = ctx;
    const rooms = this.hubRooms(ctx);
    const found = linksFor(now.view, rooms);
    if (this.list) return this.renderList(now, rooms, found, ctx);
    const { thing } = this;
    // for as long as all of it is still so; in the panel of a room not how many fit, for that is not about the room
    const says = made.length > 0 && withLinks(now.view, made) === now.view ? this.done(made, t)
      : !thing && found.length > 0 ? t(found.length === 1 ? 'plan.link.found.one' : 'plan.link.found.other', { n: found.length }) : null;
    if (thing ? rooms.length === 0 : says === null && !this.stays) return nothing;
    return html`<div class=${thing && says === null ? nothing : 'row stack'}>${says === null ? nothing : html`<p class="found">${says}</p>`}
      <div class="ways"><mh-button id="open" variant="tonal" @click=${() => { this.ask(true); }}><mh-icon name="link"></mh-icon>${t('plan.link.open')}</mh-button></div></div>`;
  }
}

if (!customElements.get('mh-plan-link-rooms')) customElements.define('mh-plan-link-rooms', MhPlanLinkRooms);

declare global {
  interface HTMLElementTagNameMap { 'mh-plan-link-rooms': MhPlanLinkRooms }
}
