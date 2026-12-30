import { css, html, nothing, type ReactiveController, type ReactiveControllerHost, type TemplateResult } from 'lit';
import type { Translate } from '../../i18n/index';
import { sightOn, slideBy, toScreen, toUnits, zoomTo, type Fit, type Sight, type Spot2 } from '../../plan/geometry';
import { PLAN_LIMITS, type PlanPoint } from '../../plan/types';
import { pixels } from '../pixels';
import { LONG_PRESS_MOVE_PX } from './long-press';
import { OWN_SWIPE } from './swipe-boards';
import './icon';

/** How far the buttons zoom in, one after the other. */
const STEPS: readonly number[] = [1, 1.5, 2, 3, PLAN_LIMITS.zoom];
/** So far apart two places can each be touched; as `--target-min`. */
const APART = 48;
/** The click that ends a movement comes at once; after this long another click is another click. */
const SWALLOW_MS = 100;
const WHOLE: Sight = { zoom: 1, dx: 0, dy: 0 };
/** What is on its way by itself. */
const GLIDE = 'transform var(--motion-effects)';

const same = (a: Sight, b: Sight): boolean => a.zoom === b.zoom && a.dx === b.dx && a.dy === b.dy;
const middleOf = (a: Spot2, b: Spot2): Spot2 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * What stands beside a place on the plan, such as a label by the point that it is of, or the line between them: it keeps its
 * distance to that. `of`: where that is in the box of the stage, as the plan lay still last.
 */
export interface PlanBeside { element: HTMLElement | SVGElement; of: Spot2 }

/**
 * What moves on the screen while the plan does. `grows`: the drawing, which has its `sight` from here at all times, also when
 * it lies still, from its top left corner. `goes`: what stands on it in pixels of the screen, in the box of the stage: it goes
 * along with its place, which is its own top left corner unless it is said, and stays as large as it is. A whole svg without a
 * place is stretched along instead. `slides`: one element that holds all of that, except what is `beside` it: a plan that
 * only slides moves as one then, which is far less work than each of them by itself. What is only asked for while it moves
 * can be a getter.
 */
export interface PlanMoves {
  grows: readonly HTMLElement[];
  goes: readonly PlanGoes[];
  slides?: { whole: HTMLElement; beside: readonly PlanGoes[] } | undefined;
}
type PlanGoes = HTMLElement | SVGElement | PlanBeside;
/** Something that goes along, and where its place was before. */
interface Along { element: HTMLElement | SVGElement; at: Spot2 | null }

export interface PlanZoomOf {
  /** How the floor stands in the stage now; null while nobody knows. The stage is as large as its `box`. */
  fit(): Fit | null;
  /** A finger moved the plan, the page or two things apart: whatever it came down on is not tapped or held. */
  slid(): void;
  /** One finger, or the mouse, has something that stands on the plan: only with a second one the plan moves. Absent is never. */
  held?(): boolean;
  /** Everything lies still again: the time to find new places for names and labels. */
  settled(): void;
  /** Without it only the first thing in the stage moves. */
  moves?(): PlanMoves;
}

/**
 * Zooming and sliding a floor plan, with two fingers, with one once it is zoomed in, and with buttons. While it moves only
 * the `transform` of what is there changes; `sight` is what the plan lay still at last, and is what everything is placed by.
 * Zoomed in, the finger is that of the plan: no other dashboard comes then and the page does not scroll.
 */
export class PlanZoom implements ReactiveController {
  private readonly host: ReactiveControllerHost & HTMLElement;
  private readonly of: PlanZoomOf;
  /** Where it lay still last, and where it is now or is gliding to. */
  private rest: Sight = WHOLE;
  private now: Sight = WHOLE;
  /** How the floor stood in its box then. */
  private stood: Fit | null = null;
  private stage: HTMLElement | null = null;
  private stop: (() => void) | null = null;
  /** The fingers that are down, in the order in which they came, and where in the stage they are. */
  private readonly fingers = new Map<number, Spot2>();
  /** How the plan was taken hold of: again with every finger that comes or goes. */
  private grip: { sight: Sight; at: Spot2; apart: number; origin: Spot2 } | null = null;
  /** These fingers moved something: lifting them is no tap. */
  private moved = false;
  private liftedAt = Number.NEGATIVE_INFINITY;
  private gliding: ReturnType<typeof setTimeout> | null = null;
  /** The drawing, looked up once per movement. */
  private grows: readonly HTMLElement[] = [];
  /** What went along with this movement, and where its place was before; empty until it begins. */
  private along: Along[] = [];
  /** What holds all of it, with what is beside that, for as long as the plan only slid. */
  private one: { whole: HTMLElement; beside: Along[] } | null = null;
  /** It was zoomed in this movement: everything goes by itself until it lies still. */
  private apart = false;
  private moving = false;

