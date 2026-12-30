import { LitElement, css, html, nothing, svg, type PropertyValues } from 'lit';
import type { BlockRole, BlockSize } from '../../templates/types';
import { arcPath, fractionAt, knobAt, onRing } from '../model/dial-math';
import type { Box } from '../model/inside-check';
import { SLIDER_SEND_MS, createThrottle } from '../model/slider-math';
import { themePixels } from '../theme-pixels';
import { HOLD_MOVE_PX, SWIPE_PX, scrolledJustNow, watchScroll } from './hold-dim';
import { LONG_PRESS_MS } from './long-press';
import { sharedStyles } from './shared-styles';

/** A finger that lies on the line for this long, or goes this far, does not tap it. */
export const TAP_MS = LONG_PRESS_MS;
export const TAP_MOVE_PX = HOLD_MOVE_PX;

const clean = (value: number): number => Math.round(Math.min(1, Math.max(0, value)) * 1e6) / 1e6;

interface Point { x: number; y: number }
/** What turns the dial: how far the finger is from the middle of the knob, the value it had then, and where it is by now, with all its decimals. */
interface Turn { id: number; down: Point; offX: number; offY: number; from: number; at: number; moving: boolean }
interface Tap { id: number; at: number; x: number; y: number }

/** What else is touched around a dial, each counted from the corner of its square, and how large that square is shown. */
export interface DialRoom { side: number; taken: readonly Box[] }

/** Everywhere a dial can be touched, and more. */
const EVERYWHERE: Box = { left: -1000, top: -1000, width: 3000, height: 3000 };
const short = (value: number): string => String(Math.round(value * 100) / 100);
/** Everywhere but in these, as a path that is filled where it goes round once: each corner of it is put where `put` says. */
const without = (taken: readonly Box[], put: (x: number, y: number) => Point): string => [EVERYWHERE, ...taken].map(({ left, top, width, height }) => (
  `M${[[left, top], [left + width, top], [left + width, top + height], [left, top + height]].map(([x, y]) => put(x!, y!)).map((point) => `${short(point.x)} ${short(point.y)}`).join('L')}Z`)).join('');

/**
 * A round slider, with room for something in its middle. It works in fractions from 0 to 1 and tells the same as the
 * straight one: `slide` on the way, at most every SLIDER_SEND_MS, and `commit` where it ends. Turning begins on the knob
 * alone; the line takes a tap and lets the page scroll, and the middle belongs to what lies under it.
 * As a ring it only shows a value.
 */
export class MhDial extends LitElement {
  static override properties = {
    fraction: { type: Number },
    label: { type: String },
    valueText: { type: String },
    variant: { type: String, reflect: true },
    size: { type: String, reflect: true },
    colour: { type: String, reflect: true },
    step: { type: Number },
    on: { type: Boolean, reflect: true },
    dimmed: { type: Boolean, reflect: true },
    disabled: { type: Boolean, reflect: true },
    dragging: { type: Boolean, reflect: true },
    room: { attribute: false, hasChanged: (one: unknown, other: unknown) => JSON.stringify(one) !== JSON.stringify(other) },
    held: { state: true },
  };

  declare fraction: number;
  declare label: string;
  declare valueText: string;
  declare variant: 'plain' | 'ring';
  declare size: BlockSize;
  declare colour: BlockRole;
  /** One key step, as a fraction of the range. */
  declare step: number;
  /** It stands on a tile that is on, which has colours of its own. */
  declare on: boolean;
  /** Of a lamp that is off: the knob is where it will be, and nothing is filled; turning still works. */
  declare dimmed: boolean;
  declare disabled: boolean;
  declare dragging: boolean;
  /** What is touched of it reaches outside its square, but never over anything here; null when there is nothing near. */
  declare room: DialRoom | null;
  /** The position under the finger while it is turned; a value from outside does not move the knob meanwhile. */
  declare held: number | null;

