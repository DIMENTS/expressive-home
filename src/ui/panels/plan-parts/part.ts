import { LitElement, css, html, nothing, type PropertyDeclarations, type ReactiveControllerHost, type TemplateResult } from 'lit';
import type { Translate } from '../../../i18n';
import { withFields } from '../../../layout/slots';
import type { Drawn, DrawNo, SpotsOf } from '../../../plan/draw';
import { settledNow, spotAt, type PlanNow, type PlanThing } from '../../../plan/parts';
import type { PlanOutline, PlanPoint, PlanSpot } from '../../../plan/types';
import type { UiContext } from '../../app/context';
import { parseNumber } from '../../model/smart-settings';
import type { PointView } from '../../model/plan-view';
import { sharedStyles } from '../../parts/shared-styles';
import { panelStyles } from '../panel-styles';
import '../../parts/text-field';

// What the parts of the panel beside a floor plan have in common: what they are given, what they tell, and fields to type in.

/**
 * `plan-draw`: something was done to the drawing, or could not be. `spots`: the places of all tiles after it, only when it was
 * made of a plan from before. `group`: changes with the same one after each other are one step back. `said`: for a screen reader.
 * When the plan does not become so, the event is prevented.
 */
export interface PlanDrawDetail { drawn: Drawn; spots?: SpotsOf; group?: string | undefined; said?: string | undefined }
/** `plan-spot`: this is another one of the point that is chosen from now on; undefined takes it away. `said`: for a screen reader, once it is so. */
export interface PlanSpotDetail { change: { [K in keyof PlanSpot]?: PlanSpot[K] | undefined }; group?: string | undefined; said?: string | undefined }
/**
 * `plan-outline`: somebody wants to draw an outline over the plan. `done`: with its corners, or null when it was stopped; no
 * `done` at all when nobody wants it any more. What it gives back is another one of the point that was chosen: that is not told
 * as `plan-spot`, for the part that asked can be gone by then, such as when a phone was turned on its side.
 */
export interface PlanOutlineDetail { done: ((points: readonly PlanPoint[] | null) => PlanSpotDetail | void) | null }
/** `plan-mark`: this lights up in the drawing until it is told again, until its part is gone or something else is chosen; `corner`: which one of what is chosen. */
export interface PlanMarkDetail { area?: PlanOutline | null; corner?: number | null }

export type PlanChange = PlanNow | DrawNo;

/** For a place that a screen reader listens to: the same words are only heard again when something about them is new, and a space is not heard. */
export const heardAgain = (was: string, text: string): string => (text !== '' && was === text ? `${text}\u00a0` : text);
/** What is typed in one field of a thing: how the plan was before it, and how it is with what was typed so far. */
interface Typing { of: PlanThing; field: string; text: string; start: PlanNow; to: PlanNow }

/** The same, whatever the order of the fields is. */
function sameData(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false;
  const [one, other] = [a as Record<string, unknown>, b as Record<string, unknown>];
  const keys = Object.keys(one);
  return keys.length === Object.keys(other).length && keys.every((key) => Object.hasOwn(other, key) && sameData(one[key], other[key]));
}

/** `put`: the plan from now on, or why it cannot be so. */
interface FieldsOf { now(): PlanNow | null; thing(): PlanThing | null; t(): Translate; put(to: PlanChange, group: string): void }

/**
 * The fields of a panel. What is typed is told with every key and is one step back; it stands there as it was typed until the
 * field is left, and then what became of it.
 */
export class PlanFields {
  private readonly host: ReactiveControllerHost;
  private readonly of: FieldsOf;
  private typing: Typing | null = null;

  constructor(host: ReactiveControllerHost, of: FieldsOf) {
    this.host = host;
    this.of = of;
  }

  /** What is typed in it now; null: nothing, so it shows what the plan has. */
  typed(field: string): string | null {
    return this.typingIn(field)?.text ?? null;
  }

  /** What is typed goes with the thing that it was typed for. */
  private typingIn(field: string): Typing | null {
    const { typing } = this;
    const thing = this.of.thing();
    return typing && typing.field === field && thing && typing.of.kind === thing.kind && typing.of.id === thing.id ? typing : null;
  }

  /**
   * What is typed in a field, and what that makes of the plan as it was before; null: nothing yet. So what "1" and "16" do on
   * the way to "160", such as making a door narrower, is not there in the end.
   */
  type(field: string, text: string, change: ((from: PlanNow) => PlanChange) | null): void {
    const [now, thing] = [this.of.now(), this.of.thing()];
    if (!now || !thing) return;
    const typing = this.typingIn(field);
    const start = typing && sameData(typing.to, now) ? typing.start : now;
    const made = change?.(start) ?? now;
    const to = typeof made === 'string' ? now : change ? settledNow(start, made) : now;
    this.typing = { of: thing, field, text, start, to };
    this.of.put(typeof made === 'string' ? made : to, `plan:field:${thing.id}:${field}`);
    this.host.requestUpdate();
  }