  constructor(host: ReactiveControllerHost & HTMLElement, of: PlanZoomOf) {
    this.host = host;
    this.of = of;
    host.addController(this);
  }

  get sight(): Sight { return this.rest; }

  /** Whether a button for this step does something. */
  can(step: 1 | -1): boolean {
    return step > 0 ? this.now.zoom < PLAN_LIMITS.zoom : this.now.zoom > 1;
  }

  /** The box that the plan is seen through. For whoever draws it, to say after every drawing; null when there is none. */
  watch(stage: HTMLElement | null): void {
    if (stage === this.stage) return;
    this.release();
    this.stage = stage;
    if (stage && this.host.isConnected) this.listen(stage);
    this.lay();
  }

  /** To the next step of the buttons, around the middle. */
  zoomBy(step: 1 | -1): void {
    const { zoom } = this.now;
    const next = step > 0 ? STEPS.find((one) => one > zoom) : [...STEPS].reverse().find((one) => one < zoom);
    const fit = this.of.fit();
    if (next !== undefined && fit) this.go(zoomTo(this.now, next, { x: fit.box.w / 2, y: fit.box.h / 2 }, fit));
  }

  /** The whole plan again. `atOnce`: without gliding there, as for another floor. */
  fit(atOnce = false): void {
    if (this.of.fit()) this.go(WHOLE, atOnce);
  }

  /**
   * Glides there, at once with reduced motion: these places in the middle, each to be touched apart, and all of them in sight.
   * It zooms no further in or out than that takes, so to one place it only slides. `settled` follows also when it was there already.
   */
  showOn(points: readonly PlanPoint[]): void {
    const fit = this.of.fit();
    if (!fit || points.length === 0) return;
    const places = points.map((point) => toScreen(point, fit, WHOLE));
    const [across, down] = [places.map(({ x }) => x), places.map(({ y }) => y)].map((all) => ({ from: Math.min(...all), to: Math.max(...all) }));
    const room = Math.min(...([[fit.box.w, across!], [fit.box.h, down!]] as const).map(([size, { from, to }]) => (to > from ? (size - APART) / (to - from) : Infinity)));
    const zoom = Math.max(sightOn(points, APART, fit).zoom, Math.min(this.now.zoom, Math.max(1, room)));
    this.go(slideBy({ zoom, dx: 0, dy: 0 }, fit.box.w / 2 - ((across!.from + across!.to) / 2) * zoom, fit.box.h / 2 - ((down!.from + down!.to) / 2) * zoom, fit));
  }

  // ----- the page it is on -----

  hostConnected(): void {
    if (!this.stage || this.stop) return;
    this.listen(this.stage);
    this.host.requestUpdate();
  }

  hostDisconnected(): void {
    this.release();
  }

  /** Another size keeps what is in the middle there; another floor begins whole. */
  hostUpdate(): void {
    const [fit, was] = [this.of.fit(), this.stood];
    this.stood = fit ?? was;
    if (!fit || !was || same(this.now, WHOLE) || (fit.unit === was.unit && fit.turned === was.turned && fit.floor.w === was.floor.w && fit.floor.h === was.floor.h)) return;
    this.halt();
    if (fit.floor.w !== was.floor.w || fit.floor.h !== was.floor.h) this.now = WHOLE;
    else {
      const { zoom } = this.now;
      const middle = toScreen(toUnits({ x: was.box.w / 2, y: was.box.h / 2 }, was, this.now), fit, { zoom, dx: 0, dy: 0 });
      this.now = slideBy({ zoom, dx: 0, dy: 0 }, fit.box.w / 2 - middle.x, fit.box.h / 2 - middle.y, fit);
    }
    this.rest = this.now;
  }