  private turn: Turn | null = null;
  private tap: Tap | null = null;
  /** Whether what is turned now has sent anything yet. */
  private sent = false;
  private stopScroll: (() => void) | null = null;
  /** Runs from a key until SLIDER_SEND_MS after the last key, when the final value is reported. */
  private keyTimer: ReturnType<typeof setTimeout> | null = null;
  /** When a key last sent a value during the current run of keys. */
  private keySentAt = Number.NEGATIVE_INFINITY;

  private throttle = createThrottle((fraction) => { this.sent = true; this.emit('slide', fraction); }, SLIDER_SEND_MS, {
    now: () => Date.now(),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  });

  constructor() {
    super();
    this.fraction = 0;
    this.label = '';
    this.valueText = '';
    this.variant = 'plain';
    this.size = 'm';
    this.colour = 'auto';
    this.step = 0.01;
    this.on = false;
    this.dimmed = false;
    this.disabled = false;
    this.dragging = false;
    this.room = null;
    this.held = null;
  }

  static override styles = [sharedStyles, css`
    /* a tap that is not for the line or the knob goes to what lies under it */
    :host {
      display: block; flex: none; width: var(--dial-size-m); max-width: 100%; aspect-ratio: 1; pointer-events: none;
      --_fill: var(--block-auto-fg); --_track: var(--dial-track-off); --_stroke: var(--dial-track);
    }
    :host([size="s"]) { width: var(--dial-size-s); }
    :host([size="l"]) { width: var(--dial-size-l); }
    :host([size="xl"]) { width: var(--dial-size-xl); }
    :host([variant="ring"]) { --_stroke: var(--ring-stroke); }
    :host([colour="primary"]) { --_fill: var(--block-primary-fg); }
    :host([colour="secondary"]) { --_fill: var(--block-secondary-fg); }
    :host([colour="tertiary"]) { --_fill: var(--block-tertiary-fg); }
    :host([colour="surface"]) { --_fill: var(--block-surface-fg); }
    :host([colour="muted"]) { --_fill: var(--block-muted-fg); }
    :host([on]) { --_fill: var(--block-on-auto-fg); --_track: var(--dial-track-on); }
    :host([on][colour="primary"]) { --_fill: var(--block-on-primary-fg); }
    :host([on][colour="secondary"]) { --_fill: var(--block-on-secondary-fg); }
    :host([on][colour="tertiary"]) { --_fill: var(--block-on-tertiary-fg); }
    :host([on][colour="surface"]) { --_fill: var(--block-on-surface-fg); }
    :host([on][colour="muted"]) { --_fill: var(--block-on-muted-fg); }
    :host([dimmed]:not([dragging])) { --_fill: var(--block-muted-fg); }
    .dial {
      position: relative; display: grid; place-items: center; width: 100%; height: 100%;
      user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
    }
    .middle { display: grid; place-items: center; text-align: center; }
    .ring { position: absolute; inset: 0; }
    :host([disabled]) .ring { opacity: var(--state-disabled-content); }
    /* what is touched reaches outside the square */
    svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
    path { fill: none; stroke-linecap: round; }
    .rest, .fill { stroke-width: var(--_stroke); transition: stroke var(--motion-effects); }
    .rest { stroke: var(--_track); }
    .fill { stroke: var(--_fill); }
    .touch { stroke: transparent; pointer-events: stroke; touch-action: pan-y pinch-zoom; cursor: pointer; }
    /* turned round the middle, with the knob at its top */
    .turn { position: absolute; inset: 0; transition: transform var(--motion-effects); }
    :host([dragging]) .turn { transition: none; }
    /* on a device that draws sparingly it stands at another value at once: of a page full of them each would be a movement of its own */
    :host([still]) :is(.turn, .rest, .fill) { transition: none; }
    .dot, .knob { position: absolute; left: 50%; border-radius: var(--shape-full); transform: translate(-50%, -50%); }
    .dot {
      top: calc(var(--_stroke) / 2); width: var(--dial-knob); height: var(--dial-knob);
      background: var(--c-surface); border: calc(var(--dial-track) / 2) solid var(--_fill);
      transition: border-color var(--motion-effects), transform var(--motion-effects);
    }
    :host([dragging]) .dot { transform: translate(-50%, -50%) scale(var(--slider-grip-scale)); }
    /* a finger wide around the dot, but no further in than the line is touched: what is in the middle stays free */
    .knob {
      top: min(calc(var(--_stroke) / 2), calc(25% - var(--target-min) / 2)); width: var(--target-min); height: var(--target-min);
      pointer-events: auto; touch-action: none; cursor: grab;
    }
    .knob:focus-visible { outline: none; }
    .knob:focus-visible + .dot { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
    :host([dragging]) .knob { cursor: grabbing; }
    :host([disabled]) .knob, :host([disabled]) .touch { cursor: default; }
  `];

