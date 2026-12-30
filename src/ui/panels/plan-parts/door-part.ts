import { html, nothing, type TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import { setPart, type PartChange } from '../../../plan/draw';
import type { PlanNow } from '../../../plan/parts';
import type { PlanDoor, PlanFloor, PlanOutline, PlanPoint } from '../../../plan/types';
import { inWall, wallsOf, type Wall } from '../../../plan/walls';
import { changed, PlanPanelPart, type PlanChange } from './part';
import '../../parts/button';
import '../../parts/choice-group';
import '../../parts/icon';
import '../../parts/text-field';

// Whether it is a door or a window, how wide it is, where in its wall and which way it opens.

/** How far one that is open stands from its wall in the drawing, and in how many steps that is shown. */
const OPEN = Math.PI / 3;
const STEPS = 6;

/** What it goes through when it opens: from the end it turns around, along itself, and with the circle of the other end. */
export function swingOf({ x1, y1, x2, y2, hinge, side }: PlanDoor): PlanOutline {
  const [from, to]: [PlanPoint, PlanPoint] = hinge === 'start' ? [[x1, y1], [x2, y2]] : [[x2, y2], [x1, y1]];
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const way = (hinge === 'start') === (side === 1) ? OPEN : -OPEN;
  return {
    points: [from, ...Array.from({ length: STEPS + 1 }, (_, i): PlanPoint => {
      const [across, down] = [Math.cos((way * i) / STEPS), Math.sin((way * i) / STEPS)];
      return [from[0] + dx * across - dy * down, from[1] + dx * down + dy * across];
    })],
  };
}

/** `place`: how far it is from where the walls that it can go along begin, on the left or at the top. `along`: 1 when it goes that way itself, from its first end to its second. */
interface InWall { place: number; along: 1 | -1 }

/**
 * Walls that lie over each other count as one, for a door goes from one into the next: so the same place is the same number
 * whichever of them it is in. How wide it is does not change that. Null when it is in none.
 */
function placeIn(door: PlanDoor, floor: PlanFloor): InWall | null {
  const long = ({ a, b }: Wall): number => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const walls = wallsOf(floor);
  const [own] = walls.filter((one) => inWall(door, [one])).sort((one, other) => long(other) - long(one));
  if (!own) return null;
  const [dx, dy] = [own.b[0] - own.a[0], own.b[1] - own.a[1]];
  const way = (Math.abs(dx) >= Math.abs(dy) ? dx : dy) > 0 ? long(own) : -long(own);
  const [across, down] = [dx / way, dy / way];
  const along = ([x, y]: PlanPoint): number => x * across + y * down;
  const [first, second] = [along([door.x1, door.y1]), along([door.x2, door.y2])];
  // the line that it moves on, which can be beside that of a wall
  const beside = ((door.y1 + door.y2) * across - (door.x1 + door.x2) * down) / 2;
  const onLine = (at: number): PlanPoint => [at * across - beside * down, at * down + beside * across];
  const pieces = walls.flatMap((wall) => {
    const [from, to] = [along(wall.a), along(wall.b)].sort((one, other) => one - other) as [number, number];
    const [[x1, y1], [x2, y2]] = [onLine(from), onLine(to)];
    return inWall({ x1, y1, x2, y2 }, [wall]) ? [{ from, to }] : [];
  });
  let start = Math.min(along(own.a), along(own.b));
  for (let before; (before = pieces.find(({ from, to }) => from < start && to > start)); ) start = before.from;
  return { place: Math.max(0, Math.round(Math.min(first, second) - start)), along: first <= second ? 1 : -1 };
}

export class MhPlanDoorPart extends PlanPanelPart {
  /** The way it opens that lights up in the drawing now. */
  private lights = '';

  private floorIn(now: PlanNow | null): PlanFloor | undefined {
    return now?.view.floors.find(({ id }) => id === this.floor);
  }

  private doorIn(now: PlanNow | null): PlanDoor | undefined {
    const { thing } = this;
    return thing?.kind === 'door' ? this.floorIn(now)?.doors.find(({ id }) => id === thing.id) : undefined;
  }

  /** A door that is closed does not show it by itself. */
  protected override willUpdate(): void {
    const door = this.doorIn(this.now);
    const area = door ? swingOf(door) : null;
    const lights = JSON.stringify([door?.id, area]);
    if (lights === this.lights) return;
    this.lights = lights;
    this.tell('plan-mark', { area });
  }

  private with(from: PlanNow, id: string, change: PartChange<'door'>): PlanChange {
    return changed(from, setPart(from.view, this.floor, { kind: 'door', id }, change, from.spots));
  }

  private set(id: string, change: PartChange<'door'>, said?: string): void {
    const { now } = this;
    if (now) this.tell('plan-draw', { drawn: setPart(now.view, this.floor, { kind: 'door', id }, change, now.spots), said });
  }

  /** So far from where its walls begin, or as near to that as it can go: from one wall into the next, and so in more than one step. */
  private placed(from: PlanNow, id: string, place: number): PlanChange {
    const standing = (now: PlanNow): InWall | null => {
      const [floor, door] = [this.floorIn(now), this.doorIn(now)];
      return floor && door ? placeIn(door, floor) : null;
    };
    let [now, stood] = [from, standing(from)];
    if (!stood) return 'wall';
    for (;;) {
      const next = this.with(now, id, { slide: (place - stood.place) * stood.along });
      if (typeof next === 'string') return next;
      const stands = standing(next);
      if (!stands || Math.abs(place - stands.place) >= Math.abs(place - stood.place)) return now;
      [now, stood] = [next, stands];
    }
  }

  override render(): TemplateResult | typeof nothing {
    const { ctx } = this;
    const [floor, door] = [this.floorIn(this.now), this.doorIn(this.now)];
    if (!ctx || !floor || !door) return nothing;
    const { t } = ctx;
    const { id, kind, hinge, side, x1, y1, x2, y2 } = door;
    const [title, along] = [t('plan.door.kind'), t('plan.door.along')];
    const stood = placeIn(door, floor);
    const turn = (label: string, change: PartChange<'door'>): TemplateResult =>
      html`<mh-button variant="tonal" @click=${() => { this.set(id, change, label); }}><mh-icon name="flip"></mh-icon>${label}</mh-button>`;
    return html`<section><h3>${title}</h3><mh-choice-group label=${title} .value=${live(kind)}
        .options=${[{ id: 'door', label: t('plan.kind.door'), icon: 'door_front' }, { id: 'window', label: t('plan.kind.window'), icon: 'window' }]}
        @change=${(event: CustomEvent<{ value: string }>) => { event.stopPropagation(); this.set(id, { kind: event.detail.value as PlanDoor['kind'] }); }}></mh-choice-group></section>
      <section><h3>${t('plan.place')}</h3><div class="rows">
        <div class="fields">${this.fields.number(t('plan.place.w'), Math.round(Math.hypot(x2 - x1, y2 - y1)), (from, width) => this.with(from, id, { width }), !stood)}
          ${stood ? this.fields.number(along, stood.place, (from, place) => this.placed(from, id, place)) : html`<mh-text-field label=${along} disabled></mh-text-field>`}</div>
        ${stood ? nothing : html`<p class="help">${t('plan.door.noWall')}</p>`}
        <div class="ways">${turn(t('plan.door.hinge'), { hinge: hinge === 'start' ? 'end' : 'start' })}${turn(t('plan.door.swing'), { side: side === 1 ? -1 : 1 })}</div></div></section>`;
  }
}

if (!customElements.get('mh-plan-door-part')) customElements.define('mh-plan-door-part', MhPlanDoorPart);

declare global {
  interface HTMLElementTagNameMap { 'mh-plan-door-part': MhPlanDoorPart }
}
