import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import { t as dutch, type Translate } from '../../i18n';
import { pixels } from '../pixels';
import { themePixels } from '../theme-pixels';
import { keptLetters, sharedStyles } from './shared-styles';

/** A piece, in pixels from the corner of the plane. */
export interface PointRect { x: number; y: number; width: number; height: number }

/** The room between a piece and the edge around it, and between that edge and its label. */
const ROOM = themePixels('space-4');
const GAP = themePixels('space-8');

const MOVES: Readonly<Record<string, 'next' | 'previous'>> = { ArrowRight: 'next', ArrowDown: 'next', ArrowLeft: 'previous', ArrowUp: 'previous' };

const within = (value: number, most: number): number => Math.max(0, Math.min(value, most));
const same = (a: PointRect | null | undefined, b: PointRect | null): boolean => a?.x === b?.x && a?.y === b?.y && a?.width === b?.width && a?.height === b?.height;

/**
 * Pointing at a piece of something: a clear plane over its parent that takes every tap, so that what lies under it does
 * nothing. It knows nothing of what it lies over. A tap is `point` { x, y }, in pixels from its corner; the arrows ask for
 * another piece with `move` { to }; `choose` is Enter or a tap on the label, and `stop` is Escape. Whoever hears that gives
 * back `rect`, where the piece is, and `label` and `detail`, what it is.
 */
export class MhPointAt extends LitElement {
  static override properties = { label: { type: String }, detail: { type: String }, rect: { attribute: false }, t: { attribute: false } };

  declare label: string;
  /** A line under the label; '' is none. */
  declare detail: string;
  /** Where the piece is; null without one. */
  declare rect: PointRect | null;
  declare t: Translate;
  /** Another piece was asked for: the next one is another one, whatever it is called. */
  private asked = false;
  /** Counts the pieces: each is said once. */
  private piece = 0;
  private sizes: ResizeObserver | null = null;

  constructor() {
    super();
    this.label = '';
    this.detail = '';
    this.rect = null;
    this.t = dutch;
    // what lies around it hears nothing either
    for (const type of ['pointerdown', 'click', 'contextmenu']) this.addEventListener(type, (event) => event.stopPropagation());
  }

  static override styles = [sharedStyles, css`
    :host { position: absolute; inset: 0; isolation: isolate; }
    .plane { position: absolute; inset: 0; cursor: crosshair; touch-action: manipulation; user-select: none; -webkit-user-select: none; }
    .plane:focus-visible { outline-offset: calc(-1 * var(--focus-width)); }
    /* a second line, so that it is seen on every colour */
    .edge {
      position: absolute; top: 0; left: 0; width: var(--_w); height: var(--_h); transform: translate(var(--_x), var(--_y)); pointer-events: none;
      border: var(--point-at-outline); border-radius: var(--shape-sm); box-shadow: inset 0 0 0 var(--field-outline-width) var(--point-at-fg);
    }
    .label, .lead {
      padding: var(--space-8) var(--space-14); border-radius: var(--shape-md); background: var(--point-at-bg); color: var(--point-at-fg); box-shadow: var(--shadow-overlay);
      font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); text-align: start; overflow-wrap: anywhere;
    }
    .label {
      position: absolute; top: 0; left: 0; transform: translate(var(--_x), var(--_y)); width: max-content; max-width: 100%; min-height: var(--target-min);
      margin: 0; border: 0; cursor: pointer; ${keptLetters}
    }
    .label b { display: block; font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong); }
    .label:focus-visible { outline-color: var(--point-at-fg); outline-offset: calc(-1 * var(--focus-width) - var(--space-2)); }
    .lead { position: absolute; bottom: var(--space-12); left: 50%; translate: -50% 0; width: max-content; max-width: calc(100% - 2 * var(--space-12)); margin: 0; pointer-events: none; }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    this.sizes = new ResizeObserver(() => this.place());
    this.sizes.observe(this);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.sizes?.disconnect();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (!this.rect) return;
    const moved = changed.has('rect') && !same(changed.get('rect'), this.rect);
    if (changed.has('label') || changed.has('detail') || (this.asked && moved)) {
      this.piece += 1;
      this.asked = false;
    }
  }

  protected override firstUpdated(): void {
    this.shadowRoot!.querySelector<HTMLElement>('.plane')!.focus({ preventScroll: true });
  }

  protected override updated(): void {
    this.place();
  }

  /** Puts the edge around the piece, and its label under it, or above it where there is no room: both within the plane. */
  private place(): void {
    const { rect } = this;
    const edge = this.shadowRoot?.querySelector<HTMLElement>('.edge');
    if (!rect || !edge) return;
    const { width, height } = this.getBoundingClientRect();
    const [left, top] = [within(rect.x - ROOM, width), within(rect.y - ROOM, height)];
    const [right, bottom] = [within(rect.x + rect.width + ROOM, width), within(rect.y + rect.height + ROOM, height)];
    this.put(edge, { x: left, y: top, w: right - left, h: bottom - top });
    const label = this.shadowRoot!.querySelector<HTMLElement>('.label')!;
    const size = label.getBoundingClientRect();
    const above = top - GAP - size.height;
    const y = bottom + GAP + size.height <= height || above < 0 ? bottom + GAP : above;
    this.put(label, { x: within(left, width - size.width), y: within(y, height - size.height) });
  }

  private put(element: HTMLElement, at: Partial<Record<'x' | 'y' | 'w' | 'h', number>>): void {
    for (const [name, value] of Object.entries(at)) element.style.setProperty(`--_${name}`, pixels(value));
  }

  private say(type: 'point' | 'move' | 'choose' | 'stop', detail?: { x: number; y: number } | { to: 'next' | 'previous' }): void {
    if (detail) this.asked = true;
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  private onTap({ clientX, clientY }: MouseEvent): void {
    const { left, top } = this.getBoundingClientRect();
    this.say('point', { x: clientX - left, y: clientY - top });
  }

  private onKey(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const to = MOVES[event.key];
    if (!to && event.key !== 'Enter' && event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    if (to) this.say('move', { to });
    else if (event.key === 'Escape') this.say('stop');
    else if (this.rect) this.say('choose');
  }

  override render() {
    const { t, rect, label, detail } = this;
    return html`<div class="plane" role="application" tabindex="0" aria-label=${t('pointAt.start')} aria-describedby="lead" @click=${(event: MouseEvent) => this.onTap(event)} @keydown=${(event: KeyboardEvent) => this.onKey(event)}>
        <p id="lead" class=${rect ? 'unseen' : 'lead'}>${t('pointAt.lead')}</p>
        ${rect ? html`<div class="edge"></div><button type="button" class="label" tabindex="-1" @click=${(event: Event) => { event.stopPropagation(); this.say('choose'); }}><b>${label}</b>${detail ? html`<span>${detail}</span>` : nothing}</button>` : nothing}
      </div>
      <div class="unseen" aria-live="polite">${rect && label ? keyed(this.piece, html`<span>${detail ? t('tile.join', { a: label, b: detail }) : label}</span>`) : nothing}</div>`;
  }
}

if (!customElements.get('mh-point-at')) customElements.define('mh-point-at', MhPointAt);

declare global {
  interface HTMLElementTagNameMap { 'mh-point-at': MhPointAt }
}