  private get square(): number {
    return themePixels(`dial-size-${this.size}`);
  }

  private get track(): number {
    return themePixels(this.variant === 'ring' ? 'ring-stroke' : 'dial-track');
  }

  private emit(type: 'slide' | 'commit', fraction: number): void {
    this.dispatchEvent(new CustomEvent(type, { detail: { fraction }, bubbles: true, composed: true }));
  }

  private snap(value: number): number {
    const step = this.step > 0 ? this.step : 0.01;
    return clean(Math.round(clean(value) / step) * step);
  }

  private position(): number {
    return this.held ?? this.fraction;
  }

  /** Where a finger is on the dial, in the points it is reckoned in, however large it is shown. */
  private pointAt(event: PointerEvent): Point | null {
    const { left, top, width } = this.renderRoot.querySelector('.dial')!.getBoundingClientRect();
    return width > 0 ? { x: ((event.clientX - left) / width) * this.square, y: ((event.clientY - top) / width) * this.square } : null;
  }

  // ----- turning, from the knob alone -----

  private readonly onKnobDown = (event: PointerEvent): void => {
    event.stopPropagation();
    if (this.disabled || this.turn || event.button > 0 || event.isPrimary === false) return;
    const point = this.pointAt(event);
    if (!point) return;
    try { (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId); } catch { /* not every environment supports capture */ }
    this.endKeys();
    this.throttle.cancel();
    const at = clean(this.position());
    const knob = knobAt(at, this.square, this.track);
    this.turn = { id: event.pointerId, down: { x: event.clientX, y: event.clientY }, offX: point.x - knob.x, offY: point.y - knob.y, from: this.fraction, at, moving: false };
    this.sent = false;
    this.held = this.fraction;
    this.dragging = true;
  };

  private readonly onKnobMove = (event: PointerEvent): void => {
    const { turn } = this;
    if (turn?.id !== event.pointerId) return;
    // a finger that comes down on it trembles
    if (!turn.moving && Math.hypot(event.clientX - turn.down.x, event.clientY - turn.down.y) < SWIPE_PX) return;
    const point = this.pointAt(event);
    if (!point) return;
    turn.moving = true;
    turn.at = fractionAt(point.x - turn.offX, point.y - turn.offY, this.square, turn.at);
    const snapped = this.snap(turn.at);
    const next = snapped === this.snap(turn.from) ? turn.from : snapped;
    if (next === this.held) return;
    this.held = next;
    this.throttle.push(next);
  };

  private readonly onKnobUp = (event: PointerEvent): void => {
    const { turn } = this;
    if (turn?.id !== event.pointerId) return;
    this.onKnobMove(event);
    const { held, sent } = this;
    this.stopTurning();
    if (held === null || (!sent && held === turn.from)) return;
    this.fraction = held;
    this.emit('commit', held);
  };

  /** Taken away from the finger: it is where it was, and what already went along with it goes back too. */
  private readonly onKnobLost = (event: PointerEvent): void => {
    const { turn, sent } = this;
    if (turn?.id !== event.pointerId) return;
    this.stopTurning();
    if (!sent) return;
    this.fraction = turn.from;
    this.throttle.push(turn.from);
  };

