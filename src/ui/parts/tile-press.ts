import type { ReactiveController, ReactiveControllerHost } from 'lit';
import type { DeviceTileSpec, FlowTileSpec } from '../../dashboard/types';
import { isButton } from '../../homey/buttons';
import type { Device } from '../../homey/types';
import { carriedOut, gestureHelp, gestureMenu, gesturesOf, holdMs, type Gesture, type Gestures, type How } from '../../smart/gestures';
import type { Places, TapDecision } from '../../smart/tap';
import type { UiContext } from '../app/context';
import type { TileView } from '../model/tile-view';
import { createDoubleTap, DOUBLE_TAP_MS, type DoubleTap } from './double-tap';
import { HELD_BUZZ_MS } from './hold-dim';
import { LONG_PRESS_MS, observeLongPress, swallowKeyMenu } from './long-press';
import type { MenuItem } from './menu';

/** A gesture that starts a flow of its own: the app starts it, or first asks when the tile is of a guarded device and it was not held. */
export interface FlowTapDetail { flowId: string; flowKind: 'flow' | 'advanced'; name: string; guardedBy: string | null; held: boolean; by: Gesture }

/**
 * The menu of a tile with a gesture of its own is asked for: the app opens it at `anchor` and gives back what was chosen.
 * While arranging the same event asks for the menu of the tile that is arranged, and says only which tile that is.
 */
export interface TileMenuDetail { anchor: HTMLElement; label: string; items: MenuItem[]; choose(id: string): void }

/** What the press is of, asked for at every gesture. */
export interface PressOf { ctx: UiContext; spec: DeviceTileSpec; device: Device | undefined; view: TileView; editing: boolean }

/** What a host does in a way of its own: open the window, give the menu while arranging, and watch for holding. */
export interface PressOwn { openDevice?(): void; openMenu?(): void; watchHold?(box: HTMLElement): () => void }

type Host = ReactiveControllerHost & HTMLElement;

/** For a tile without a gesture of its own it does not matter what there is to lead to. */
const NOWHERE: Places = { boards: [], flows: [], zones: {} };

/** What is used by itself on a tile, if an event came from that. A button with the class `touch` is the tile itself, where something else stands for it. */
function controlAt(event: Event, tile: HTMLElement): Element | null {
  const path = event.composedPath();
  return path.slice(0, path.indexOf(tile)).find((on): on is Element => on instanceof Element && on.matches('button:not(.touch), mh-slider, mh-dial, mh-switch, mh-choice-group, mh-hold-button, mh-stepper')) ?? null;
}

/** A finger that slid or pinched: what still comes of it, its click and its menu, is nothing, until the next finger or a key. */
class Slid {
  on = false;

  watch(box: HTMLElement, signal: AbortSignal): void {
    const watched = { capture: true, signal };
    const toNothing = (event: Event): void => {
      if (!this.on) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    // the second finger of a pinch is no next one
    box.addEventListener('pointerdown', (event) => { if (event.isPrimary) this.on = false; }, watched);
    box.addEventListener('keydown', () => { this.on = false; }, watched);
    // of a screen reader: no finger slid there
    box.addEventListener('click', (event) => { if (event.detail > 0) toNothing(event); }, watched);
    box.addEventListener('contextmenu', toNothing, watched);
  }
}

/** While arranging a tap asks for the menu of the tile. */
const askArranging = (host: Host, tileId: string): void => { host.dispatchEvent(new CustomEvent('tile-menu', { detail: { tileId }, bubbles: true, composed: true })); };

/** The dashboards, flows, rooms and pop-ups there are now. */
function placesOf(ctx: UiContext): Places {
  const snapshot = ctx.store.getSnapshot();
  return {
    boards: ctx.widgets?.boards() ?? [], flows: snapshot?.flows ?? [],
    zones: Object.fromEntries(Object.values(snapshot?.zones ?? {}).map((zone) => [zone.id, zone.name])),
    popup: (target) => ctx.popups?.name(target) ?? null,
  };
}

/**
 * What a press on a tile does: a tap, a double tap, holding, a right click and the keys. For the tile itself and for whatever
 * else stands for it, so both do the same, also where something is guarded. The host gives its clicks to `tapped`,
 * its keys to `onKey` and the button beside it to `more`, and says after a drawing which box is held.
 */
export class TilePress implements ReactiveController {
  private readonly host: Host;
  private readonly of: () => PressOf;
  private readonly own: PressOwn;
  /** What a tap, holding and a double tap do: checked against what there was at the last drawing. */
  gestures!: Gestures;
  /** Whether that is for the drawing that is being prepared. */
  private known = false;
  /** A tap was felt, and waits whether another one comes. */
  waits = false;
  /** Tells two taps from one; only there while two of them do something. */
  private doubleTap: DoubleTap | null = null;
  private readonly slide = new Slid();
  private box: HTMLElement | null = null;
  private stop: (() => void) | null = null;

