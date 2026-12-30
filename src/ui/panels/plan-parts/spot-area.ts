import { css, html, nothing, type PropertyDeclarations, type PropertyValues, type TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import type { TileSpec } from '../../../dashboard/types';
import { baseIdOf } from '../../../homey/map';
import { areaAt, areasOf, outlineKey, sameOutline } from '../../../plan/area';
import { spotAt } from '../../../plan/parts';
import type { PlanFloor, PlanOutline, PlanSpot } from '../../../plan/types';
import { PlanPanelPart, type PlanSpotDetail } from './part';
import '../../parts/button';
import '../../parts/icon';
import '../../parts/radio-list';

// What takes the colour of a device: a room, a shape, a door, a window or an outline of ones own.

/** Whether it can be chosen how a point looks. */
export const SPOT_AREA: boolean = true;

/** An outline that is of nothing on the floor; what is on it goes by its id, which is never like this. */
const OWN = '*';
/** What nothing in the list is. */
const NONE = '';

interface Area { key: string; name: string; area: PlanOutline }

/** Whether a tile is about a door or a window that can be open, so that this is what takes the colour and not the room. */
function tellsOpening(spec: TileSpec | null | undefined): boolean {
  const ids = spec?.kind === 'multi' ? spec.capabilityIds : spec?.kind === 'sensor' || spec?.kind === 'generic' ? [spec.capabilityId] : [];
  return ids.some((id) => id !== null && baseIdOf(id) === 'alarm_contact');
}

export class MhPlanSpotArea extends PlanPanelPart {
  static override properties: PropertyDeclarations = { drawing: { type: Boolean }, over: { state: true } };
  static override styles = [...PlanPanelPart.styles, css`
    /* a house has many doors and windows: the drawing stays in sight beside them, and half a row says that there is more */
    .areas { max-height: calc(var(--radio-height) * 5.5); overflow: auto; }
  `];

  /** An outline is being drawn for the point. */
  declare drawing: boolean;
  /** What the mouse is on in the list. */
  private declare over: string;
  /** What was chosen from the list: a room and a shape can have the very same outline. */
  private picked = '';
  /** The point it is about, and what lights up in the drawing for it. */
  private marked = '';
  /** Which one was brought into sight in the list. */
  private seen = NONE;

  constructor() {
    super();
    this.drawing = false;
    this.over = NONE;
  }

  /** Everything on the floor that can take the colour, and which one does; an outline of ones own is only there when it does. */
  private get found(): { floor: PlanFloor; spot: PlanSpot; areas: Area[]; taken: Area | undefined } | null {
    const { now, thing, ctx } = this;
    const floor = now?.view.floors.find(({ id }) => id === this.floor);
    const spot = now && thing?.kind === 'point' ? spotAt(now, thing.id)?.spot : undefined;
    if (!ctx || !floor || !spot) return null;
    const { look, area } = spot;
    const areas = areasOf(floor, ctx.t);
    if (look !== 'area' || !area) return { floor, spot, areas, taken: undefined };
    const same = areas.filter((one) => sameOutline(one.area, area));
    const own: Area = { key: OWN, name: ctx.t('plan.area.own'), area };
    return { floor, spot, areas: same.length > 0 ? areas : [...areas, own], taken: same.find(({ key }) => key === this.picked) ?? same[0] ?? own };
  }

  protected override willUpdate(changes: PropertyValues): void {
    super.willUpdate(changes);
    const { found, thing } = this;
    if (!found || !thing) return;
    const area = (found.areas.find(({ key }) => key === this.over) ?? found.taken)?.area ?? null;
    // it goes out by itself when something else is chosen
    const marked = `${thing.id} ${area ? outlineKey(area) : ''}`;
    if (marked === this.marked) return;
    this.marked = marked;
    this.tell('plan-mark', { area });
  }

  /** It was only just chosen that something has to take the colour: what that is most likely to be does, and otherwise it is drawn. */
  protected override firstUpdated(): void {
    const { found, point } = this;
    if (!found || found.taken || this.drawing) return;
    const { floor, spot } = found;
    const area = areaAt(floor, [spot.x, spot.y], tellsOpening(point?.spec));
    if (area) this.take(area);
    else this.draw();
  }

  protected override updated(changes: PropertyValues): void {
    super.updated(changes);
    const taken = this.found?.taken?.key ?? NONE;
    // the sheet of a phone was hidden while an outline was drawn, and what is hidden is not scrolled any more after it
    const back = changes.has('drawing') && !this.drawing;
    if (taken === this.seen && !back) return;
    this.seen = taken;
    void this.intoSight();
  }

  /** Scrolls the list to the one that takes the colour, and nothing around the list. */
  private async intoSight(): Promise<void> {
    const list = this.renderRoot.querySelector('mh-radio-list');
    await list?.updateComplete;
    const [around, one] = [list?.parentElement, list?.shadowRoot?.querySelector('[aria-checked="true"]')];
    if (!around || !one) return;
    const [seen, at] = [around.getBoundingClientRect(), one.getBoundingClientRect()];
    if (at.top < seen.top) around.scrollTop -= seen.top - at.top;
    else if (at.bottom > seen.bottom) around.scrollTop += at.bottom - seen.bottom;
  }

  /** What takes the colour from now on, and what a screen reader says of that: nobody chose it from the list, where it hears that already. */
  private byItself(area: PlanOutline): PlanSpotDetail {
    const t = this.ctx!.t;
    const name = this.found?.areas.find((one) => sameOutline(one.area, area))?.name ?? t('plan.area.own');
    return { change: { look: 'area', area }, said: t('tile.join', { a: t('plan.area.which'), b: name }) };
  }

  /** `chosen`: by hand from the list. */
  private take(area: PlanOutline, chosen = NONE): void {
    this.picked = chosen;
    // the mouse can still be where it was while the arrow keys choose
    this.over = NONE;
    this.tell('plan-spot', chosen === NONE ? this.byItself(area) : { change: { look: 'area', area } });
  }

  private draw(): void {
    this.over = NONE;
    this.tell('plan-outline', { done: (points) => (points ? this.byItself({ points: [...points] }) : undefined) });
  }

  private readonly onOver = (event: PointerEvent): void => {
    this.over = event.composedPath().flatMap((one) => (one instanceof HTMLElement ? one.dataset['id'] ?? [] : []))[0] ?? NONE;
  };

  override render(): TemplateResult | typeof nothing {
    const { ctx, found } = this;
    if (!ctx || !found) return nothing;
    const { t } = ctx;
    const { areas, taken } = found;
    const title = t('plan.area.which');
    return html`<section><h3>${title}</h3>
        ${areas.length === 0 ? nothing : html`<div class="row stack areas"><mh-radio-list label=${title} .value=${live(taken?.key ?? NONE)} .options=${areas.map(({ key, name }) => ({ id: key, label: name }))}
          @pointerover=${this.onOver} @pointerleave=${() => { this.over = NONE; }}
          @change=${(event: CustomEvent<{ value: string }>) => { event.stopPropagation(); const { value } = event.detail; this.take(areas.find(({ key }) => key === value)!.area, value); }}></mh-radio-list></div>`}
        <p class="help">${t('plan.area.text')}</p></section>
      <div class="ways"><mh-button variant="tonal" @click=${() => { this.draw(); }}><mh-icon name="pentagon"></mh-icon>${t('plan.area.draw')}</mh-button></div>`;
  }
}

if (!customElements.get('mh-plan-spot-area')) customElements.define('mh-plan-spot-area', MhPlanSpotArea);

declare global {
  interface HTMLElementTagNameMap { 'mh-plan-spot-area': MhPlanSpotArea }
}