  private stopTurning(): void {
    this.turn = null;
    this.held = null;
    this.dragging = false;
    this.throttle.cancel();
  }

  // ----- a tap on the line -----

  private readonly onLineDown = (event: PointerEvent): void => {
    this.tap = null;
    const point = this.pointAt(event);
    if (!point || !onRing(point.x, point.y, this.square, this.track)) return;
    event.stopPropagation();
    if (this.disabled || this.turn || event.button > 0 || event.isPrimary === false) return;
    // a finger that stops a page on its way does not tap
    if (event.pointerType !== 'mouse' && scrolledJustNow()) return;
    this.tap = { id: event.pointerId, at: Date.now(), x: event.clientX, y: event.clientY };
  };

  private readonly onLineMove = (event: PointerEvent): void => {
    const { tap } = this;
    if (tap?.id === event.pointerId && Math.hypot(event.clientX - tap.x, event.clientY - tap.y) >= TAP_MOVE_PX) this.tap = null;
  };

  private readonly onLineUp = (event: PointerEvent): void => {
    this.onLineMove(event);
    const { tap } = this;
    if (tap?.id !== event.pointerId) return;
    this.tap = null;
    const [point, age] = [this.pointAt(event), Date.now() - tap.at];
    if (!point || age < 0 || age >= TAP_MS) return;
    this.endKeys();
    this.throttle.cancel();
    this.fraction = this.snap(fractionAt(point.x, point.y, this.square, 0.5));
    this.emit('commit', this.fraction);
  };

  private readonly onLineLost = (event: PointerEvent): void => {
    if (this.tap?.id === event.pointerId) this.tap = null;
  };

  private readonly stop = (event: Event): void => event.stopPropagation();

  /** The menu of a finger that lies still for long is not for the tile; that of a mouse is. */
  private readonly onMenu = (event: PointerEvent): void => {
    if (!this.turn && !this.tap && event.pointerType !== 'touch') return;
    event.preventDefault();
    event.stopPropagation();
  };

  // ----- keys -----

