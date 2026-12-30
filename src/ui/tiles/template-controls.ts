import { html, nothing, type ReactiveController, type ReactiveControllerHost, type TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import { repeat } from 'lit/directives/repeat.js';
import { guardOf } from '../../controls/guard';
import type { DeviceTileSpec } from '../../dashboard/types';
import type { Capability, CapabilityValue } from '../../homey/types';
import type { DrawnBlock, DrawnControl, DrawnFace } from '../../templates/draw';
import type { BlockRole } from '../../templates/types';
import { isPress } from '../../templates/values';
import type { UiContext } from '../app/context';
import { carLock, guardCommands, type GuardCommand } from '../model/guard-view';
import { checkControls, type Box, type InsideFound } from '../model/inside-check';
import { goesAlong, stepOf, valueAt } from '../model/slider-math';
import type { TileView } from '../model/tile-view';
import { askDanger } from '../parts/ask-danger';
import type { DialRoom } from '../parts/dial';
import { placesIn } from '../parts/inside-measure';
import type { MenuItem } from '../parts/menu';
import { pixels } from '../pixels';
import { themePixels } from '../theme-pixels';
import { keepsLetters } from './held';
import '../parts/choice-group';
import '../parts/dial';
import '../parts/hold-button';
import '../parts/icon';
import '../parts/slider';
import '../parts/switch';

/** Why a control is not there: too small for a finger, not all of it on the tile, or under or over what has to stay free. */
export type ControlFault = Exclude<InsideFound, 'ok' | 'low' | 'unreadable'> | 'corner';

/** A control that was left out, by the key of its block. */
export interface FellControl { key: string; why: ControlFault }

/** What there is to set on a tile now. `parts`: the names a slider hands up for own CSS of the page. */
export interface ControlFacts { ctx: UiContext; spec: DeviceTileSpec; view: TileView; drawn: DrawnFace | null; editing: boolean; parts?: string | typeof nothing }

/** So many choices at most stand beside each other; more are one button with a menu. */
const BESIDE = 3;
const NONE: readonly FellControl[] = [];

/**
 * Which controls cannot be where the template has them, and why. The corner at the top right is that of the button of the
 * tile, `strip` is what the dashboard says itself. Of two that lie over each other the first one stays.
 */
export function judge(box: Box, places: ReadonlyMap<string, Box>, strip: Box | null, min: number): Map<string, ControlFault> {
  const corner = { left: box.left + box.width - min, top: box.top, width: min, height: min };
  const kept: Box[] = [];
  const faults = new Map<string, ControlFault>();
  for (const [key, own] of places) {
    const alone = checkControls(box, [own], corner, min) as ControlFault | 'ok';
    // what is kept is fine by itself, so whatever is found among those is of this one
    const why = alone === 'over-state' ? 'corner' : alone !== 'ok' ? alone : checkControls(box, [own, ...kept], strip, min) as ControlFault | 'ok';
    if (why === 'ok') kept.push(own);
    else faults.set(key, why);
  }
  return faults;
}

// ----- blocks that own CSS moves -----

/** Where a motion ends, however it does. */
const ENDS = ['animationend', 'animationcancel', 'transitionend', 'transitioncancel'] as const;
/** A motion that is over within so many milliseconds is waited for; what goes on for longer is taken as it is found. */
const SOON = 3000;
/** What a motion can change without anything getting another place or size, and what else its steps say. */
const LOOKS = /^(offset|computedOffset|easing|composite|zIndex)$|color|opacity|visibility|background|shadow|filter|radius|outline|clip|mask/i;

/** Whether a block is still on its way to where it stays, by itself or with what it is in. */
function onItsWay(place: Element): boolean {
  for (let own: Element | null = place; own; own = own.parentElement) {
    const moves = typeof own.getAnimations === 'function' && own.getAnimations().some(({ playState, currentTime, effect }) => (
      playState === 'running' && Number(effect?.getComputedTiming().endTime ?? 0) - Number(currentTime ?? 0) <= SOON
      && (effect as KeyframeEffect).getKeyframes().some((step) => Object.keys(step).some((name) => !LOOKS.test(name)))));
    if (moves) return true;
  }
  return false;
}

// ----- all that wait for the next picture -----

const waiting = new Set<TemplateControls>();
let frame = 0;

/** First each looks, and only then anything is moved: so the page is laid out once, however many tiles there are. */
function lookEach(all: readonly TemplateControls[]): void {
  for (const lay of all.map((one) => one.look())) lay();
}

function lookAll(): void {
  frame = 0;
  const all = [...waiting];
  waiting.clear();
  lookEach(all);
}

function askFor(one: TemplateControls): void {
  waiting.add(one);
  frame ||= requestAnimationFrame(lookAll);
}

function forget(one: TemplateControls): void {
  waiting.delete(one);
  if (waiting.size > 0 || !frame) return;
  cancelAnimationFrame(frame);
  frame = 0;
}

/** Whose each element is whose size is watched. One observer for all of them: it tells at once of everything that got another size. */
const owners = new Map<Element, TemplateControls>();
let sizes: ResizeObserver | null = null;

function watchSize(element: Element, one: TemplateControls): void {
  sizes ??= new ResizeObserver((entries) => {
    lookEach([...new Set(entries.flatMap(({ target }) => owners.get(target) ?? []))]);
  });
  owners.set(element, one);
  sizes.observe(element);
}

function unwatchSize(element: Element): void {
  owners.delete(element);
  sizes?.unobserve(element);
  if (owners.size > 0) return;
  sizes?.disconnect();
  sizes = null;
}

const setTo = ({ style }: HTMLElement, name: string, value: string): void => { if (style.getPropertyValue(name) !== value) style.setProperty(name, value); };
const rolesOf = (blocks: readonly DrawnBlock[]): [string, BlockRole][] => blocks.flatMap(({ key, role, control, children }) => [...(control ? [[key, role] as [string, BlockRole]] : []), ...rolesOf(children)]);

/**
 * What can be set on a tile with a template: a control of the dashboard over every place its face keeps free for one, never
 * within what is touched of the tile itself, and of what is done on it nothing reaches the tile. It is measured after a drawing,
 * when something gets another size and where own CSS has moved it to; what nobody could touch there is left out with its block, and told in `fell`.
 * Everything goes to the device by the actions of the app, and what is guarded only when it is held or after a question.
 */
export class TemplateControls implements ReactiveController {
  /** What was left out of the last drawing; the tile is drawn again when that becomes something else. */
  fell: readonly FellControl[] = NONE;

  private facts: ControlFacts | null = null;
  /** The choices that have no room beside each other, by their key: not each as wide as a finger, or not with every word whole. */
  private narrow: ReadonlySet<string> = new Set();
  private sized: ReadonlySet<Element> = new Set();
  private hidden: readonly HTMLElement[] = [];
  /** The face in which it hears that something moved. */
  private heard: ShadowRoot | null = null;

  /** `strip`: what the dashboard says itself over the face, where that is. */
  constructor(private readonly host: ReactiveControllerHost & HTMLElement, private readonly strip: () => Element | null = () => null) {
    host.addController(this);
  }

  // ----- where they lie -----

  private get layer(): HTMLElement | null {
    return this.host.shadowRoot?.querySelector<HTMLElement>('.laid') ?? null;
  }

  hostConnected(): void {
    if (this.layer) askFor(this);
  }

  hostUpdated(): void {
    if (this.layer) { askFor(this); return; }
    // the tile is drawn without them
    this.stop();
    this.show();
    this.facts = null;
    if (this.fell.length > 0) this.tell(NONE);
  }

  /** Whoever shows this one tile to somebody who writes its template hears it as well. */
  private tell(fell: readonly FellControl[]): void {
    this.fell = fell;
    this.host.dispatchEvent(new CustomEvent('template-fell', { detail: { fell } }));
  }

  hostDisconnected(): void {
    this.stop();
  }

  private stop(): void {
    forget(this);
    for (const own of this.sized) unwatchSize(own);
    this.sized = new Set();
    this.hear(null);
  }

  /** A block that own CSS moved is somewhere else after that, and nothing got another size. */
  private hear(face: ShadowRoot | null): void {
    if (face === this.heard) return;
    for (const type of ENDS) {
      this.heard?.removeEventListener(type, this.moved);
      face?.addEventListener(type, this.moved);
    }
    this.heard = face;
  }

  private readonly moved = (event: Event): void => { if ((event.target as Element).matches('.tpl, .block')) askFor(this); };

  /** Whatever can push a place aside when it grows is watched, not only the places. */
  private watch(elements: ReadonlySet<Element>): void {
    if (typeof ResizeObserver === 'undefined') return;
    for (const added of elements) if (!this.sized.has(added)) watchSize(added, this);
    for (const gone of this.sized) if (!elements.has(gone)) unwatchSize(gone);
    this.sized = elements;
  }

  /** Looks where everything is; what it gives lays the controls there. */
  look(): () => void {
    const { host, layer } = this;
    const face = host.shadowRoot?.querySelector('mh-template-face')?.shadowRoot;
    if (!host.isConnected || !layer || !face || !this.facts?.drawn) return () => {};
    const strip = this.strip();
    const places = [...face.querySelectorAll<HTMLElement>('[data-control]')];
    const choices = [...layer.querySelectorAll<HTMLElement>('.words')];
    this.hear(face);
    this.watch(new Set([layer, ...(strip ? [strip] : []), ...choices, ...face.querySelectorAll('.block')]));
    // nothing moves away under a finger; it is looked at again when that is lifted
    if (layer.querySelector('[dragging], [holding]')) return () => {};
    const [box, said, ...boxes] = placesIn(layer, [layer, strip ?? layer, ...places]) as [Box, Box, ...Box[]];
    // without a size: it says so itself when it gets one
    if (box.width <= 0 || box.height <= 0) return () => {};
    // what is on its way says nothing yet: all of it stays as it was, and it is looked at again where that ends
    const found = new Map(places.map((place, at) => [place.dataset['control']!, boxes[at]!] as const).filter((_, at) => !onItsWay(places[at]!)));
    const now = judge(box, found, strip ? said : null, themePixels('target-min'));
    const faults = new Map(places.map((place) => place.dataset['control']!).flatMap((key) => {
      const why = found.has(key) ? now.get(key) : this.fell.find((one) => one.key === key)?.why;
      return why ? [[key, why] as const] : [];
    }));
    const narrow = choices.map((words) => ({ key: words.parentElement!.dataset['for']!, needs: words.childElementCount * words.offsetWidth }))
      .filter(({ key, needs }) => (found.has(key) ? found.get(key)!.width < needs : this.narrow.has(key))).map(({ key }) => key);
    return () => this.lay(layer, places, found, faults, narrow);
  }

  private lay(layer: HTMLElement, places: readonly HTMLElement[], found: ReadonlyMap<string, Box>, faults: ReadonlyMap<string, ControlFault>, narrow: readonly string[]): void {
    const all = [...layer.children as HTMLCollectionOf<HTMLElement>].map((own) => [own.dataset['for']!, own] as const);
    for (const [key, own] of all) {
      const place = found.get(key);
      if (!place) continue;
      // through the CSSOM: the content security policy allows no style attribute
      setTo(own, 'visibility', faults.has(key) ? 'hidden' : 'inherit');
      const { left, top, width, height } = areaOf(own, place);
      setTo(own, 'transform', `translate(${pixels(left)}, ${pixels(top)})`);
      setTo(own, 'width', pixels(width));
      setTo(own, 'height', pixels(height));
    }
    // what is touched of a dial reaches outside its square: what is touched of another one there goes before that
    const areas = new Map([...all].filter(([key]) => found.has(key) && !faults.has(key)).map(([key, own]) => [key, areaOf(own, found.get(key)!)]));
    for (const [key, own] of all) {
      const dial = found.has(key) ? own.querySelector('mh-dial') : null;
      if (dial) dial.room = roomAt(areas.get(key), [...areas].filter(([other]) => other !== key).map(([, area]) => area));
    }
    // its block keeps its room, so nothing else moves, and it is back as soon as it fits
    const hidden = places.filter((place) => faults.has(place.dataset['control']!));
    this.show(hidden);
    // own CSS names blocks from outside the face, and that weighs more than what is set here, but for this
    for (const { style } of hidden) style.setProperty('visibility', 'hidden', 'important');
    const fell = [...faults].map(([key, why]) => ({ key, why }));
    const [other, wider] = [JSON.stringify(fell) !== JSON.stringify(this.fell), narrow.join() !== [...this.narrow].join()];
    if (other) this.tell(fell);
    if (wider) this.narrow = new Set(narrow);
    if (other || wider) this.host.requestUpdate();
  }

  /** The blocks that were left out are there again, but for these. */
  private show(hidden: readonly HTMLElement[] = []): void {
    for (const own of this.hidden) if (!hidden.includes(own)) own.style.removeProperty('visibility');
    this.hidden = hidden;
  }

  // ----- what they do -----

  private capOf({ deviceId, capabilityId }: DrawnControl): Capability | undefined {
    return this.facts?.ctx.store.getDevice(deviceId)?.capabilities[capabilityId];
  }

  private slide(control: DrawnControl, event: CustomEvent<{ fraction: number }>, final: boolean): void {
    event.stopPropagation();
    const { deviceId, capabilityId, range, turned } = control;
    const { fraction } = event.detail;
    if (!control.disabled && range && (final || goesAlong(this.capOf(control)?.baseId ?? ''))) {
      this.facts?.ctx.actions.slide(deviceId, capabilityId, valueAt(turned ? 1 - fraction : fraction, range), final);
    }
    // drawn again after a release: when nothing came of it, that puts it back
    if (final) this.host.requestUpdate();
  }

  private flick(control: DrawnControl, event: CustomEvent<{ checked: boolean }>): void {
    event.stopPropagation();
    this.host.requestUpdate();
    if (control.disabled || !this.facts) return;
    const { ctx: { actions }, spec } = this.facts;
    const { deviceId, capabilityId, sends } = control;
    const { checked } = event.detail;
    if (sends) actions.setCapability(deviceId, capabilityId, checked ? sends.on : sends.off);
    else if ((spec.kind === 'light' || spec.kind === 'switch') && spec.onoffCapabilityId === capabilityId) actions.toggle(spec);
    else actions.setCapability(deviceId, capabilityId, checked);
  }

  /** One of the choices, by its id. What is guarded is done only when its button was held to the end, and else asked first. */
  private choose(control: DrawnControl, id: string, held = false): void {
    const cap = this.capOf(control);
    if (control.disabled || !this.facts || !cap || id === control.chosen) return;
    const { ctx } = this.facts;
    const { deviceId, capabilityId } = control;
    const value: CapabilityValue = cap.type === 'boolean' ? id === 'true' : cap.type === 'number' ? Number(id) : id;
    if (control.guarded && held) ctx.actions.guard(deviceId, capabilityId, value);
    else if (control.guarded) askDanger(this.host, ctx, deviceId, capabilityId, value);
    else if (isPress(cap)) ctx.actions.press(deviceId, capabilityId);
    else ctx.actions.setCapability(deviceId, capabilityId, value);
    this.host.requestUpdate();
  }

  /** The app opens the menu, over everything: in the tile it would be cut off. What is chosen is looked at anew by then. */
  private openMenu(control: DrawnControl, anchor: HTMLElement): void {
    const { key, label, options = [], chosen, deviceId, capabilityId } = control;
    const items: MenuItem[] = options.map((option) => ({ id: option.id, label: option.label, checked: option.id === chosen }));
    const choose = (id: string): void => {
      const now = this.facts?.drawn?.controls.find((one) => one.key === key && one.deviceId === deviceId && one.capabilityId === capabilityId);
      if (now?.options?.some((option) => option.id === id)) this.choose(now, id);
    };
    this.host.dispatchEvent(new CustomEvent('tile-menu', { detail: { anchor, label, items, choose }, bubbles: true, composed: true }));
  }

  /** On a device that may only look: what is touched says why nothing comes of it, as it does on every tile. */
  private readonly refuse = {
    capture: true,
    handleEvent: (event: Event): void => {
      const key = (event.currentTarget as HTMLElement).dataset['for'];
      const control = this.facts?.drawn?.controls.find((one) => one.key === key);
      if (!control?.disabled) return;
      event.preventDefault();
      event.stopPropagation();
      const { ctx } = this.facts!;
      const { route, canControl } = ctx.status();
      // as with what is dangerous: where nothing can be sent this only tells why
      if (route === null || !canControl) ctx.actions.setCapability(control.deviceId, control.capabilityId, this.capOf(control)?.value ?? null);
    },
  };

  private readonly keep = (event: Event): void => event.stopPropagation();
  private readonly keepMenu = (event: Event): void => { event.preventDefault(); event.stopPropagation(); };
  private readonly lifted = (): void => askFor(this);

  // ----- how they are drawn -----

  /** The layer with the controls: beside what is touched of the tile, after it and before its own button. */
  render(facts: ControlFacts): TemplateResult | typeof nothing {
    this.facts = facts;
    const { drawn, view, editing } = facts;
    if (!drawn || drawn.controls.length === 0) return nothing;
    const roles = new Map(rolesOf(drawn.blocks));
    // while it is arranged, and of a device that does not answer, every touch is for the tile
    return html`<div class="laid" ?inert=${editing || view.state === 'unavailable'} @pointerdown=${this.keep} @click=${this.keep} @contextmenu=${this.keepMenu} @pointerup=${this.lifted} @pointercancel=${this.lifted}>
      ${repeat(drawn.controls, ({ key }) => key, (control) => html`<div class=${control.kind} data-for=${control.key} data-own-swipe @click=${this.refuse}>${this.control(control, roles.get(control.key) ?? 'auto')}</div>`)}
    </div>`;
  }

  /** Off, but not while it is arranged: then it looks as it does. */
  private isOff({ disabled }: DrawnControl): boolean {
    return disabled && !this.facts!.editing;
  }

  private control(control: DrawnControl, role: BlockRole): TemplateResult {
    const { kind, label, valueText, fraction = 0, range, on, size } = control;
    const { view, parts, ctx } = this.facts!;
    const off = this.isOff(control);
    const still = ctx.box?.calm === true;
    if (kind === 'toggle') return html`<mh-switch .label=${label} .checked=${live(on === true)} .disabled=${off} @change=${(event: CustomEvent<{ checked: boolean }>) => this.flick(control, event)}></mh-switch>`;
    if (kind === 'buttons') return this.buttons(control, off);
    // a key goes at least one step of the device
    const step = range ? Math.max(0.01, stepOf(range) / (range.max - range.min || 1)) : 0.01;
    const slide = (event: CustomEvent<{ fraction: number }>): void => this.slide(control, event, false);
    const commit = (event: CustomEvent<{ fraction: number }>): void => this.slide(control, event, true);
    return kind === 'dial'
      ? html`<mh-dial ?still=${still} .size=${size} .colour=${role} .on=${view.state === 'on'} .label=${label} .valueText=${valueText} .step=${step} .fraction=${live(fraction)} .dimmed=${on !== true} .disabled=${off}
          @slide=${slide} @commit=${commit}></mh-dial>`
      : html`<mh-slider ?still=${still} exportparts=${parts ?? nothing} .label=${label} .valueText=${valueText} .step=${step} .fraction=${live(fraction)} .dimmed=${on !== true} .disabled=${off}
          @slide=${slide} @commit=${commit}></mh-slider>`;
  }

  private buttons(control: DrawnControl, off: boolean): TemplateResult {
    const { key, label, options = [], chosen, guarded } = control;
    const cap = this.capOf(control);
    if (options.length > BESIDE) return this.pickButton(control, off);
    // how much room the choices need, also while they do not have it
    const words = options.length > 1 ? html`<span class="words" aria-hidden="true">${options.map((option) => html`<span>${option.label}</span>`)}</span>` : nothing;
    if (this.narrow.has(key)) return html`${words}${this.pickButton(control, off)}`;
    if (guarded || (cap && isPress(cap))) return html`${words}<div class="beside">${options.map((option) => this.heldButton(control, option, off))}</div>`;
    return html`${words}<mh-choice-group .label=${label} .options=${options} .value=${live(chosen ?? '')} .disabled=${off}
      @change=${(event: CustomEvent<{ value: string }>) => { event.stopPropagation(); this.choose(control, event.detail.value); }}></mh-choice-group>`;
  }

  private isBusy({ deviceId, guarded }: DrawnControl): boolean {
    return guarded && this.facts!.ctx.busy(deviceId) !== null;
  }

  /** What the tile of the dashboard has for it, when it is a lock, a door or an alarm. */
  private commandOf({ deviceId, capabilityId }: DrawnControl, id: string): GuardCommand | undefined {
    const { ctx } = this.facts!;
    const device = ctx.store.getDevice(deviceId);
    const guard = device && [guardOf(device), carLock(device)].find((one) => one?.cap.id === capabilityId);
    return guard ? guardCommands(device, ctx.t, guard).find(({ value }) => String(value) === id) : undefined;
  }

  /** A button for one choice. Of what is guarded none is done with one tap, also not what is safe on the tile of the dashboard: a template can stand on anything. */
  private heldButton(control: DrawnControl, { id, label }: { id: string; label: string }, off: boolean): TemplateResult {
    const { options = [], chosen, guarded } = control;
    const { ctx } = this.facts!;
    const command = this.commandOf(control, id);
    const [now, few] = [id === chosen, options.length < BESIDE];
    const tell = (held: boolean) => (event: Event): void => { event.stopPropagation(); this.choose(control, id, held); };
    return html`<mh-hold-button .text=${command?.text ?? label} .short=${command?.short ?? ''} .label=${command?.label ?? ctx.t('tile.join', { a: control.label, b: label })} .icon=${few ? command?.icon ?? '' : ''}
      .guarded=${guarded} .busy=${this.isBusy(control)} .disabled=${off} .main=${few && command ? !command.guarded : now} .pressed=${options.length > 1 && chosen !== undefined ? String(now) : ''} .safe=${guarded && keepsLetters(ctx)}
      @go=${tell(true)} @ask=${tell(false)}></mh-hold-button>`;
  }

  private pickButton(control: DrawnControl, off: boolean): TemplateResult {
    const { ctx } = this.facts!;
    const { label, valueText } = control;
    const busy = this.isBusy(control);
    return html`<button type="button" class=${control.guarded && keepsLetters(ctx) ? 'pick hit safe' : 'pick hit'} aria-haspopup="menu" aria-label=${ctx.t('tile.join', { a: label, b: valueText })}
      aria-disabled=${off || busy ? 'true' : nothing} aria-busy=${busy ? 'true' : nothing}
      @click=${(event: Event) => { if (!control.disabled && !busy) this.openMenu(control, event.currentTarget as HTMLElement); }}><span>${valueText}</span><mh-icon name="keyboard_arrow_down"></mh-icon></button>`;
  }
}

/** What of a place a control is touched on: of what is round the largest square in its middle. */
const areaOf = (own: HTMLElement, place: Box): Box => (own.classList.contains('dial') ? squareIn(place) : place);

/** What is touched so near the square of a dial that its knob can be over it. */
function roomAt(square: Box | undefined, others: readonly Box[]): DialRoom | null {
  if (!square) return null;
  const [near, { left, top, width: side }] = [themePixels('target-min'), square];
  const taken = others.map((own) => ({ left: own.left - left, top: own.top - top, width: own.width, height: own.height }))
    .filter((own) => own.left < side + near && own.left + own.width > -near && own.top < side + near && own.top + own.height > -near);
  return taken.length > 0 ? { side, taken } : null;
}

/** The largest square in the middle of a place. */
function squareIn({ left, top, width, height }: Box): Box {
  const side = Math.min(width, height);
  return { left: left + (width - side) / 2, top: top + (height - side) / 2, width: side, height: side };
}
