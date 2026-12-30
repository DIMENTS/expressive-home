import { LitElement, css, html, nothing, svg, unsafeCSS } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import type { Rect, Size, Spot2 } from '../../plan/geometry';
import type { AlarmPlace, Edge, edgeLabels } from '../../plan/place';
import type { UiContext } from '../app/context';
import { PLAN_NARROW_MAX_PX } from '../breakpoints';
import type { AlarmMark } from '../model/plan-view';
import { pixels } from '../pixels';
import type { MhChip } from './chip';
import type { PlanBeside } from './plan-zoom';
import { sharedStyles } from './shared-styles';
import './chip';
import './icon';

/** The alarms beyond one edge of a plan. */
export type AlarmEdge = ReturnType<typeof edgeLabels>[number];

/**
 * The alarms of a floor, in a layer over its drawing: a red mark where the device is, and the label of the header, which
 * opens the window of that device. What is out of sight has a label at the edge that leads there: `plan-go` with the first
 * of its marks, and all of them. Everything here is in pixels of the box of the drawing, which this layer covers: it never
 * stands in what is zoomed. Own CSS cannot get at it, so nothing in it has a name.
 */
export class MhPlanAlarms extends LitElement {
  static override properties = {
    marks: { attribute: false },
    places: { attribute: false },
    edges: { attribute: false },
    slid: { attribute: false },
    ctx: { attribute: false },
    stop: { attribute: false },
  };

  /** Every alarm of the floor, those out of sight too. */
  declare marks: readonly AlarmMark[];
  /** Where the labels of those in sight are. One without a place is at its mark: an alarm is never left out. */
  declare places: readonly AlarmPlace[];
  declare edges: readonly AlarmEdge[];
  /** Where along its edge the middle of a label is, once a place was found where it covers nothing. */
  declare slid: ReadonlyMap<Edge, number>;
  declare ctx: UiContext | null;
  /** The mark whose label the Tab key comes to, for who goes over a whole plan with the arrows; null for every label. */
  declare stop: string | null;
  /** The label that has the focus, and whether Tab came to it when it got that. */
  private at: { id: string; reached: boolean } | null = null;

  constructor() {
    super();
    this.marks = [];
    this.places = [];
    this.edges = [];
    this.slid = new Map();
    this.ctx = null;
    this.stop = null;
  }

  static override styles = [sharedStyles, css`
    :host { position: absolute; inset: 0; container-type: inline-size; isolation: isolate; pointer-events: none; }
    /* as large as it is to touch; what is seen of it is in the middle */
    mh-chip { position: absolute; align-items: center; justify-content: center; height: var(--target-min); min-width: var(--target-min); pointer-events: auto; }
    mh-chip[data-mark] { left: var(--_x); top: var(--_y); }
    /* a long text ends in dots before its label is wider than the plan */
    .text { --_part: .75; }
    .text, .short { max-width: calc(100cqi * var(--_part)); overflow: hidden; text-overflow: ellipsis; }
    .mark {
      position: absolute; left: var(--_x); top: var(--_y); width: var(--plan-alarm-mark); height: var(--plan-alarm-mark); translate: -50% -50%;
      border-radius: var(--shape-full); background: var(--chip-alert-bg); box-shadow: 0 0 0 var(--plan-alarm-ring) var(--chip-alert-fg);
    }
    svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
    line { stroke: var(--c-error); stroke-width: var(--plan-alarm-line); }

    /* until its place is known: those at the sides stay clear of the corners, where one above or below can be */
    [data-edge="left"], [data-edge="right"] { top: var(--_along, clamp(1.5 * var(--target-min), var(--_y), 100% - 1.5 * var(--target-min))); translate: 0 -50%; }
    [data-edge="top"], [data-edge="bottom"] { left: var(--_along, clamp(25%, var(--_x), 75%)); translate: -50% 0; }
    [data-edge="left"] { left: var(--space-8); }
    [data-edge="right"] { right: var(--space-8); }
    [data-edge="top"] { top: 0; }
    [data-edge="bottom"] { bottom: 0; }
    .short { --_part: .25; }
    [data-edge] mh-icon { --_quarters: 0; rotate: calc(90deg * var(--_quarters)); }
    [data-edge="bottom"] mh-icon { --_quarters: 1; }
    [data-edge="left"] mh-icon { --_quarters: 2; }
    [data-edge="top"] mh-icon { --_quarters: 3; }

    @container (width < ${unsafeCSS(PLAN_NARROW_MAX_PX)}px) {
      .name { position: absolute; width: 0; height: 0; overflow: hidden; clip-path: inset(50%); }
    }
  `];

  private label(id: string): MhChip | null {
    return [...this.renderRoot.querySelectorAll<MhChip>('mh-chip[data-mark]')].find((chip) => chip.dataset['mark'] === id) ?? null;
  }

  /** How large each label is to touch, for whoever looks for a place for it; what is only at an edge is not there. */
  sizes(): ReadonlyMap<string, Size> {
    return new Map([...this.renderRoot.querySelectorAll<MhChip>('mh-chip[data-mark]')].map((chip) => [chip.dataset['mark']!, { w: chip.offsetWidth, h: chip.offsetHeight }]));
  }

  /** What the labels at the edges take now, for whoever slides them along and has to stay clear of them. */
  taken(): { edge: Edge; label: Rect }[] {
    const own = this.getBoundingClientRect();
    return [...this.renderRoot.querySelectorAll<MhChip>('mh-chip[data-edge]')].map((chip) => {
      const { left, top, width, height } = chip.getBoundingClientRect();
      return { edge: chip.dataset['edge'] as Edge, label: { x: left - own.left, y: top - own.top, w: width, h: height } };
    });
  }