  constructor(host: Host, of: () => PressOf, own: PressOwn = {}) {
    this.host = host;
    this.of = of;
    this.own = own;
    host.addController(this);
  }

  /** What a tap does now; worked out once per drawing. */
  get tap(): TapDecision { return this.gestures.tap; }

  /** What holding and a double tap do, in words. */
  get help(): string { return gestureHelp(this.gestures, this.of().ctx.t); }

  // ----- the page it is on -----

  hostUpdate(): void {
    if (!this.known) this.read();
    this.known = false;
  }

  /**
   * What the gestures do now, and whether a tap has to wait for a second one. While arranging none does anything. It happens
   * by itself at every drawing; a host that asks for them while it still prepares one says itself when.
   */
  read(): void {
    this.known = true;
    const { ctx, spec, device, view, editing } = this.of();
    this.gestures = gesturesOf(spec, view, device, spec.tap || spec.hold || spec.double ? placesOf(ctx) : NOWHERE);
    const own = this.gestures.own && !editing;
    const twice = own && this.gestures.double.do !== 'nothing';
    if (own) this.host.setAttribute('gestures', twice ? 'double' : '');
    else this.host.removeAttribute('gestures');
    if (!twice) this.forgetTap();
    this.doubleTap = twice ? this.doubleTap ?? createDoubleTap({
      single: () => this.activate(), double: () => this.carryOut('double', 'press'), waiting: (on) => { this.waits = on; this.host.requestUpdate(); },
    }) : null;
  }

  hostConnected(): void {
    if (this.box && !this.stop) this.listen(this.box);
  }

  hostDisconnected(): void {
    this.release();
    this.slide.on = false;
    this.forgetTap();
  }

  // ----- what is held -----

  /** Watches this box, with the button for more in it, for holding and a right click; another box, or null, ends the one before. */
  hold(box: HTMLElement | null): void {
    if (box === this.box) return;
    this.release();
    this.box = box;
    if (box && this.host.isConnected) this.listen(box);
  }

  /** What was begun comes to nothing: a press that is down, and a tap that waits. */
  letGo(): void {
    this.forgetTap();
    if (!this.box || !this.stop) return;
    this.release();
    this.listen(this.box);
  }

  /** The finger slid or pinched: what ends now is no tap and no press, until the next finger. */
  slid(): void {
    this.slide.on = true;
    this.letGo();
  }

  private listen(box: HTMLElement): void {
    const over = new AbortController();
    const watched = { capture: true, signal: over.signal };
    this.slide.watch(box, over.signal);
    const stop = this.own.watchHold?.(box) ?? this.watchHold(box);
    box.addEventListener('pointerdown', (event) => {
      // what is used on the tile itself is no second tap on the tile
      if (controlAt(event, box)) this.forgetTap();
      else this.doubleTap?.press(holdMs(this.gestures) + DOUBLE_TAP_MS);
    }, watched);
    // the page scrolls
    box.addEventListener('pointercancel', () => this.forgetTap(), watched);
    // the button with the menu gives it for a right click too
    box.addEventListener('contextmenu', (event) => {
      if (!this.gestures.own || !controlAt(event, box)?.matches('.more')) return;
      event.preventDefault();
      event.stopPropagation();
      this.askMenu();
    }, watched);
    this.stop = () => { stop(); over.abort(); };
  }

  private release(): void {
    this.stop?.();
    this.stop = null;
  }