  /** What was drawn anew has its place already when the plan lies still, and goes along when it does not. */
  hostUpdated(): void {
    if (!this.moving) this.lay();
    else {
      this.collect();
      this.put(this.now);
      this.glide(this.gliding !== null);
    }
  }

  // ----- how it is on the screen -----

  private moves(): PlanMoves {
    const first = this.stage?.firstElementChild;
    return this.of.moves?.() ?? { grows: first instanceof HTMLElement ? [first] : [], goes: [] };
  }

  /** Notes what goes along, and where its place is: a transform does not count in that. */
  private collect(): void {
    const { grows, goes, slides } = this.moves();
    const noted = (all: readonly PlanGoes[]): Along[] => all.map((one) => {
      if (!(one instanceof Element)) return { element: one.element, at: one.of };
      return { element: one, at: one instanceof HTMLElement ? { x: one.offsetLeft, y: one.offsetTop } : null };
    });
    this.grows = grows;
    this.along = noted(goes);
    this.one = slides ? { whole: slides.whole, beside: noted(slides.beside) } : null;
  }

  private put({ zoom, dx, dy }: Sight): void {
    const { rest, one } = this;
    const grows = zoom / rest.zoom;
    const [x, y] = [dx - rest.dx * grows, dy - rest.dy * grows];
    this.apart ||= grows !== 1;
    const asOne = one !== null && !this.apart;
    if (asOne) this.draw(rest.zoom, rest.dx, rest.dy);
    else this.draw(zoom, dx, dy);
    if (asOne) one.whole.style.setProperty('transform', `translate(${pixels(x)}, ${pixels(y)})`);
    else one?.whole.style.removeProperty('transform');
    for (const { element, at } of asOne ? one.beside : this.along) {
      element.style.setProperty('transform', at ? `translate(${pixels(at.x * (grows - 1) + x)}, ${pixels(at.y * (grows - 1) + y)})` : `translate(${pixels(x)}, ${pixels(y)}) scale(${grows})`);
    }
  }

  private draw(zoom: number, dx: number, dy: number): void {
    for (const element of this.grows) element.style.setProperty('transform', `translate(${pixels(dx)}, ${pixels(dy)}) scale(${zoom})`);
  }

  private glide(on: boolean): void {
    for (const { style } of [...this.grows, ...(this.one ? [this.one.whole] : []), ...this.along.map(({ element }) => element)]) {
      if (on) style.setProperty('transition', GLIDE);
      else style.removeProperty('transition');
    }
  }

  /** How everything is while the plan lies still. */
  private lay(): void {
    const { zoom, dx, dy } = this.rest;
    for (const { element } of this.along) element.style.removeProperty('transform');
    this.one?.whole.style.removeProperty('transform');
    this.along = [];
    this.one = null;
    this.apart = false;
    this.grows = this.stage ? this.moves().grows : [];
    for (const { style } of this.grows) {
      if (style.getPropertyValue('transform-origin') === '') style.setProperty('transform-origin', '0 0');
      if (zoom <= 1) style.removeProperty('transform');
    }
    if (zoom > 1) this.draw(zoom, dx, dy);
    this.own();
  }

  /** Whose a finger is that comes down from now on. */
  private own(): void {
    const zoomed = this.rest.zoom > 1;
    this.stage?.style.setProperty('touch-action', zoomed ? 'none' : 'pan-y');
    this.host.toggleAttribute(OWN_SWIPE, zoomed);
  }

  private show(sight: Sight): void {
    this.now = sight;
    if (!this.moving) this.collect();
    this.moving = true;
    this.put(sight);
  }

  /** What went along keeps that until the host has drawn everything on its new place, in the same moment. */
  private settle(): void {
    this.rest = this.now;
    this.moving = false;
    this.own();
    this.of.settled();
    this.host.requestUpdate();
  }

  // ----- by itself -----

