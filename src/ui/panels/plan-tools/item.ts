import { LitElement, css, html, nothing } from 'lit';
import type { Translate } from '../../../i18n';
import { addItem } from '../../../plan/draw';
import { startSize } from '../../../plan/furniture';
import { freePlace } from '../../../plan/parts';
import { ITEM_KINDS, PLAN_GRID, PLAN_SIDE, type PlanFloor, type PlanItemKind, type PlanPoint } from '../../../plan/types';
import { PHONE_MAX_PX } from '../../breakpoints';
import { sharedStyles } from '../../parts/shared-styles';
import type { ToolHost, ToolMaker } from './tool';
import '../../parts/plan-drawing';

// Putting furniture and stairs on the plan: a row to choose a piece from, which then stands in the middle of what is seen.

/** How wide and high the picture of a piece is, and how much of that is left free on every side, for lines are drawn on the edge. */
const PICTURE = { side: 100, free: 6 } as const;

/** A floor with nothing but that on it, as large as it can be there. */
function pictureOf(kind: PlanItemKind): PlanFloor {
  const { w, h } = startSize(kind, { w: PLAN_SIDE, h: PLAN_SIDE, items: [] });
  const { side, free } = PICTURE;
  const scale = (side - 2 * free) / Math.max(w, h);
  const [wide, high] = [w * scale, h * scale];
  const item = { id: kind, kind, x: (side - wide) / 2, y: (side - high) / 2, w: wide, h: high, turn: 0 as const };
  return { id: kind, name: '', w: side, h: side, rooms: [], shapes: [], items: [item], doors: [], texts: [] };
}
const PICTURES = ITEM_KINDS.map((kind) => ({ kind, floor: pictureOf(kind) }));

/** All furniture as one row for the keys. It takes the focus as soon as it is there, and reports `pick` { kind }. */
export class MhPlanItems extends LitElement {
  static override properties = { t: { attribute: false }, kind: { type: String } };

  declare t: Translate | null;
  /** The one that Tab comes to. */
  declare kind: PlanItemKind;

  constructor() {
    super();
    this.t = null;
    this.kind = ITEM_KINDS[0];
  }

  static override styles = [sharedStyles, css`
    :host { display: block; }
    .row { display: flex; flex-wrap: wrap; gap: var(--space-8); }
    button {
      all: unset; box-sizing: border-box; cursor: pointer; display: inline-flex; align-items: center; gap: var(--space-8); min-height: var(--target-min); padding: var(--space-4) var(--space-16) var(--space-4) var(--space-10);
      border-radius: var(--shape-md); background: var(--c-surface); color: var(--c-on-surface); box-shadow: inset 0 0 0 var(--field-outline-width) var(--c-outline-variant);
      font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong);
    }
    button:hover { background: color-mix(in srgb, currentColor var(--state-hover), var(--c-surface)); }
    button:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
    /* the lines shrink along with the piece, so here they are wider than on a plan; and no corner of it is cut off */
    .picture { position: relative; flex: none; width: var(--space-32); height: var(--space-32); --plan-floor: transparent; --plan-radius: 0; --plan-item: currentColor; --plan-item-width: var(--space-4); }
    /* on a phone it is one line that goes under the finger, so that the plan below it stays in sight */
    @media (width < ${PHONE_MAX_PX}px) { .row { flex-wrap: nowrap; overflow-x: auto; margin: calc(-1 * var(--space-6)); padding: var(--space-6); scrollbar-width: none; } button { flex: none; } }
  `];

  protected override firstUpdated(): void {
    this.focus();
  }

  override focus(options?: FocusOptions): void {
    this.shadowRoot?.querySelector<HTMLElement>('[tabindex="0"]')?.focus(options);
  }

  private onKey(event: KeyboardEvent, at: number): void {
    // the one that took the tool can still be down, and a browser clicks again for as long as it is
    if (event.key === 'Enter' && event.repeat) event.preventDefault();
    const count = ITEM_KINDS.length;
    const places: Readonly<Record<string, number>> = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1 + count, ArrowUp: at - 1 + count, Home: 0, End: count - 1 };
    const place = places[event.key];
    if (place === undefined) return;
    event.preventDefault();
    this.kind = ITEM_KINDS[place % count]!;
    void this.updateComplete.then(() => { this.focus(); });
  }

  override render() {
    const { t } = this;
    if (!t) return nothing;
    return html`<div class="row" role="toolbar" aria-label=${t('plan.item.choose')}>${PICTURES.map(({ kind, floor }, at) => html`<button tabindex=${kind === this.kind ? '0' : '-1'}
      @keydown=${(event: KeyboardEvent) => { this.onKey(event, at); }} @click=${() => { this.dispatchEvent(new CustomEvent('pick', { detail: { kind } })); }}>
      <span class="picture"><mh-plan-drawing mini .floor=${floor}></mh-plan-drawing></span><span>${t(`plan.item.${kind}`)}</span></button>`)}</div>`;
  }
}

/** The middle for a new piece: as near to there as the edges let it, and a line of the grid beside another one that has its middle there. */
function middleFor(kind: PlanItemKind, [x, y]: PlanPoint, floor: PlanFloor): PlanPoint {
  const { w, h } = startSize(kind, floor);
  // where the corner at the top left can be
  const room = { w: floor.w - w, h: floor.h - h };
  const cornerAt = (across: number, down: number): PlanPoint => [Math.min(room.w, Math.max(0, across - w / 2)), Math.min(room.h, Math.max(0, down - h / 2))];
  const [left, top] = freePlace(floor.items.map((item) => [item.x + item.w / 2 - w / 2, item.y + item.h / 2 - h / 2]), cornerAt(x, y), PLAN_GRID, room);
  return [left + w / 2, top + h / 2];
}

export const itemTool: ToolMaker = () => {
  let host: ToolHost | null = null;
  /** What was chosen last: the one that the keys begin at when there is one more to come. */
  let last: PlanItemKind = ITEM_KINDS[0];
  const pick = (kind: PlanItemKind): void => {
    if (!host) return;
    const { t } = host;
    const floor = host.floor();
    last = kind;
    const drawn = addItem(host.view(), floor.id, kind, middleFor(kind, host.middle(), floor), host.spots());
    if (host.commit(drawn, t('plan.drew.added', { name: t(`plan.item.${kind}`) })) && drawn.ok) host.choose(drawn.part ?? null);
  };
  const none = (): void => { /* it is moved once it stands there */ };
  return {
    hint: () => 'plan.draw.item',
    begin: (to) => { host = to; },
    stop: () => { host = null; },
    down: none, move: none, up: none,
    key: () => false,
    render: () => nothing,
    offer: () => (host ? html`<mh-plan-items .t=${host.t} .kind=${last} @pick=${(event: CustomEvent<{ kind: PlanItemKind }>) => { pick(event.detail.kind); }}></mh-plan-items>` : nothing),
  };
};

if (!customElements.get('mh-plan-items')) customElements.define('mh-plan-items', MhPlanItems);

declare global {
  interface HTMLElementTagNameMap { 'mh-plan-items': MhPlanItems }
}
