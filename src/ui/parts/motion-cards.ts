import { css, html, nothing, type PropertyValues } from 'lit';
import type { MessageKey } from '../../i18n';
import { pickSystem } from '../../theme/knobs';
import { NO_PICKS, type Motion } from '../../theme/picks';
import { rustigExpressive } from '../../theme/rustig-expressive';
import './button';
import { CardChoice, cardStyles } from './card-choice';
import './icon';
import './note';
import { sharedStyles } from './shared-styles';
import './slider';

/** What can be chosen: the movement of the dashboard as it is, a calm one, none, or a spring of one's own. */
export type MotionChoice = 'springy' | 'calm' | 'none' | 'spring';
const CHOICES: readonly MotionChoice[] = ['springy', 'calm', 'none', 'spring'];
const NOTES: Readonly<Record<MotionChoice, MessageKey>> = { springy: 'style.asNow', calm: 'style.motion.calmNote', none: 'style.motion.noneNote', spring: 'style.motion.springNote' };

/** A step of a slider, as a part of the whole. */
const STEP = 0.05;
const SAMPLES = 40;
/** The drawing, in measures of its own: how wide, and how much of its height the way to the end takes; the rest is for what goes past it. */
const [WIDE, HIGH, PAST] = [100, 100, 36];

/** A curve of the browser as points: which part of its time has gone by, and how far it is by then. */
export function curvePoints(curve: string): [time: number, at: number][] {
  const inside = /^(linear|cubic-bezier)\((.*)\)$/.exec(curve.trim());
  if (!inside) return [[0, 0], [1, 1]];
  if (inside[1] === 'linear') {
    const read = inside[2]!.split(',').map((point) => point.trim().split(/\s+/));
    const said = read.map(([, time], i) => (time !== undefined ? parseFloat(time) / 100 : i === 0 ? 0 : i === read.length - 1 ? 1 : null));
    let before = 0;
    return read.map(([at], i): [number, number] => {
      if (said[i] !== null) before = i;
      const after = said.findIndex((time, k) => k >= i && time !== null);
      const [from, to] = [said[before]!, said[after]!];
      // points that do not say when lie evenly between those that do
      return [after === before ? from : from + ((to - from) * (i - before)) / (after - before), Number(at)];
    });
  }
  const [x1, y1, x2, y2] = inside[2]!.split(',').map(Number) as [number, number, number, number];
  const along = (a: number, b: number, share: number): number => 3 * a * share * (1 - share) ** 2 + 3 * b * share ** 2 * (1 - share) + share ** 3;
  return Array.from({ length: SAMPLES + 1 }, (_, i) => [along(x1, x2, i / SAMPLES), along(y1, y2, i / SAMPLES)]);
}

/** How a movement is on this browser: its curve, null for none, and what a transition needs of it. */
function moves(motion: Motion | null): { curve: string | null; transition: string } {
  const own = pickSystem({ ...NO_PICKS, motion });
  return { curve: motion === 'none' ? null : own['easing-spatial'] ?? rustigExpressive.system['easing-spatial']!, transition: own['motion-spatial'] ?? rustigExpressive.system['motion-spatial']! };
}

const round = (value: number): number => Math.round(value * 100) / 100;
/** The line of a curve in the drawing, in which up is less. */
const lineOf = (curve: string | null): string => (curve === null ? [[0, 0], [0, 1], [1, 1]] as const : curvePoints(curve))
  .map(([time, at]) => `${round(time * WIDE)},${round(HIGH - at * (HIGH - PAST))}`).join(' ');

/**
 * The movements to choose from, each with the line of its real curve: how far it is over time. A spring of one's own has two
 * sliders, and a ball shows what was chosen, once each time it is asked. Reports `change` with { value }, and of the sliders
 * `spring-slide` while they move and `spring` when they are let go, both with { bounce, damping } from 0 to 100.
 */
export class MhMotionCards extends CardChoice {
  static override properties = {
    ...CardChoice.properties,
    bounce: { type: Number },
    damping: { type: Number },
    over: { state: true },
    still: { state: true },
  };

  declare value: MotionChoice;
  declare bounce: number;
  declare damping: number;
  /** The ball is on the other side. */
  private declare over: boolean;
  /** This device asks for less movement. */
  private declare still: boolean;
  private query: MediaQueryList | null = null;
  private readonly follow = (): void => { this.still = this.query?.matches ?? false; };

  constructor() {
    super();
    this.bounce = 0;
    this.damping = 0;
    this.over = false;
    this.still = false;
  }