  private go(to: Sight, atOnce = false): void {
    this.letFall();
    const [time] = /[\d.]+m?s/.exec(getComputedStyle(this.host).getPropertyValue('--motion-effects')) ?? ['0s'];
    const ms = atOnce || reducedMotion() || same(to, this.now) ? 0 : parseFloat(time) * (time.endsWith('ms') ? 1 : 1000);
    if (this.gliding !== null) clearTimeout(this.gliding);
    this.gliding = ms > 0 ? setTimeout(() => this.land(), ms) : null;
    if (!this.moving) this.collect();
    this.moving = true;
    this.glide(ms > 0);
    this.show(to);
    if (!(ms > 0)) this.settle();
  }

  /** It is where it was going, or that is where it is now. */
  private land(): void {
    if (this.gliding === null) return;
    this.halt();
    this.settle();
  }

  private halt(): void {
    if (this.gliding !== null) clearTimeout(this.gliding);
    this.gliding = null;
    this.glide(false);
    this.moving = false;
    this.letFall();
  }

  // ----- with fingers -----

  private readonly onDown = (event: PointerEvent): void => {
    // nobody told that the ones before were lifted
    if (event.isPrimary) this.letGo();
    if (event.button > 0 || !this.stage || !this.of.fit()) return;
    this.land();
    const origin = this.stage.getBoundingClientRect();
    if (this.fingers.size === 0) this.moved = false;
    this.fingers.set(event.pointerId, { x: event.clientX - origin.left, y: event.clientY - origin.top });
    this.hold({ x: origin.left, y: origin.top });
    if (this.fingers.size > 1) this.begin();
  };

  private readonly onMove = (event: PointerEvent): void => {
    const { grip } = this;
    if (!grip || !this.fingers.has(event.pointerId)) return;
    if (event.pointerType === 'mouse' && event.buttons === 0) { this.lift(event.pointerId); return; }
    const at = { x: event.clientX - grip.origin.x, y: event.clientY - grip.origin.y };
    this.fingers.set(event.pointerId, at);
    if (!this.moved) {
      if (this.fingers.size < 2 && this.of.held?.()) return;
      if (Math.hypot(at.x - grip.at.x, at.y - grip.at.y) <= LONG_PRESS_MOVE_PX) return;
      this.begin();
    }
    this.follow(grip);
  };

  private readonly onUp = (event: PointerEvent): void => {
    if (this.fingers.has(event.pointerId) && this.moved && event.type === 'pointerup') this.liftedAt = event.timeStamp;
    this.lift(event.pointerId);
  };

  /** The plan had it, and it was taken away. What the finger came down on loses it when the plan takes it: that is nothing. */
  private readonly onLost = (event: PointerEvent): void => { if (event.target === this.stage) this.lift(event.pointerId); };

  private readonly onTouchMove = (event: Event): void => {
    if (event.cancelable && (this.fingers.size > 1 || (this.fingers.size === 1 && this.moved && this.now.zoom > 1))) event.preventDefault();
  };