  /**
   * What goes along with a plan that moves: everything with a place on it, a label and its line with the mark they are of. The
   * labels at the edges stay there.
   */
  goes(): PlanBeside[] {
    const beside = <E extends HTMLElement | SVGElement>(selector: string, placeOf: (element: E) => Spot2 | undefined): PlanBeside[] =>
      [...this.renderRoot.querySelectorAll<E>(selector)].flatMap((element) => { const of = placeOf(element); return of ? [{ element, of }] : []; });
    return [
      ...beside<HTMLElement>('.mark', ({ dataset }) => this.marks.find(({ point }) => point === dataset['point'])?.at),
      ...beside<MhChip>('mh-chip[data-mark]', ({ dataset }) => this.marks.find(({ id }) => id === dataset['mark'])?.at),
      // drawn from its mark
      ...beside<SVGLineElement>('line', (line) => ({ x: Number(line.getAttribute('x1')), y: Number(line.getAttribute('y1')) })),
    ];
  }

  /** Brings the keyboard to the label of a mark; false when it has none, as when it is out of sight. */
  focusOn(id: string): boolean {
    const button = this.label(id)?.shadowRoot?.querySelector('button');
    button?.focus();
    return button !== null && button !== undefined;
  }

  private go(ids: readonly string[]): void {
    this.dispatchEvent(new CustomEvent('plan-go', { detail: { id: ids[0]!, ids: [...ids] }, bubbles: true, composed: true }));
  }

  /** The alarms that have no label at an edge. */
  private inSight(): AlarmMark[] {
    const beyond = new Set(this.edges.flatMap(({ ids }) => ids));
    return this.marks.filter(({ id }) => !beyond.has(id));
  }

  protected override willUpdate(): void {
    // one that went out of sight took the focus along
    if (this.at && !this.label(this.at.id)) this.at = null;
  }

  protected override updated(): void {
    const put = (element: HTMLElement | null | undefined, { x, y }: Spot2): void => {
      element?.style.setProperty('--_x', pixels(x));
      element?.style.setProperty('--_y', pixels(y));
    };
    const places = new Map(this.places.map(({ id, at }) => [id, at]));
    const points = new Map([...this.renderRoot.querySelectorAll<HTMLElement>('.mark')].map((mark) => [mark.dataset['point'], mark]));
    for (const { id, point, at } of this.inSight()) {
      put(points.get(point), at);
      put(this.label(id), places.get(id) ?? at);
    }
    for (const { edge, at } of this.edges) {
      const [label, along] = [this.renderRoot.querySelector<HTMLElement>(`[data-edge="${edge}"]`), this.slid.get(edge)];
      put(label, at);
      if (along === undefined) label?.style.removeProperty('--_along');
      else label?.style.setProperty('--_along', pixels(along));
    }
  }

  /** Whether Tab comes to this label. One that has the focus stays as it is until that goes: a browser lets go of what is in an element whose tabindex goes. */
  private reached(id: string): boolean {
    return this.at?.id === id ? this.at.reached : this.stop === null || this.stop === id;
  }

  private readonly onFocus = (event: Event): void => {
    const chip = event.currentTarget as HTMLElement;
    this.at = { id: chip.dataset['mark']!, reached: !chip.hasAttribute('tabindex') };
  };

  private readonly onBlur = (): void => {
    this.at = null;
    this.requestUpdate();
  };

  private renderEdge({ edge, ids }: AlarmEdge, { t }: UiContext) {
    const there = ids.flatMap((id) => this.marks.filter((mark) => mark.id === id));
    const [first] = there;
    if (!first) return nothing;
    const many = there.length > 1 ? t('plan.edge.many', { n: there.length }) : '';
    const names = [many, ...there.map(({ alarm }) => alarm.text)].filter(Boolean).join(', ');
    const arrow = html`<mh-icon name="chevron_right" aria-hidden="true"></mh-icon>`;
    return html`<mh-chip data-edge=${edge} icon="warning" tone="alert" interactive @click=${() => this.go(ids)}>${edge === 'left' ? arrow : nothing}<span
      class="short" aria-hidden="true">${many || first.alarm.name || first.alarm.alarm}</span>${edge === 'left' ? nothing : arrow}<span class="unseen">${t('plan.edge.said', { names })}</span></mh-chip>`;
  }

  override render() {
    const { ctx } = this;
    if (!ctx) return nothing;
    const marks = this.inSight();
    const lines = this.places.flatMap(({ line }) => (line ? [line] : []));
    return html`${lines.length > 0 ? html`<svg aria-hidden="true">${lines.map(([from, to]) => svg`<line x1=${from.x} y1=${from.y} x2=${to.x} y2=${to.y}></line>`)}</svg>` : nothing}
      ${repeat([...new Set(marks.map(({ point }) => point))], (point) => point, (point) => html`<span class="mark" data-point=${point} aria-hidden="true"></span>`)}
      ${repeat(marks, ({ id }) => id, ({ id, alarm }) => html`<mh-chip data-mark=${id} tabindex=${this.reached(id) ? nothing : '-1'} @focusin=${this.onFocus} @focusout=${this.onBlur} icon="warning" tone="alert" interactive
        @click=${() => ctx.actions.openDevice(alarm.deviceId)}><span class="text"><span class="name">${ctx.t('chip.alarm', { device: alarm.name, alarm: '' })}</span>${alarm.alarm}</span></mh-chip>`)}
      ${repeat(this.edges, ({ edge }) => edge, (edge) => this.renderEdge(edge, ctx))}`;
  }
}

if (!customElements.get('mh-plan-alarms')) customElements.define('mh-plan-alarms', MhPlanAlarms);

declare global {
  interface HTMLElementTagNameMap { 'mh-plan-alarms': MhPlanAlarms }
}