  private readonly onKey = (event: KeyboardEvent): void => {
    if (this.disabled || this.turn) return;
    const big = event.shiftKey ? 10 : 1;
    // a run of keys holds its own position, as turning does
    const from = this.position();
    const moves: Record<string, () => number> = {
      ArrowRight: () => from + this.step * big, ArrowUp: () => from + this.step * big,
      ArrowLeft: () => from - this.step * big, ArrowDown: () => from - this.step * big,
      PageUp: () => from + this.step * 10, PageDown: () => from - this.step * 10,
      Home: () => 0, End: () => 1,
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    this.endKeys(false);
    const next = this.snap(move());
    this.held = next;
    this.fraction = next;
    // the first key of a run goes out at once, then at most every SLIDER_SEND_MS; the final value that long after the last key
    const now = Date.now();
    if (now - this.keySentAt >= SLIDER_SEND_MS) {
      this.keySentAt = now;
      this.emit('slide', next);
    }
    this.keyTimer = setTimeout(() => {
      const final = this.position();
      this.endKeys();
      this.fraction = final;
      this.emit('commit', final);
    }, SLIDER_SEND_MS);
  };

  /** A run of keys is over, or, with false, goes on with another key. */
  private endKeys(over = true): void {
    if (this.keyTimer !== null) clearTimeout(this.keyTimer);
    this.keyTimer = null;
    if (!over) return;
    this.keySentAt = Number.NEGATIVE_INFINITY;
    this.held = null;
  }

  /** What it stands in goes away, as a window that closes: it follows the finger no more, and nothing is sent of where that was. */
  letGo(): void {
    this.tap = null;
    this.stopTurning();
    this.endKeys();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.stopScroll ??= watchScroll();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stopScroll?.();
    this.stopScroll = null;
    this.letGo();
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (this.variant === 'ring' || !(['fraction', 'held', 'variant', 'size', 'room'] as const).some((name) => changed.has(name))) return;
    const { x, y } = knobAt(this.position(), this.square, this.track);
    const angle = Math.atan2(x - this.square / 2, this.square / 2 - y);
    // through the CSSOM: the content security policy allows no style attribute
    this.renderRoot.querySelector<HTMLElement>('.turn')!.style.transform = `rotate(${angle}rad)`;
    const { style } = this.renderRoot.querySelector<HTMLElement>('.knob')!;
    if (this.room) style.setProperty('clip-path', `path(evenodd, "${this.freeOfKnob(this.room, angle)}")`);
    else style.removeProperty('clip-path');
  }

  /** Where the knob can be touched, in its own square, that is turned along: the same way back from the one of the dial. */
  private freeOfKnob({ side, taken }: DialRoom, angle: number): string {
    const target = themePixels('target-min');
    // where its middle is while it is at the top, as the CSS puts it
    const top = Math.min(this.track / 2, side / 4 - target / 2);
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    return without(taken, (x, y) => {
      const [across, down] = [x - side / 2, y - side / 2];
      return { x: cos * across + sin * down + target / 2, y: cos * down - sin * across + side / 2 - top + target / 2 };
    });
  }

  /** The band that a tap on the line may fall in: a finger wide, but no further in than halfway. */
  private get band(): { path: string; width: number } {
    const { square, track } = this;
    const reach = themePixels('target-min') / 2;
    const middle = (square - track) / 2;
    const [inner, outer] = [Math.max(square / 4, middle - reach), middle + reach];
    // its middle is not that of the line: an arc of a line so wide that it is
    return { path: arcPath(0, 1, square, square - inner - outer), width: outer - inner };
  }

  override render() {
    const { square, track, room } = this;
    const ring = this.variant === 'ring';
    const shown = clean(this.position());
    const band = ring ? null : this.band;
    return html`<div class="dial" ?data-own-swipe=${!ring}>
      <div class="middle"><slot></slot></div>
      <div class="ring"><svg viewBox="0 0 ${square} ${square}" aria-hidden="true">
        <path class="rest" d=${arcPath(0, 1, square, track)}></path><path class="fill" d=${this.dimmed && !this.dragging ? '' : arcPath(0, shown, square, track)}></path>
        ${band && room ? svg`<clipPath id="free"><path clip-rule="evenodd" d=${without(room.taken, (x, y) => ({ x: (x * square) / room.side, y: (y * square) / room.side }))}></path></clipPath>` : nothing}
        ${band ? svg`<path class="touch" d=${band.path} stroke-width=${band.width} clip-path=${room ? 'url(#free)' : nothing}
          @pointerdown=${this.onLineDown} @pointermove=${this.onLineMove} @pointerup=${this.onLineUp} @pointercancel=${this.onLineLost} @pointerleave=${this.onLineLost}
          @click=${this.stop} @dblclick=${this.stop} @contextmenu=${this.onMenu}></path>` : nothing}
      </svg>
      ${ring ? nothing : html`<div class="turn"><span class="knob" role="slider" aria-label=${this.label} aria-orientation="horizontal" aria-valuemin="0" aria-valuemax="100"
        aria-valuenow=${Math.round(shown * 100)} aria-valuetext=${this.valueText || nothing} aria-disabled=${this.disabled ? 'true' : 'false'} tabindex=${this.disabled ? '-1' : '0'}
        @pointerdown=${this.onKnobDown} @pointermove=${this.onKnobMove} @pointerup=${this.onKnobUp} @pointercancel=${this.onKnobLost} @lostpointercapture=${this.onKnobLost}
        @click=${this.stop} @dblclick=${this.stop} @contextmenu=${this.onMenu} @keydown=${this.onKey}></span><span class="dot"></span></div>`}
      </div>
    </div>`;
  }
}

if (!customElements.get('mh-dial')) customElements.define('mh-dial', MhDial);

declare global {
  interface HTMLElementTagNameMap { 'mh-dial': MhDial }
}