  /** The field is left. */
  readonly leave = (): void => {
    if (!this.typing) return;
    this.typing = null;
    this.host.requestUpdate();
  };

  /** A field with a number of units. `field`: what it is known by, when others have that label too or it is not always of the same. */
  number(label: string, value: number, change: (from: PlanNow, value: number) => PlanChange, disabled = false, field = label): TemplateResult {
    const text = this.typed(field);
    const wrong = text !== null && parseNumber(text) === null;
    return html`<mh-text-field digits label=${label} .value=${text ?? String(value)} ?disabled=${disabled} state=${wrong ? 'error' : nothing} help=${wrong ? this.of.t()('smart.pick.invalid') : nothing}
      @input=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        const number = parseNumber(event.detail.value);
        this.type(field, event.detail.value, number === null || number === undefined ? null : (from) => change(from, Math.round(number)));
      }} @submit=${(event: Event) => { event.stopPropagation(); this.leave(); }} @focusout=${this.leave}></mh-text-field>`;
  }
}

/** What a change of the drawing makes of the whole plan. */
export const changed = (now: PlanNow, drawn: Drawn): PlanChange => (!drawn.ok ? drawn.no : drawn.view === now.view ? now : { ...now, view: drawn.view });

/** What another one of a point makes of the whole plan; one that is gone changes nothing. */
export function withSpot(now: PlanNow, id: string, change: PlanSpotDetail['change']): PlanNow {
  const found = spotAt(now, id);
  if (!found) return now;
  const { tileId, place } = found;
  return { ...now, spots: { ...now.spots, [tileId]: now.spots[tileId]!.map((spot, i) => (i === place ? withFields(spot, change as Partial<PlanSpot>) : spot)) } };
}

/** How the inside of the panel is arranged, in every part of it. */
export const partStyles = css`
  .fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-8); }
  .rows { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-8); }
  .help { margin: var(--space-8) var(--space-4) 0; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
  .ways { display: flex; flex-wrap: wrap; gap: var(--space-8); }
`;

/**
 * A part of the panel with a file of its own. What it draws stands between the rest as if it were in the panel itself, and one
 * that draws nothing takes no room. It tells `plan-draw`, `plan-spot`, `plan-outline` and `plan-mark`.
 */
export abstract class PlanPanelPart extends LitElement {
  static override properties: PropertyDeclarations = { now: { attribute: false }, floor: { type: String }, thing: { attribute: false }, point: { attribute: false }, ctx: { attribute: false } };
  static override styles = [sharedStyles, panelStyles, partStyles, css`:host { display: contents; }`];

  /** The plan with the places of all tiles, as it is seen. */
  declare now: PlanNow | null;
  /** The floor that is shown, by its id. */
  declare floor: string;
  /** What is chosen; null: nothing. */
  declare thing: PlanThing | null;
  /** What it shows, when it is a point. */
  declare point: PointView | null;
  declare ctx: UiContext | null;

  protected readonly fields = new PlanFields(this, {
    now: () => this.now, thing: () => this.thing, t: () => this.ctx!.t,
    put: (to, group) => { this.tell('plan-draw', typeof to === 'string' ? { drawn: { ok: false, no: to }, group } : { drawn: { ok: true, view: to.view }, spots: to.spots, group }); },
  });

  /** What it is in, for as long as it lights something up: once it is gone nobody hears it itself. */
  private lit: Element | null = null;

  constructor() {
    super();
    this.now = null;
    this.floor = '';
    this.thing = null;
    this.point = null;
    this.ctx = null;
  }

  /** False: the plan did not become so, and why is said already. */
  protected tell(type: 'plan-draw', detail: PlanDrawDetail): boolean;
  protected tell(type: 'plan-spot', detail: PlanSpotDetail): void;
  protected tell(type: 'plan-outline', detail: PlanOutlineDetail): void;
  protected tell(type: 'plan-mark', detail: PlanMarkDetail): void;
  protected tell(type: string, detail: unknown): boolean | void {
    if (type === 'plan-mark') { const root = this.getRootNode(); this.lit = root instanceof ShadowRoot ? root.host : null; }
    const taken = this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true, cancelable: true }));
    // what was chosen and is not taken goes back to what it was
    this.requestUpdate();
    return taken;
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.lit?.dispatchEvent(new CustomEvent<PlanMarkDetail>('plan-mark', { detail: {}, bubbles: true, composed: true }));
    this.lit = null;
  }

  override render(): TemplateResult | typeof nothing {
    return nothing;
  }
}