  static override styles = [sharedStyles, cardStyles, css`
    svg { display: block; width: 100%; height: var(--style-graph-height); margin-bottom: var(--space-4); overflow: visible; }
    polyline, line { fill: none; stroke: currentColor; stroke-width: var(--style-graph-stroke); vector-effect: non-scaling-stroke; stroke-linecap: round; stroke-linejoin: round; }
    line { stroke-width: var(--section-menu-divider); stroke: var(--c-outline); stroke-dasharray: var(--space-4); }
    .spring { display: grid; gap: var(--space-12); padding: var(--space-14) var(--space-16) var(--space-16); border-radius: var(--sheet-row-radius); background: var(--sheet-row-bg); }
    .spring mh-slider { --slider-height: var(--sheet-slider-height); }
    .top { display: flex; align-items: baseline; justify-content: space-between; gap: var(--space-12); margin-bottom: var(--space-8); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); }
    .value { color: var(--c-on-surface-variant); }
    .show { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-12); }
    /* a spring goes past its end, so there is room beside the way it goes */
    .track { flex: 1; min-width: var(--style-card-min); padding: 0 20%; }
    .run { transition: transform var(--_move); }
    .run.over { transform: translateX(100%); }
    .ball { display: block; width: var(--icon-l); height: var(--icon-l); margin-left: calc(var(--icon-l) / -2); border-radius: var(--shape-full); background: var(--c-primary); }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    this.query = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
    this.query?.addEventListener?.('change', this.follow);
    this.follow();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.query?.removeEventListener?.('change', this.follow);
    this.query = null;
  }

  protected override willUpdate(changed: PropertyValues): void {
    if (this.options.length === 0 || changed.has('t')) this.options = CHOICES.map((id) => ({ id, label: this.t(`style.motion.${id}`) }));
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed);
    // through the CSSOM: the page allows no style attributes
    this.renderRoot.querySelector<HTMLElement>('.run')?.style.setProperty('--_move', moves(this.motionOf(this.value)).transition);
  }

  private motionOf(id: string): Motion | null {
    return id === 'spring' ? { bounce: this.bounce, damping: this.damping } : id === 'calm' || id === 'none' ? id : null;
  }

  private moved(event: CustomEvent<{ fraction: number }>, name: 'bounce' | 'damping', type: 'spring' | 'spring-slide'): void {
    event.stopPropagation();
    this[name] = Math.round(event.detail.fraction * 100);
    this.tell(type, { bounce: this.bounce, damping: this.damping });
  }

  private renderSlider(name: 'bounce' | 'damping') {
    const label = this.t(`style.spring.${name}`);
    const value = this.t('style.spring.value', { n: this[name] });
    return html`<div><div class="top" aria-hidden="true"><span>${label}</span><span class="value">${value}</span></div>
      <mh-slider label=${label} .fraction=${this[name] / 100} .step=${STEP} .valueText=${value}
        @slide=${(event: CustomEvent<{ fraction: number }>) => this.moved(event, name, 'spring-slide')} @commit=${(event: CustomEvent<{ fraction: number }>) => this.moved(event, name, 'spring')}></mh-slider></div>`;
  }

  override render() {
    const t = this.t;
    return html`<div class="group" role="radiogroup" aria-label=${this.label}>${this.options.map((option, index) => {
        const note = t(NOTES[option.id as MotionChoice]);
        return this.renderOption({ ...option, label: `${option.label}, ${note}` }, index, html`<svg viewBox="0 0 ${WIDE} ${HIGH}" preserveAspectRatio="none" aria-hidden="true">
            <line x1="0" x2=${WIDE} y1=${PAST} y2=${PAST}></line><polyline points=${lineOf(moves(this.motionOf(option.id)).curve)}></polyline></svg>
          <span class="title">${option.label}</span><span class="note">${note}</span>`);
      })}</div>
      ${this.value === 'spring' ? html`<div class="spring">${this.renderSlider('bounce')}${this.renderSlider('damping')}</div>` : nothing}
      ${this.still ? html`<mh-note icon="info">${t('style.motionStill')}</mh-note>` : html`<div class="show">
        <mh-button class="try" variant="text" @click=${() => { this.over = !this.over; }}><mh-icon name="play_arrow"></mh-icon>${t('style.spring.try')}</mh-button>
        <div class="track" aria-hidden="true"><div class=${this.over ? 'run over' : 'run'}><span class="ball"></span></div></div></div>`}`;
  }
}

if (!customElements.get('mh-motion-cards')) customElements.define('mh-motion-cards', MhMotionCards);

declare global {
  interface HTMLElementTagNameMap { 'mh-motion-cards': MhMotionCards }
}
