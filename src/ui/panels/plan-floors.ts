import { LitElement, css, html, nothing } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { t as dutch, type Translate } from '../../i18n';
import type { LayoutEdit } from '../../layout/edit';
import { STARTERS, startFrom, type StarterId } from '../../plan/starters';
import { PLAN_LIMITS, type PlanFloor, type PlanSpot, type PlanView } from '../../plan/types';
import type { UiContext } from '../app/context';
import { floorName, shownFloor } from '../model/plan-view';
import type { MenuGroup } from '../parts/menu';
import { sharedStyles } from '../parts/shared-styles';
import type { MhTextField } from '../parts/text-field';
import type { MhSectionMenu } from '../screens/section-menu';
import '../parts/button';
import '../parts/icon';
import '../parts/plan-drawing';
import '../parts/text-field';
import '../screens/section-menu';

// The floors of a plan while it is changed: which there are, and what one of them begins with. Whatever takes something
// away is asked first, by whoever has the windows for that; what that does after a yes stands here.

/** The section whose plan it is. */
export interface PlanWhere { dashboardId: string; sectionId: string }
/** `group`: changes with the same one after each other are one step to undo. `said`: for a screen reader, once it is so. */
export interface PlanEditDetail { edit: LayoutEdit; group?: string; said?: string }
export type PlanAsk = { what: 'remove-floor'; floorId: string } | { what: 'start-over'; floorId: string; starter: StarterId };
/** `question`: the words it is asked with. After a yes `planAnswer` makes the change. */
export type PlanAskDetail = PlanAsk & { question: { heading: string; text: string; ok: string } };

export { floorName, shownFloor };

/** What a new room on a floor is called: by its number, or the first one after that which no other has. */
export function newRoomName({ rooms }: PlanFloor, t: Translate): string {
  let n = rooms.length + 1;
  while (rooms.some(({ name }) => name === t('plan.newRoom', { n }))) n += 1;
  return t('plan.newRoom', { n });
}

const partsOf = ({ rooms, shapes, items, doors, texts }: PlanFloor): { id: string }[] => [...rooms, ...shapes, ...items, ...doors, ...texts];

/** Ids that nothing in the plan has: short, as each of them is a part of what a plan may weigh. */
export function freshIds(plan: PlanView): () => string {
  const known = new Set(plan.floors.flatMap((floor) => [floor.id, ...partsOf(floor).map(({ id }) => id)]));
  return () => {
    let id: string;
    do id = `p-${[...crypto.getRandomValues(new Uint8Array(5))].map((byte) => (byte % 36).toString(36)).join('')}`; while (known.has(id));
    known.add(id);
    return id;
  };
}

/** The plan without a floor. Its places go with it, and what led there leads nowhere, once it is put in the layout. */
const without = (plan: PlanView, floorId: string): PlanView | null => {
  const floors = plan.floors.filter(({ id }) => id !== floorId);
  return floors.length === 0 || floors.length === plan.floors.length ? null : { ...plan, floors };
};

/** Whether there is room for the floors of an example in the place of one. */
const roomFor = (plan: PlanView, starter: StarterId): boolean => plan.floors.length - 1 + STARTERS.find(({ id }) => id === starter)!.floors <= PLAN_LIMITS.floors;

/**
 * The plan with one of its floors drawn as in an example, and what more floors that has after it. It is still the same floor:
 * what stands on it and what leads to it stay, and so does what lies under it. A name stays too, unless it is the one that
 * every plan begins with.
 */
function begunAnew(plan: PlanView, floorId: string, starter: StarterId, t: Translate): PlanView | null {
  const at = plan.floors.findIndex(({ id }) => id === floorId);
  if (at < 0 || !roomFor(plan, starter)) return null;
  const { id, name, ground } = plan.floors[at]!;
  const [first, ...more] = startFrom(starter, t, freshIds(plan)) as [PlanFloor, ...PlanFloor[]];
  const leading = <T extends { to?: string }>(part: T): T => (part.to === first.id ? { ...part, to: id } : part);
  const own: PlanFloor = { ...first, id, name: name === t('plan.floor.first') ? first.name : name, ...(ground ? { ground } : {}) };
  const floors = [own, ...more].map((floor) => ({ ...floor, items: floor.items.map(leading), doors: floor.doors.map(leading) }));
  return { ...plan, floors: [...plan.floors.slice(0, at), ...floors, ...plan.floors.slice(at + 1)] };
}