  private readonly onClick = (event: Event): void => {
    const age = event.timeStamp - this.liftedAt;
    if (age < 0 || age >= SWALLOW_MS) return;
    this.liftedAt = Number.NEGATIVE_INFINITY;
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  private readonly onMenu = (event: Event): void => {
    if (!this.moved || this.fingers.size === 0) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  private hold(origin: Spot2): void {
    const [one, other] = this.fingers.values();
    if (one) this.grip = { sight: this.now, at: other ? middleOf(one, other) : one, apart: other ? Math.hypot(one.x - other.x, one.y - other.y) : 0, origin };
  }

  /** Every finger that came down has to know, so with a second one it is told again. */
  private begin(): void {
    this.moved = true;
    this.of.slid();
    // a finger on a plan that fits can still be for the page
    if (this.fingers.size < 2 && this.now.zoom <= 1) return;
    for (const id of this.fingers.keys()) {
      try {
        this.stage?.setPointerCapture?.(id);
      } catch {
        // the finger was lifted just now; its pointerup ends it
      }
    }
  }

  private follow({ sight, at, apart }: NonNullable<PlanZoom['grip']>): void {
    const fit = this.of.fit();
    const [one, other] = this.fingers.values();
    if (!fit || !one || (!other && sight.zoom <= 1)) return;
    const middle = other ? middleOf(one, other) : one;
    const zoomed = other && apart > 0 ? zoomTo(sight, sight.zoom * (Math.hypot(one.x - other.x, one.y - other.y) / apart), at, fit) : sight;
    this.show(slideBy(zoomed, middle.x - at.x, middle.y - at.y, fit));
  }

  private lift(id: number): void {
    if (!this.fingers.delete(id) || !this.grip) return;
    if (this.fingers.size > 0) this.hold(this.grip.origin);
    else this.letGo();
  }

  /** The last finger is gone, whatever happened to it. */
  private readonly letGo = (): void => {
    if (!this.grip) return;
    this.letFall();
    if (!same(this.now, this.rest)) this.settle();
    else if (this.moving) {
      this.moving = false;
      this.lay();
    }
  };

  /** Something else decides where the plan is from now on. */
  private letFall(): void {
    this.fingers.clear();
    this.grip = null;
  }

  private listen(stage: HTMLElement): void {
    stage.addEventListener('pointerdown', this.onDown);
    stage.addEventListener('lostpointercapture', this.onLost);
    stage.addEventListener('touchmove', this.onTouchMove, { passive: false });
    stage.addEventListener('click', this.onClick, true);
    stage.addEventListener('contextmenu', this.onMenu, true);
    // on the window: what a finger came down on can be gone, or something else can have taken it
    window.addEventListener('pointermove', this.onMove, true);
    window.addEventListener('pointerup', this.onUp, true);
    window.addEventListener('pointercancel', this.onUp, true);
    window.addEventListener('blur', this.letGo);
    document.addEventListener('visibilitychange', this.letGo);
    this.stop = () => {
      stage.removeEventListener('pointerdown', this.onDown);
      stage.removeEventListener('lostpointercapture', this.onLost);
      stage.removeEventListener('touchmove', this.onTouchMove);
      stage.removeEventListener('click', this.onClick, true);
      stage.removeEventListener('contextmenu', this.onMenu, true);
      window.removeEventListener('pointermove', this.onMove, true);
      window.removeEventListener('pointerup', this.onUp, true);
      window.removeEventListener('pointercancel', this.onUp, true);
      window.removeEventListener('blur', this.letGo);
      document.removeEventListener('visibilitychange', this.letGo);
    };
  }

  /** Stops listening, and stays where it was going. */
  private release(): void {
    this.stop?.();
    this.stop = null;
    this.halt();
    this.rest = this.now;
  }
}

export const zoomStyles = css`
  .zooms { display: flex; gap: var(--space-8); }
  .zooms button {
    all: unset; box-sizing: border-box; cursor: pointer; display: grid; place-items: center; width: var(--target-min); height: var(--target-min);
    border-radius: var(--shape-full); background: var(--c-surface-container-highest); color: var(--c-on-surface); --icon-size: var(--icon-m);
  }
  .zooms button:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); box-shadow: 0 0 0 var(--focus-offset) var(--photo-ring-bg); }
  .zooms button:hover { background: color-mix(in srgb, currentColor var(--state-hover), var(--c-surface-container-highest)); }
  .zooms button[aria-disabled="true"] { cursor: default; background: var(--c-surface-container-highest); }
  .zooms button[aria-disabled="true"] mh-icon { opacity: var(--state-disabled-content); }
`;

/** Out, in, and the whole plan. One that can go no further is still there for the keyboard, which would lose its place otherwise. */
export function zoomButtons(zoom: PlanZoom, t: Translate): TemplateResult {
  const button = (icon: 'zoom_out' | 'zoom_in' | 'fit_screen', label: string, able: boolean, press: () => void): TemplateResult =>
    html`<button aria-label=${label} aria-disabled=${able ? nothing : 'true'} @click=${() => { if (able) press(); }}><mh-icon name=${icon}></mh-icon></button>`;
  return html`<div class="zooms">
    ${button('zoom_out', t('plan.zoomOut'), zoom.can(-1), () => zoom.zoomBy(-1))}
    ${button('zoom_in', t('plan.zoomIn'), zoom.can(1), () => zoom.zoomBy(1))}
    ${button('fit_screen', t('plan.fit'), zoom.can(-1), () => zoom.fit())}
  </div>`;
}