  /**
   * Holding the tile does what was chosen for it, and else opens the window of its device; on a guarded device with a flow
   * under its tap it then starts that at once, as holding does what the device does. A flow on such a device takes as long as
   * its own button is held, and never starts by a right click, which opens the window. Returns how to stop. For a host that
   * watches in a way of its own, but not always.
   */
  watchHold(box: HTMLElement): () => void {
    const own = (): boolean => this.gestures.hold.do !== 'default';
    const long = (): boolean => holdMs(this.gestures) > LONG_PRESS_MS;
    return observeLongPress(box, (how) => {
      this.forgetTap();
      this.carryOut('hold', how);
    }, () => !this.of().editing && !this.slide.on, {
      ms: () => holdMs(this.gestures), pressOverMenu: (mouse) => (own() ? !mouse : long()), tooShortIsNothing: () => own() && long(),
      // a right click on something on the tile itself is not meant for holding the tile: it opens the window
      answersMenu: (menu) => {
        const elsewhere = own() && controlAt(menu, box) !== null;
        if (elsewhere) this.openDevice();
        return elsewhere;
      },
    });
  }

  // ----- what comes of it -----

  /** What a tap, Enter or space does. */
  activate(): void {
    const { editing, spec } = this.of();
    if (!editing) this.carryOut('tap', 'press');
    else if (this.own.openMenu) this.own.openMenu();
    else askArranging(this.host, spec.id);
  }

  /** A click: of a finger or a mouse, which can be the first of two; or without either, as a screen reader gives it. */
  tapped(event: MouseEvent): void {
    if (this.doubleTap) this.doubleTap.tap(event.detail === 0 ? null : { x: event.clientX, y: event.clientY });
    else this.activate();
  }

  onKey(event: KeyboardEvent): void {
    if (this.gestures.own && !this.of().editing && (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey))) {
      event.preventDefault();
      swallowKeyMenu();
      this.forgetTap();
      this.askMenu();
      return;
    }
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    // a key never waits for a second one
    if (this.doubleTap) this.doubleTap.tap(null);
    else this.activate();
  }

  /** The button for more: it opens the window, or on a tile with a gesture of its own the menu with all of them. */
  more(): void {
    if (this.gestures.own) this.askMenu();
    else this.openDevice();
  }

  openDevice(): void {
    if (this.own.openDevice) { this.own.openDevice(); return; }
    const { ctx, spec } = this.of();
    // of a camera the window has what is set on its tile
    if (spec.kind === 'camera') ctx.actions.openDevice(spec.deviceId, spec.id);
    else ctx.actions.openDevice(spec.deviceId);
  }

  /** A tap that still waits comes to nothing. */
  forgetTap(): void {
    this.doubleTap?.drop();
  }

  /** Does what a gesture leads to: at once, after a question of the app, or by opening the window instead. */
  private carryOut(gesture: Gesture, how: How): void {
    const { ctx } = this.of();
    const done = carriedOut(gesture, how, this.gestures);
    if (done.do === 'none') return;
    const held = gesture === 'hold' && how === 'press';
    if (held && this.gestures.hold.do !== 'default') navigator.vibrate?.(HELD_BUZZ_MS);
    if (done.do === 'window') { this.openDevice(); return; }
    const { what } = done;
    if (what.do === 'flow') this.startOwnFlow(what, gesture, held && done.do === 'go');
    else if (what.do === 'board') ctx.widgets?.openBoard(what.boardId);
    // one that is gone is asked for too, so it is said; a tile that opens a pop-up never switches, also where nothing opens
    else if (what.do === 'popup' || what.do === 'popup-gone') ctx.popups?.open(what.target);
    else if (what.do === 'default' || what.do === 'self') this.doItself();
  }

  /** What the tile does of itself. */
  private doItself(): void {
    const { spec, ctx, view } = this.of();
    if (view.tap === 'toggle' && (spec.kind === 'light' || spec.kind === 'switch')) ctx.actions.toggle(spec);
    else if (view.tap === 'press' && spec.kind === 'button') ctx.actions.press(spec.deviceId, spec.capabilityId);
    else this.openDevice();
  }

  /** Asks the app to start a flow of the tile's own; it asks first on a guarded device unless it was held. */
  private startOwnFlow(flow: Extract<TapDecision, { do: 'flow' }>, by: Gesture, held: boolean): void {
    const detail: FlowTapDetail = { flowId: flow.flowId, flowKind: flow.flowKind, name: flow.name, guardedBy: flow.guarded ? this.of().view.name : null, held, by };
    this.host.dispatchEvent(new CustomEvent<FlowTapDetail>('tile-flow', { detail, bubbles: true, composed: true }));
  }