/** The change after a yes, to the plan as it is at that moment; null when it cannot be done any more. */
export function planAnswer(ask: PlanAsk, plan: PlanView, where: PlanWhere, t: Translate): LayoutEdit | null {
  const next = ask.what === 'remove-floor' ? without(plan, ask.floorId) : begunAnew(plan, ask.floorId, ask.starter, t);
  return next && { type: 'set-plan', ...where, plan: next };
}

interface Reports { 'plan-edit': PlanEditDetail; 'plan-ask': PlanAskDetail; 'plan-floor': { id: string }; 'plan-ground': null }
const report = <K extends keyof Reports>(from: HTMLElement, type: K, detail: Reports[K]): void => { from.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true })); };

/**
 * The floors of a plan as tabs, with a button for one more, and a menu for the one that is shown: its name, its place among
 * the others, and throwing it away. Reports `plan-floor` { id } for another one to show, `plan-edit` { edit, group? }, and
 * `plan-ask` for a floor to throw away.
 */
export class MhPlanFloors extends LitElement {
  static override properties = { plan: { attribute: false }, floor: { type: String }, spots: { attribute: false }, where: { attribute: false }, ctx: { attribute: false }, naming: { state: true } };

  declare plan: PlanView | null;
  /** The one that is shown, by its id. */
  declare floor: string;
  /** Where each tile stands, by its id. */
  declare spots: Readonly<Record<string, readonly PlanSpot[]>>;
  declare where: PlanWhere | null;
  declare ctx: UiContext | null;
  /** The name of the floor that is shown while it is typed, as it was typed; null: it is not. */
  private declare naming: { floorId: string; value: string } | null;
  /** The floor that takes the focus once it is there: it was the last that could be added, so the button that had it goes off. */
  private added = '';

  constructor() {
    super();
    this.plan = null;
    this.floor = '';
    this.spots = {};
    this.where = null;
    this.ctx = null;
    this.naming = null;
  }

  static override styles = [sharedStyles, css`
    :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-8); }
    .row, .tabs { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-8); min-width: 0; }
    .tab {
      all: unset; box-sizing: border-box; cursor: pointer; max-width: 100%; min-height: var(--button-height); padding: 0 var(--space-24); border-radius: var(--shape-full);
      background: var(--c-surface); color: var(--c-on-surface-variant); font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong);
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis; transition: background-color var(--motion-effects);
    }
    .tab:hover { background: color-mix(in srgb, currentColor var(--state-hover), var(--c-surface)); }
    .tab[aria-selected="true"] { background: var(--c-primary-container); color: var(--c-on-primary-container); }
    .tab:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
    mh-section-menu { padding: var(--space-8); }
    p { margin: 0 var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    /* it is always there, as only then what comes in it is read out; empty it takes no room, nor a gap of the grid */
    p:empty { position: absolute; }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener('click', this.onClick, true);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener('click', this.onClick, true);
  }

  protected override willUpdate(): void {
    // it was of another one, or of one that is gone
    if (this.naming && this.naming.floorId !== this.chosen?.id) this.naming = null;
  }

  protected override updated(): void {
    if (this.added === '' || this.chosen?.id !== this.added) return;
    this.added = '';
    this.shadowRoot?.querySelector<HTMLElement>('.tab[aria-selected="true"]')?.focus();
  }

  private get chosen(): PlanFloor | undefined {
    return shownFloor(this.plan, this.floor);
  }

  private edit(floors: PlanFloor[], group?: string): void {
    if (this.plan && this.where) report(this, 'plan-edit', { edit: { type: 'set-plan', ...this.where, plan: { ...this.plan, floors } }, ...(group ? { group } : {}) });
  }

  // ----- the tabs -----

  private onKey(event: KeyboardEvent, at: number, floors: readonly PlanFloor[]): void {
    const places: Readonly<Record<string, number>> = { ArrowRight: at + 1, ArrowLeft: at - 1 + floors.length, Home: 0, End: floors.length - 1 };
    const place = places[event.key];
    if (place === undefined) return;
    event.preventDefault();
    // around it the same keys move what is chosen on the plan
    event.stopPropagation();
    const next = place % floors.length;
    report(this, 'plan-floor', { id: floors[next]!.id });
    void this.updateComplete.then(() => { this.shadowRoot?.querySelectorAll<HTMLElement>('.tab')[next]?.focus(); });
  }

  private add(t: Translate): void {
    const { plan } = this;
    if (!plan || plan.floors.length >= PLAN_LIMITS.floors) return;
    const names = plan.floors.map((floor) => floorName(plan, floor, t));
    let n = plan.floors.length + 1;
    while (names.includes(t('plan.floor.new', { n }))) n += 1;
    const { w, h } = plan.floors[0]!;
    const id = freshIds(plan)();
    if (plan.floors.length + 1 === PLAN_LIMITS.floors) this.added = id;
    this.edit([...plan.floors, { id, name: t('plan.floor.new', { n }), w, h, rooms: [], shapes: [], items: [], doors: [], texts: [] }]);
    report(this, 'plan-floor', { id });
  }

  // ----- the menu of the one that is shown -----

  private groups(plan: PlanView, floor: PlanFloor, t: Translate): MenuGroup[] {
    const last = plan.floors.length === 1;
    return [{ kind: 'items', id: 'floor', title: '', items: [
      { id: 'name', label: t('plan.floor.rename'), checked: null, icon: 'edit' },
      { id: 'earlier', label: t('plan.floor.earlier'), checked: null, icon: 'arrow_back', disabled: plan.floors[0] === floor },
      { id: 'later', label: t('plan.floor.later'), checked: null, icon: 'arrow_forward', disabled: plan.floors.at(-1) === floor },
      { id: 'remove', label: t('plan.floor.remove'), checked: null, icon: 'delete', disabled: last, ...(last ? { reason: t('plan.floor.last') } : {}) },
    ] }];
  }

  private async onSelect(event: CustomEvent<{ id: string }>): Promise<void> {
    event.stopPropagation();
    const { plan, chosen } = this;
    if (!plan || !chosen) return;
    const { id } = event.detail;
    if (id === 'remove') this.askRemove(plan, chosen, this.ctx!.t);
    if (id === 'earlier' || id === 'later') {
      const others = plan.floors.filter((floor) => floor !== chosen);
      const at = plan.floors.indexOf(chosen) + (id === 'later' ? 1 : -1);
      this.edit([...others.slice(0, at), chosen, ...others.slice(at)]);
    }
    if (id !== 'name') return;
    this.naming = { floorId: chosen.id, value: chosen.name };
    await this.updateComplete;
    // the menu gives the focus back to its button first
    await this.menu?.updateComplete;
    const field = this.shadowRoot?.querySelector<MhTextField>('mh-text-field');
    await field?.updateComplete;
    field?.focus();
  }

  private askRemove(plan: PlanView, floor: PlanFloor, t: Translate): void {
    // what stands on another floor too stays on the plan
    const n = Object.values(this.spots).filter((places) => places.length > 0 && places.every((spot) => spot.floor === floor.id)).length;
    const text = n === 0 ? t('plan.floor.ask.none') : n === 1 ? t('plan.floor.ask.one') : t('plan.floor.ask.other', { n });
    report(this, 'plan-ask', { what: 'remove-floor', floorId: floor.id, question: { heading: t('plan.floor.ask', { name: floorName(plan, floor, t) }), text, ok: t('plan.floor.remove') } });
  }

  private get menu(): MhSectionMenu | null {
    return this.shadowRoot?.querySelector('mh-section-menu') ?? null;
  }

  /**
   * Whatever is done beside the field for the name is the end of it. Only the click: were it gone as soon as the focus is,
   * what stands under it would move away from under the finger or mouse that is still down on it, and nothing would be clicked.
   */
  private readonly onClick = (event: MouseEvent): void => {
    if (this.naming && !event.composedPath().includes(this.shadowRoot!.querySelector('mh-text-field')!)) this.naming = null;
  };

  private onName({ floorId }: { floorId: string }, value: string): void {
    this.naming = { floorId, value };
    const name = value.trim();
    if (this.plan && name !== '') this.edit(this.plan.floors.map((floor) => (floor.id === floorId ? { ...floor, name } : floor)), `plan:name:${floorId}`);
  }

  private onNameKey(event: KeyboardEvent): void {
    if (event.key !== 'Enter' && event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    this.naming = null;
    this.menu?.focus();
  }

  override render() {
    const { plan, chosen, ctx, naming } = this;
    if (!plan || !chosen || !ctx) return nothing;
    const { t } = ctx;
    const { floors } = plan;
    const full = floors.length >= PLAN_LIMITS.floors;
    return html`<div class="row"><div class="tabs" role="tablist" aria-label=${t('plan.floors')}>${repeat(floors, ({ id }) => id, (floor, at) => html`<button class="tab" role="tab"
          aria-selected=${floor === chosen ? 'true' : 'false'} tabindex=${floor === chosen ? '0' : '-1'} @keydown=${(event: KeyboardEvent) => { this.onKey(event, at, floors); }}
          @click=${() => { report(this, 'plan-floor', { id: floor.id }); }}>${floorName(plan, floor, t)}</button>`)}</div>
        <mh-section-menu .t=${t} label=${floorName(plan, chosen, t)} .groups=${this.groups(plan, chosen, t)} @toggle=${(event: Event) => { event.stopPropagation(); }}
          @select=${(event: CustomEvent<{ id: string }>) => { void this.onSelect(event); }}></mh-section-menu>
        <mh-button variant="text" label=${t('plan.floor.addSaid')} ?disabled=${full} @click=${() => { this.add(t); }}><mh-icon name="add"></mh-icon>${t('plan.floor.add')}</mh-button></div>
      <p role="status">${full ? t('plan.floor.max') : nothing}</p>
      ${naming === null ? nothing : html`<mh-text-field label=${t('plan.room.name')} .value=${naming.value} maxlength=${PLAN_LIMITS.text}
        @input=${(event: CustomEvent<{ value: string }>) => { event.stopPropagation(); this.onName(naming, event.detail.value); }}
        @keydown=${(event: KeyboardEvent) => { this.onNameKey(event); }}></mh-text-field>`}`;
  }
}

/**
 * The ways to begin a floor again: four examples, each as a small drawing of itself, and a photo or drawing of one's own.
 * An example replaces what is drawn. Reports `plan-edit` { edit } where nothing is drawn yet, and `plan-ask` for a floor
 * that would lose something; and `plan-ground` to come to what lies under the rooms.
 */
export class MhPlanStarters extends LitElement {
  static override properties = { plan: { attribute: false }, floor: { type: String }, where: { attribute: false }, ctx: { attribute: false } };

  declare plan: PlanView | null;
  /** The one that begins again, by its id. */
  declare floor: string;
  declare where: PlanWhere | null;
  declare ctx: UiContext | null;
  /** Drawn without a name, so they are the same in every language. */
  private readonly pictures = STARTERS.map((starter) => ({ ...starter, drawn: startFrom(starter.id, dutch, () => '') }));

  constructor() {
    super();
    this.plan = null;
    this.floor = '';
    this.where = null;
    this.ctx = null;
  }

  static override styles = [sharedStyles, css`
    :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-16); }
    .head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 var(--space-6); }
    h3 { margin: 0; font-size: var(--type-body-l-size); line-height: var(--type-body-l-line); font-weight: var(--weight-strong); color: var(--c-on-surface); }
    .head span, .reason { font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(var(--look-picker-min), 1fr)); gap: var(--space-12); }
    .card {
      all: unset; box-sizing: border-box; cursor: pointer; display: grid; grid-template-columns: minmax(0, 1fr); align-content: center; justify-items: center; gap: var(--space-8);
      padding: var(--space-16) var(--space-12) var(--space-12); border-radius: var(--look-card-radius); background: var(--look-card-bg); color: var(--look-card-fg); text-align: center; overflow-wrap: anywhere;
      font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong);
    }
    .card:hover { background: color-mix(in srgb, currentColor var(--state-hover), var(--look-card-bg)); }
    .card:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
    /* drawn this small the lines shrink with the floor, so they are wider and stronger than on a plan */
    .picture {
      display: flex; gap: var(--space-8); justify-self: stretch; aspect-ratio: 2; --plan-floor: transparent; --plan-wall: currentColor; --plan-line: currentColor; --plan-item: var(--c-outline);
      --plan-wall-width: var(--space-12); --plan-line-width: var(--space-6); --plan-item-width: var(--space-4);
    }
    .picture > span { position: relative; flex: 1; }
    .own { background: none; color: var(--c-primary); box-shadow: inset 0 0 0 var(--field-outline-width) currentColor; --icon-size: var(--files-specimen-size); }
    .own:hover { background: color-mix(in srgb, currentColor var(--state-hover), transparent); }
    /* what cannot be chosen fades, and why not stays readable */
    .card[aria-disabled="true"] { cursor: default; background: var(--look-card-bg); }
    .card[aria-disabled="true"] > :not(.reason) { opacity: var(--state-disabled-content); }
    .reason { font-weight: var(--weight-regular); }
  `];

  private begin(starter: StarterId, t: Translate): void {
    const { plan, where } = this;
    const floor = shownFloor(plan, this.floor);
    if (!plan || !where || !floor || !roomFor(plan, starter)) return;
    const ask: PlanAsk = { what: 'start-over', floorId: floor.id, starter };
    const names = { floor: floorName(plan, floor, t), starter: t(`plan.starter.${starter}`) };
    if (partsOf(floor).length > 0) report(this, 'plan-ask', { ...ask, question: { heading: t('plan.again.ask', names), text: t('plan.again.askText'), ok: t('plan.again.yes') } });
    else report(this, 'plan-edit', { edit: planAnswer(ask, plan, where, t)! });
  }

  override render() {
    const { plan, ctx } = this;
    if (!plan || !ctx) return nothing;
    const { t } = ctx;
    const floor = shownFloor(plan, this.floor);
    const what = floor && partsOf(floor).length > 0 ? 'plan.again' : 'plan.begin';
    return html`<div class="head"><h3 id="title">${t(what)}</h3> <span aria-hidden="true">·</span><span>${t(`${what}.text`)}</span></div>
      <div class="cards" role="group" aria-labelledby="title">${this.pictures.map(({ id, title, drawn }) => {
        const room = roomFor(plan, id);
        return html` <button class="card" aria-label=${room ? nothing : t(title)} aria-disabled=${room ? nothing : 'true'} aria-describedby=${room ? nothing : `why-${id}`} @click=${() => { this.begin(id, t); }}>
          <span class="picture">${drawn.map((floor) => html`<span><mh-plan-drawing mini .floor=${floor}></mh-plan-drawing></span>`)}</span><span>${t(title)}</span>
          ${room ? nothing : html`<span class="reason" id=${`why-${id}`}>${t('plan.floor.max')}</span>`}</button>`;
      })} <button class="card own" @click=${() => { report(this, 'plan-ground', null); }}><mh-icon name="add_photo_alternate"></mh-icon><span>${t('plan.starter.file')}</span></button></div>`;
  }
}

if (!customElements.get('mh-plan-floors')) customElements.define('mh-plan-floors', MhPlanFloors);
if (!customElements.get('mh-plan-starters')) customElements.define('mh-plan-starters', MhPlanStarters);

declare global {
  interface HTMLElementTagNameMap { 'mh-plan-floors': MhPlanFloors; 'mh-plan-starters': MhPlanStarters }
}