  /** Asks the app for the menu with all that this tile does. What is chosen is looked at anew: it is what it does by then. */
  private askMenu(): void {
    const anchor = this.host.shadowRoot?.querySelector<HTMLElement>('.more');
    if (!anchor) return;
    const { ctx: { t }, view } = this.of();
    const choose = (id: string): void => {
      if (this.of().editing) return;
      if (id === 'window') this.openDevice();
      else if (id === 'hold' || id === 'double') this.carryOut(id, 'choice');
    };
    const detail: TileMenuDetail = { anchor, label: t('gesture.menu', { name: view.name }), items: gestureMenu(this.gestures, t), choose };
    this.host.dispatchEvent(new CustomEvent<TileMenuDetail>('tile-menu', { detail, bubbles: true, composed: true }));
  }
}

/** How long the tick or the error mark stays on a flow button. */
export const FLOW_FEEDBACK_MS = 1400;

/** What the press on a flow is of, asked for at every gesture. */
export interface FlowPressOf { ctx: UiContext; spec: FlowTileSpec; editing: boolean }

/**
 * Of a flow tile: a tap starts it, as it does on its tile. It has no window and holding it is nothing else. Without the right
 * to start flows nothing starts; a button of the app on the hub needs no right, and does nothing when its flows are off.
 */
export class FlowPress implements ReactiveController {
  private readonly host: Host;
  private readonly of: () => FlowPressOf;
  private readonly own: Pick<PressOwn, 'openMenu'>;
  /** What came of the last start, for as long as that is shown. */
  feedback: 'idle' | 'done' | 'failed' = 'idle';
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** True while a start is on its way: a second tap meanwhile does nothing. */
  private starting = false;
  private readonly slide = new Slid();
  private box: HTMLElement | null = null;
  private over: AbortController | null = null;

  constructor(host: Host, of: () => FlowPressOf, own: Pick<PressOwn, 'openMenu'> = {}) {
    this.host = host;
    this.of = of;
    this.own = own;
    host.addController(this);
  }

  /** What there is now counts, also while a drawing is still prepared. */
  get canStart(): boolean {
    const { ctx, spec } = this.of();
    if (!isButton(spec.flowId)) return ctx.status().canStartFlows;
    // the flows of a button can all be off
    return ctx.store.getSnapshot()?.flows.find((flow) => flow.id === spec.flowId)?.startable !== false;
  }

  hostConnected(): void {
    if (this.box) this.listen(this.box);
  }

  hostDisconnected(): void {
    this.over?.abort();
    this.slide.on = false;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.show('idle');
  }

  /** Watches this box for a finger that slid; another box, or null, ends the one before. Holding it is nothing. */
  hold(box: HTMLElement | null): void {
    if (box === this.box) return;
    this.over?.abort();
    this.box = box;
    if (box && this.host.isConnected) this.listen(box);
  }

  /** The finger slid or pinched: what ends now is no tap, until the next finger. */
  slid(): void { this.slide.on = true; }

  private listen(box: HTMLElement): void {
    this.over = new AbortController();
    this.slide.watch(box, this.over.signal);
  }

  /** What a tap, Enter or space does. */
  activate(): void {
    const { editing, spec } = this.of();
    if (!editing) void this.start();
    else if (this.own.openMenu) this.own.openMenu();
    else askArranging(this.host, spec.id);
  }

  tapped(_event: MouseEvent): void {
    this.activate();
  }

  onKey(event: KeyboardEvent): void {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    this.activate();
  }

  private async start(): Promise<void> {
    if (!this.canStart || this.starting) return;
    const { ctx, spec } = this.of();
    this.starting = true;
    let ok: boolean;
    try {
      ok = await ctx.actions.startFlow(spec.flowId, spec.flowKind);
    } finally {
      this.starting = false;
    }
    if (this.timer !== null) clearTimeout(this.timer);
    this.show(ok ? 'done' : 'failed');
    this.timer = setTimeout(() => {
      this.timer = null;
      this.show('idle');
    }, FLOW_FEEDBACK_MS);
  }

  private show(feedback: FlowPress['feedback']): void {
    if (feedback === this.feedback) return;
    this.feedback = feedback;
    this.host.requestUpdate();
  }
}
