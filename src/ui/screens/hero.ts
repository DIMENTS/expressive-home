import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { heroDeviceIds } from '../../dashboard/hero';
import { HERO_SECTION_ID, type HeroSpec } from '../../dashboard/types';
import { FREE_STATE } from '../../theme/css/parts';
import { rustigExpressive } from '../../theme/rustig-expressive';
import type { Mode, ShownDensity } from '../../theme/types';
import { RUSTIG_STYLE, applySectionTheme } from '../apply-theme';
import type { Style } from '../../theme/styles';
import { joinValue } from '../../i18n/format';
import type { UiContext } from '../app/context';
import { HERO_NARROW_MAX_PX, HERO_STACK_MAX_PX, HERO_STATS_ROW_PX, HERO_LABEL_ROW_PX, HERO_LABELS_ROW_PX, HERO_WORDS_ROW_PX, PHONE_MAX_PX } from '../breakpoints';
import { hasLongWord, heroView, type HeroView } from '../model/hero-view';
import { checkKey } from '../model/inside-check';
import { heroReadsReal } from '../model/reads-real';
import { WatchedPlay, watchPlay, WAVE_PLAY } from '../own-play';
import { wavePath } from '../parts/banner';
import { FilledTexts, filledHero, heroUses } from '../parts/filled-text';
import { measureControls, measureTexts, unfinished, type Lettered } from '../parts/inside-measure';
import { InsideWatch } from '../parts/inside-watch';
import { outerLayerStyles } from '../parts/outer-layer';
import { safeLetters, sharedStyles } from '../parts/shared-styles';
import { pixels } from '../pixels';
import { themePixels } from '../theme-pixels';
import '../parts/icon';
import type { HistorySource } from '../../homey/client';
import type { HeroChart } from '../../layout/types';
import { heroChartsOf } from '../../charts/hero-charts';
import { placeChanged, sectionMenuGroups, type SectionAction, type SectionPlace } from './edit-menus';
import { chosenSeed, colourGroups } from './section-menu';
import './section-menu';
import type { MhSectionMenu } from './section-menu';
import { CHART_PARTS } from '../part-names';

// The geometry of the wavy progress line, in SVG units, which are pixels here; the sizes come from the theme.
const WAVE_LENGTH = themePixels('hero-wave-length');
const WAVE_AMPLITUDE = themePixels('hero-wave-amplitude');
const WAVE_GAP = themePixels('hero-wave-gap');
const WAVE_HEIGHT = themePixels('hero-wave-height');
/** Between the number that own CSS draws and what is beside it. */
const NUMBER_GAP = themePixels('space-12');

/** The letters own CSS draws, with the same ones of the plain hero. A value never makes it the plain one. */
const LETTERS = [['.name > .title', 'h2 > .title'], ['.line', '.main > .line'], ['.number', '.main > .number', true], ['.unit', '.main .unit', true]] as const;

/**
 * The hero: the one large number with its unit and line, for a battery the wavy progress line,
 * and up to four stats. The number and each stat with its own device open that device. The hero listens
 * to every device it reads from, also the ones that keep their own tile. While editing a tap on it
 * opens its settings, and a hero with nothing to show says so. Its name and its line can have values in them;
 * what is named after the hero, such as its menu, keeps the plain name.
 *
 * Own CSS can draw its name, its number and its line, unless one of them says a real state. All of the plain hero is still
 * there, unseen: it gives the hero its size, and what is touched is that of the plain one. The boxes and the button of the
 * menu lie over what own CSS draws. It measures how that comes out: where a box cannot be touched or a name not be read, it
 * is the plain hero.
 */
export class MhHero extends LitElement {
  static override properties = {
    hero: { attribute: false },
    ctx: { attribute: false },
    stale: { type: Boolean, reflect: true },
    width: { state: true },
    seed: { attribute: false },
    mode: { type: String },
    look: { attribute: false },
    baseSeed: { attribute: false },
    menuOpen: { type: Boolean, reflect: true, attribute: 'menu-open' },
    sectionId: { type: String },
    editing: { type: Boolean, reflect: true },
    sizing: { type: Boolean },
    fixed: { type: Boolean },
    density: { type: String },
    place: { attribute: false, hasChanged: placeChanged },
    chart: { attribute: false },
    sources: { state: true },
  };

  /** Null: nothing to show (drawn only while editing). */
  declare hero: HeroSpec | null;
  declare ctx: UiContext;
  declare stale: boolean;
  declare width: number;
  /** The id its colour and choice are kept under; every dashboard has its own hero. */
  declare sectionId: string;
  declare editing: boolean;
  /** Tiles are made wider or narrower on a phone: the hero has no menu meanwhile. */
  declare sizing: boolean;
  /** In a window: nothing of it is changed there. */
  declare fixed: boolean;
  /** How close together everything stands: only what measuring it finds is kept apart by it, the sizes come from the theme. */
  declare density: ShownDensity;
  /** Where the hero stands, for its menu while editing. */
  declare place: SectionPlace;
  /** The hero's own colour, saved under its section id, or null to follow the dashboard. */
  declare seed: string | null;
  declare mode: Mode;
  /** The style of the page, which a hero with its own colour keeps. */
  declare look: Style;
  /** The dashboard's colour, for the dot of "Zoals het dashboard". */
  declare baseSeed: string;
  /** The chart chosen for this hero; null for none. */
  declare chart: HeroChart | null;
  /** The logs with history of this hub, once known. */
  declare sources: HistorySource[];
  /** While the menu is open the hero lies above what follows it. */
  declare menuOpen: boolean;
  private listening: (() => void)[] = [];
  private resize: ResizeObserver | null = null;
  private watched: readonly Element[] = [];
  /** The wave that is held while it is out of view, and how to stop looking. */
  private waves: { line: SVGElement; stop: () => void } | null = null;
  /** Own CSS draws its inside now. */
  private free = false;
  private readonly insideWatch = new InsideWatch();
  private readonly texts = new FilledTexts(this, { ctx: () => this.ctx, uses: () => (this.hero ? Object.values(heroUses(this.hero, this.ctx)) : []) });

  constructor() {
    super();
    new WatchedPlay(this, () => this.free);
    this.stale = false;
    this.width = 300;
    this.seed = null;
    this.mode = 'light';
    this.look = RUSTIG_STYLE;
    this.baseSeed = rustigExpressive.color.defaultSeed;
    this.menuOpen = false;
    this.sectionId = HERO_SECTION_ID;
    this.editing = false;
    this.sizing = false;
    this.fixed = false;
    this.density = 'comfortable';
    this.place = { column: 'left', first: true, last: true };
    this.chart = null;
    this.sources = [];
  }

  static override styles = [sharedStyles, outerLayerStyles, css`
    :host { display: block; min-width: 0; }
    :host([menu-open]) { position: relative; z-index: var(--layer-menu); }
    .grip {
      all: unset; box-sizing: border-box; position: relative; cursor: grab; touch-action: none; flex: none; display: grid; place-items: center;
      width: var(--icon-button-size); height: var(--icon-button-size); margin: calc(var(--space-8) * -1) 0 calc(var(--space-8) * -1) calc(var(--space-8) * -1);
      border-radius: var(--shape-full); color: inherit; --icon-size: var(--icon-m);
    }
    .grip:hover { background: color-mix(in srgb, currentColor var(--state-hover), transparent); }
    .grip:focus-visible { outline: var(--focus-width) solid currentColor; outline-offset: var(--focus-offset); }
    h2 { min-width: 0; margin: 0; font: inherit; }
    .title { overflow-wrap: anywhere; }
    :host([editing]) .grid { cursor: pointer; }
    .none { margin: 0; }
    .head > mh-section-menu { margin-left: auto; --section-menu-trigger-fg: var(--section-hero-fg); }
    section {
      container-type: inline-size; background: var(--_stale-bg, var(--section-hero-bg)); color: var(--section-hero-fg);
      border-radius: var(--section-radius); padding: var(--section-pad); transition: opacity var(--motion-effects);
      box-shadow: inset 0 0 0 var(--photo-edge-width) var(--photo-edge);
    }
    :host([stale]) section { --_stale-bg: color-mix(in srgb, var(--section-hero-bg) var(--photo-stale-part), var(--c-surface-container-lowest)); opacity: var(--photo-stale-opacity, var(--state-stale)); }
    /* one that says whether something is open or locked does so in letters of the app, never in those out of a file */
    :host([kept-letter]) :is(.number, .line, .title, .stat b) { ${safeLetters} }
    /* while own CSS is written: a line around the box, over what it sets itself */
    :host([boxes]) section { outline: var(--box-outline-width) dashed var(--box-outline-color) !important; }
    .head {
      display: flex; align-items: center; gap: var(--space-8); margin: 0 0 var(--section-title-gap);
      font-size: var(--hero-title-size); line-height: var(--type-title-line); font-weight: var(--weight-strong); --icon-size: var(--hero-title-size);
    }
    .grid { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); gap: var(--space-24); align-items: end; }
    @container (width < ${HERO_STACK_MAX_PX}px) { .grid { grid-template-columns: minmax(0, 1fr); } }
    .main { all: unset; box-sizing: border-box; display: block; min-width: 0; cursor: pointer; border-radius: var(--shape-lg); }
    .main:focus-visible { outline: var(--focus-width) solid currentColor; outline-offset: var(--focus-offset); }
    .number { margin: 0; font-family: var(--font-display, inherit); font-size: var(--hero-number-size); line-height: var(--type-hero-line); font-weight: var(--weight-strong); letter-spacing: var(--tracking-display); }
    /* a word instead of a number: smaller, over two lines, and never out of its block */
    .number.long { font-size: calc(var(--hero-number-size) / 3); line-height: var(--type-value-line); overflow-wrap: anywhere; hyphens: auto; }
    .unit { font-size: calc(var(--hero-number-size) * .42); font-weight: var(--weight-medium); letter-spacing: 0; margin-left: var(--space-4); }
    @container (width < ${HERO_NARROW_MAX_PX}px) {
      .number { font-size: var(--hero-narrow-number-size); }
      .number.long { font-size: calc(var(--hero-narrow-number-size) / 3); }
      .unit { font-size: calc(var(--hero-narrow-number-size) * .42); }
    }
    .line { margin: var(--space-10) 0 var(--space-16); font-size: var(--type-body-l-size); line-height: var(--type-body-l-line); }
    #hero-line { overflow-wrap: anywhere; }
    svg { display: block; width: 100%; height: var(--hero-wave-height); overflow: visible; }
    path { fill: none; stroke-linecap: round; stroke-width: var(--hero-wave-stroke); }
    .active { stroke: var(--hero-wave-fg); animation: shift var(--motion-wave) linear infinite; animation-play-state: var(--wave-play, running); }
    .rest { stroke: var(--hero-wave-track); }
    /* the wave at its height; at 0 it is not drawn, and the straight line below takes its place */
    .wave { transform: scaleY(var(--hero-wave-scale)); transform-box: fill-box; transform-origin: center; }
    /* a theme without a wave has a straight line instead; with a wave it is not drawn (a width of 0) */
    .flat { stroke: var(--hero-wave-fg); stroke-width: calc(var(--hero-wave-stroke) * clamp(0, (.01 - var(--hero-wave-scale)) * 1000, 1)); }
    @keyframes shift { to { transform: translateX(var(--hero-wave-length)); } }
    .stats { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--tile-gap); }
    .stat {
      all: unset; box-sizing: border-box; display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; gap: var(--space-2); min-width: 0; padding: var(--hero-stat-pad);
      border-radius: var(--hero-stat-radius); background: var(--hero-stat-bg); --icon-size: var(--icon-m);
      transition: background-color var(--motion-effects), border-radius var(--motion-spatial), transform var(--motion-spatial);
    }
    button.stat { cursor: pointer; }
    button.stat:hover { background: color-mix(in srgb, currentColor var(--hero-stat-hover), transparent); }
    button.stat:active { transform: scale(var(--press-scale)); border-radius: var(--shape-md); }
    button.stat:focus-visible { outline: var(--focus-width) solid currentColor; outline-offset: var(--focus-offset); }
    .stat mh-icon { margin-bottom: var(--space-6); }
    .stat b { font-size: var(--type-title-size); line-height: var(--type-title-line); font-weight: var(--weight-strong); }
    .stat.long b { font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); }
    .stat span { font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); }
    .stat b, .stat span { overflow-wrap: anywhere; hyphens: auto; }
    /* a phone: the number small, the stats in one row as long as they fit */
    @media (width < ${PHONE_MAX_PX}px) {
      .head { margin-bottom: 0; }
      .grid { gap: var(--space-12); }
      .line { margin: 0 0 var(--space-8); }
      .stats { grid-template-columns: none; grid-auto-flow: column; grid-auto-columns: minmax(min-content, 1fr); }
      /* the longest word there is room for; more of them stand two by two */
      .stat.long { min-width: var(--hero-stat-word); }
      .stats.words { grid-auto-flow: row; grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .stat { gap: 0; align-content: start; --icon-size: var(--icon-s); }
      .stat mh-icon { margin-bottom: var(--space-4); }
      .stat b { font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); }
      .stat.long b { font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); }
      .stat span { font-size: var(--type-label-s-size); line-height: var(--type-label-s-line); overflow: hidden; overflow-wrap: anywhere; hyphens: auto; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
      @container (width < ${HERO_STATS_ROW_PX}px) { .stats { grid-auto-flow: row; grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      @container (width < ${HERO_LABEL_ROW_PX}px) { .stats.label { grid-auto-flow: row; grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      @container (width < ${HERO_LABELS_ROW_PX}px) { .stats.labels { grid-auto-flow: row; grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      @container (width < ${HERO_WORDS_ROW_PX}px) { .stats.word { grid-auto-flow: row; grid-template-columns: repeat(2, minmax(0, 1fr)); } }
    }
    /* what own CSS draws lies under everything; a box can go anywhere in the hero, and only the open menu reaches past it */
    section.free { position: relative; isolation: isolate; }
    :host(:not([menu-open])) section.free { overflow: clip; }
    /* the plain hero, unseen: who does not see the screen has its heading */
    .free > .head > :is(mh-icon, h2) { opacity: 0; }
    .free > .head > h2 > .title { display: block; }
    .free > .head > :is(.grip, mh-section-menu) { z-index: var(--layer-box-controls); }
    /* on a ground of own CSS the dots have the colour that it gives the letters on that, as the grip has */
    .free > .head > mh-section-menu { --section-menu-trigger-fg: currentColor; }
    .free .main { position: relative; z-index: var(--layer-box-hit); -webkit-tap-highlight-color: transparent; }
    .free .main:active { background: color-mix(in srgb, currentColor var(--state-pressed), transparent); }
    .free .main > * { opacity: 0; }
    .free > mh-hero-chart { position: relative; z-index: var(--layer-box-hit); }
    /* the boxes over their unseen copy: that alone gives the hero its size, whatever place and size own CSS gives a box */
    .place { display: grid; min-width: 0; }
    .place > * { grid-area: 1 / 1; min-width: 0; }
    .place > .stats { visibility: hidden; }
    .held { contain: size; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); align-items: start; }
    .held .stat { z-index: var(--layer-box-controls); }
    /* without more own CSS everything in the inside stands where the plain hero has it: the number at the bottom beside higher boxes */
    .outer {
      padding: inherit; border-radius: inherit; align-content: start; column-gap: var(--space-24);
      grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); grid-template-rows: auto var(--_rise, 0px);
    }
    @container (width < ${HERO_STACK_MAX_PX}px) { .outer { grid-template-columns: minmax(0, 1fr); } }
    .outer > .backdrop { position: absolute; inset: 0; z-index: calc(var(--layer-box-inside) - 1); }
    /* the size its letters grow from, and nothing on the page itself */
    .sized {
      display: contents; font-size: var(--hero-title-size); line-height: var(--type-title-line); font-weight: var(--weight-strong); --icon-size: var(--hero-title-size);
    }
    .sized > .name {
      grid-area: 1 / 1 / auto / -1; justify-self: start; display: flex; align-items: center; gap: var(--space-8); min-width: 0;
      margin: 0 0 var(--section-title-gap) var(--_start, 0px); max-width: calc(100% - var(--_start, 0px) - var(--_end, 0px)); min-height: var(--_least, 0px);
    }
    /* it stays off the grip and the button, and its row is no lower than those are */
    section:has(> .head > :is(.grip, mh-section-menu)) .name { --_least: calc(var(--icon-button-size) - 2 * var(--space-8)); }
    section:has(> .head > .grip) .name { --_start: var(--icon-button-size); }
    section:has(> .head > mh-section-menu) .name { --_end: var(--icon-button-size); }
    .outer > :is(.number, .line, svg) { grid-column: 1; min-width: 0; }
    /* own CSS cannot know how long a number is: one that would end under a box beside it is as much smaller as it takes not to */
    .outer > .number { grid-row: 3; zoom: var(--_fit, 1); }
    .outer > .line { grid-row: 4; overflow-wrap: anywhere; }
    .outer > svg { grid-row: 5; }
    @media (width < ${PHONE_MAX_PX}px) {
      .outer { column-gap: var(--space-12); }
      .sized > .name { margin-bottom: 0; }
    }
    /* a value can be of any length; all of it is still there to be heard */
    :host([filled]) :is(h2, .outer) .title, :host([filled]) .line { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: var(--hero-title-lines); overflow: hidden; }
    :host([filled]) .line { -webkit-line-clamp: var(--hero-line-lines); }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    this.listen();
    this.watchInside();
    this.watchWave();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    for (const stop of this.listening) stop();
    this.listening = [];
    this.resize?.disconnect();
    this.resize = null;
    this.insideWatch.stop();
    this.waves?.stop();
    this.waves = null;
  }

  /** A wave that nobody sees would keep the page drawing. */
  private watchWave(): void {
    const line = this.shadowRoot?.querySelector('.active')?.closest('svg') ?? null;
    if (line === (this.waves?.line ?? null)) return;
    this.waves?.stop();
    this.waves = line && this.isConnected ? { line, stop: watchPlay(line, WAVE_PLAY) } : null;
  }

  private listen(): void {
    for (const stop of this.listening) stop();
    this.listening = [];
    if (!this.ctx || !this.hero || !this.isConnected) return;
    const redraw = () => this.requestUpdate();
    this.listening = [this.ctx.store.subscribeStructure(redraw), ...heroDeviceIds(this.hero).map((id) => this.ctx.store.subscribeDevice(id, redraw))];
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('hero') || changed.has('ctx')) {
      this.listen();
      this.ctx?.history?.sources().then((sources) => { this.sources = sources; }, () => {});
    }
    // the chart is only loaded when one is chosen
    if (changed.has('chart') && this.chart !== null && !customElements.get('mh-hero-chart')) {
      void import('./hero-chart').then(() => this.requestUpdate(), () => {});
    }
    if (this.ctx) this.stale = this.ctx.status().route === null;
    this.free = this.drawsFree;
    this.toggleAttribute('boxes', this.ctx?.box?.boxes === true);
    this.toggleAttribute('kept-letter', this.ctx?.style?.ownLetters === true && this.hero !== null && heroReadsReal(this.hero, (id) => this.ctx.store.getDevice(id), true));
    this.toggleAttribute('filled', (this.hero?.nameText ?? this.hero?.lineText) !== undefined);
  }

  /** Own CSS draws its inside now: never where that says a real state, nor where it was measured to go wrong. */
  private get drawsFree(): boolean {
    const box = this.ctx?.box;
    if (!this.hero || !box?.free.hero || heroReadsReal(this.hero, (id) => this.ctx.store.getDevice(id))) return false;
    return box.fell.size === 0 || !box.fell.has(this.insideKey(this.hero));
  }

  /** Under what is kept what measuring it found: all that makes it lie or look another way, known before it is drawn. */
  private insideKey(hero: HeroSpec): string {
    const { ctx, place: { column, flow } } = this;
    const where = this.fixed ? 'window' : flow ? `${flow.span ?? 1}of${flow.columns}` : column;
    const { stats } = heroView(hero, (id) => ctx.store.getDevice(id), ctx.t);
    return checkKey({ css: ctx.box?.cssKey ?? '', density: this.density, kind: 'hero', size: [where, stats.length, this.seed ?? ''].join(':') });
  }

  /**
   * Measures whether its boxes can be touched and what own CSS draws be read, against the plain hero that is there unseen.
   * A box that opens nothing counts as well: it lies over the others, and over what follows the hero while the menu is open.
   * While it is arranged nothing on it is used, and off the page nothing has a size.
   */
  private watchInside(): void {
    // `drawsFree` too: what stands there may be from before it was away
    const own = this.isConnected && this.hasUpdated && !this.editing && !this.sizing && this.free && this.drawsFree ? this.hero : null;
    const box = own && this.renderRoot.querySelector<HTMLElement>('section.free');
    if (!own || !box) {
      this.insideWatch.stop();
      return;
    }
    const { report, house } = this.ctx.box!;
    const inside = box.querySelector<HTMLElement>('.outer')!;
    const [place, copy] = ['.held > .stats', '.place > .stats'].map((which) => box.querySelector<HTMLElement>(which)) as [HTMLElement | null, HTMLElement | null];
    const texts = (): Lettered[] => LETTERS.flatMap(([drawn, plain, value = false]) => (
      [...inside.querySelectorAll(drawn)].map((text) => ({ text, plain: box.querySelector(plain), value }))));
    this.insideWatch.follow({
      box, place, strip: null, key: this.insideKey(own), kind: 'hero', state: '', report,
      measure: {
        controls: () => {
          const menu = box.querySelector('mh-section-menu')?.shadowRoot?.querySelector('button');
          const [controls, plain] = [place, copy].map((stats) => [...(stats?.children ?? []), ...(menu ? [menu] : [])]) as [Element[], Element[]];
          return measureControls({ box, strip: null, controls, plain, grows: (control) => control === menu });
        },
        texts: () => measureTexts({ box, inside, texts: texts(), house }),
        moving: () => unfinished({ inside, box, texts: texts() }),
      },
    });
  }

  private onSelect(event: CustomEvent<{ group: string; id: string }>): void {
    event.stopPropagation();
    if (event.detail.group === 'chart') {
      const chart = event.detail.id === 'none' ? null : event.detail.id as HeroChart;
      this.dispatchEvent(new CustomEvent('hero-chart', { detail: { chart }, bubbles: true, composed: true }));
      return;
    }
    if (event.detail.group === 'layout' || event.detail.group === 'span') {
      this.dispatchEvent(new CustomEvent('section-action', { detail: { sectionId: this.sectionId, action: event.detail.id as SectionAction }, bubbles: true, composed: true }));
      return;
    }
    const seed = chosenSeed(event.detail);
    if (seed === undefined) return;
    this.dispatchEvent(new CustomEvent('section-seed', { detail: { sectionId: this.sectionId, seed }, bubbles: true, composed: true }));
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has('seed') || changed.has('mode') || changed.has('look')) applySectionTheme(this, this.seed, this.mode, this.look);
    this.watchInside();
    this.watchWave();
    this.fitNumber();
    // The number's area is always there and the wave fills its width: a wave that goes and comes back
    // (another hero, a battery that appears) still gets the right width.
    const main = this.shadowRoot?.querySelector<HTMLElement>('.main');
    if (!main || typeof ResizeObserver === 'undefined') return;
    // where own CSS draws the number too: how low it stands beside boxes that are higher, and how wide its own wave is
    const [grid, wave] = ['.grid', '.outer > svg'].map((which) => (this.free ? this.shadowRoot!.querySelector<HTMLElement>(which) : null)) as [HTMLElement | null, HTMLElement | null];
    const watched = [main, grid, wave].filter((element) => element !== null);
    // a hero that has nothing to show draws another area, so the one that is watched can be gone
    if (this.resize && watched.length === this.watched.length && watched.every((element, at) => element === this.watched[at])) return;
    const { style } = main.closest('section')!;
    this.resize?.disconnect();
    if (!grid) style.removeProperty('--_rise');
    this.resize = new ResizeObserver((entries) => {
      const width = Math.round(entries.find(({ target }) => target === (wave ?? main))?.contentRect.width ?? 0);
      if (width > 0 && width !== this.width) this.width = width;
      if (grid) style.setProperty('--_rise', pixels(main.offsetTop - grid.offsetTop));
      this.fitNumber();
    });
    for (const element of watched) this.resize.observe(element);
    this.watched = watched;
  }

  /** How much smaller the number that own CSS draws has to be to end before the boxes beside it, and in the hero. */
  private fitNumber(): void {
    const [outer, number] = ['.outer', '.outer > .number'].map((which) => this.shadowRoot!.querySelector<HTMLElement>(which));
    if (!outer || !number) return;
    number.style.removeProperty('--_fit');
    const letters = document.createRange();
    letters.selectNodeContents(number);
    const { left, right, top, width, height } = letters.getBoundingClientRect();
    // a line is higher than its letters are: what lies under those is not beside them
    const beside = [...this.shadowRoot!.querySelectorAll('.held .stat')].map((box) => box.getBoundingClientRect())
      .filter((box) => box.left > left && box.top < top + (3 / 4) * height && box.bottom > top + height / 4);
    const end = Math.min(outer.getBoundingClientRect().right, ...beside.map((box) => box.left)) - NUMBER_GAP;
    if (right > end && end > left) number.style.setProperty('--_fit', `${(end - left) / width}`);
  }

  private wave(progress: number, part = 'hero-line') {
    const width = this.width;
    const end = (width * progress) / 100;
    const mid = WAVE_HEIGHT / 2;
    return html`<svg part=${part} viewBox="0 0 ${width} ${WAVE_HEIGHT}" aria-hidden="true">
      <defs><clipPath id="clip"><rect x="0" y="-10" width=${end} height=${WAVE_HEIGHT * 2}></rect></clipPath></defs>
      <g clip-path="url(#clip)"><g class="wave"><path class="active" d=${wavePath(end, WAVE_LENGTH, WAVE_AMPLITUDE, mid)}></path></g></g>
      <path class="flat" d="M0 ${mid} L${end} ${mid}"></path>
      <path class="rest" d="M${Math.min(width, end + WAVE_GAP)} ${mid} L${width} ${mid}"></path>
    </svg>`;
  }

  private openSettings(): void {
    this.dispatchEvent(new CustomEvent('open-hero', { detail: { sectionId: this.sectionId }, bubbles: true, composed: true }));
  }

  /** The focus goes to the menu button, where a moved hero is moved further. */
  focusMenu(): void {
    this.shadowRoot?.querySelector<MhSectionMenu>('mh-section-menu')?.focus();
  }

  private openMenu(): void {
    this.shadowRoot?.querySelector<MhSectionMenu>('mh-section-menu')?.toggle(true);
  }

  /** The head; `title` is what stands there, `name` what everything in it is named after. */
  private renderTitle(title: string, icon: string, name = title) {
    const { ctx } = this;
    const colours = colourGroups(name, this.seed, this.baseSeed, ctx.t);
    const charts = heroChartsOf(this.hero, this.sources);
    const chartGroup = charts.length === 0 ? [] : [{ kind: 'items' as const, id: 'chart', title: ctx.t('chart.hero.group'), items: [
      { id: 'none', label: ctx.t('chart.hero.none'), checked: this.chart === null || !charts.includes(this.chart) },
      ...charts.map((chart) => ({ id: chart, label: ctx.t(chart === 'battery' ? 'chart.hero.battery' : chart === 'solar' ? 'chart.hero.solar' : 'chart.hero.solarUse'), checked: this.chart === chart })),
    ] }];
    const groups = this.editing ? [...sectionMenuGroups('hero', this.place, ctx.t), ...chartGroup, ...colours] : [...chartGroup, ...colours];
    return html`<div class="head">${this.editing ? html`<button class="grip hit" data-grip aria-label=${ctx.t('edit.grip', { name })} @click=${() => this.openMenu()}><mh-icon name="drag_indicator"></mh-icon></button>` : nothing}<mh-icon name=${icon} filled></mh-icon><h2 id="hero-title"><span class="title" part="hero-title">${title}</span></h2>${ctx.status().canArrange === false || this.fixed || this.sizing ? nothing : html`<mh-section-menu
        label=${name} .t=${ctx.t} .groups=${groups}
        @select=${(e: CustomEvent<{ group: string; id: string }>) => this.onSelect(e)}
        @toggle=${(e: CustomEvent<{ open: boolean }>) => { e.stopPropagation(); this.menuOpen = e.detail.open; }}></mh-section-menu>`}</div>`;
  }

  /** What own CSS draws: the name with its icon, the number, the line of words under it and that of the progress. Nothing in it is touched or read out. */
  private renderInside(view: HeroView, drawn: (name: string) => string) {
    return html`<div class="outer" part=${drawn('hero-inside')} aria-hidden="true">
      <div class="backdrop" part=${drawn('hero-backdrop')}></div>
      <div class="sized"><div class="name" part=${drawn('hero-title')}><mh-icon name=${view.icon} filled></mh-icon><span class="title">${view.title}</span></div></div>
      ${this.renderNumber(view, drawn)}
      ${view.line ? html`<p class="line">${view.line}</p>` : nothing}
      ${view.progress !== null ? this.wave(view.progress, drawn('hero-line')) : nothing}
    </div>`;
  }

  private renderNumber({ number }: HeroView, named: (name: string) => string) {
    return html`<p class="number ${number.word ? 'long' : ''}" part=${named('hero-number')}>${number.text}${number.unit ? html`<span class="unit" part=${named('hero-unit')}>${number.unit}</span>` : nothing}</p>`;
  }

  /** Up to four boxes: a button for each of a device, but not while editing. */
  private renderStats({ stats }: HeroView, named: (name: string) => string, open: (deviceId: string) => void, copy = false) {
    const words = stats.filter((stat) => stat.word).length;
    const labels = stats.some((stat) => hasLongWord(stat.label)) ? 'labels' : stats.some((stat) => hasLongWord(stat.label, 9)) ? 'label' : '';
    return html`<div class="stats ${words > 1 ? 'words' : words === 1 ? 'word' : ''} ${labels}" ?inert=${copy} aria-hidden=${copy ? 'true' : nothing}>${stats.map((stat) => {
      const inner = html`<mh-icon name=${stat.icon}></mh-icon><b>${stat.value}</b><span>${stat.label}</span>`;
      const deviceId = stat.deviceId;
      const kind = `stat ${stat.word ? 'long' : ''}`;
      return deviceId && !this.editing ? html`<button class=${kind} part=${named('hero-stat')} @click=${() => open(deviceId)}>${inner}</button>` : html`<div class=${kind} part=${named('hero-stat')}>${inner}</div>`;
    })}</div>`;
  }

  override render() {
    const { ctx, editing, free } = this;
    if (!this.hero) {
      const title = ctx.t('hero.title');
      return html`<section aria-labelledby="hero-title">${this.renderTitle(title, 'battery_5_bar')}
        <button class="main" aria-label=${ctx.t('edit.hero.open', { name: title })} @click=${() => this.openSettings()}><p class="none">${ctx.t('hero.empty')}</p></button>
      </section>`;
    }
    const view = filledHero(this.texts, this.hero, ctx);
    // the button has a name of its own, so a line of the owner is told as what describes it
    const lineId = this.hero.lineText && view.line ? 'hero-line' : nothing;
    // while tiles are made wider or narrower the hero only stands there: it opens nothing and the keyboard passes it
    const still = this.sizing;
    const open = (deviceId: string) => { if (!editing && !still) ctx.actions.openDevice(deviceId); };
    const states = this.seed === null ? [] : ['own-colour'];
    const plain = (name: string): string => name;
    // a rule cannot say what a part is in, so each says itself of what hero it is
    const drawn = (name: string): string => [name, ...states, FREE_STATE].join(' ');
    return html`<section class=${free ? 'free' : nothing} part=${['hero', ...states].join(' ')} aria-labelledby="hero-title">
      ${free ? this.renderInside(view, drawn) : nothing}
      ${this.renderTitle(view.title, view.icon, view.plainTitle)}
      <div class="grid" ?inert=${still} @click=${() => { if (editing) this.openSettings(); }}>
        <button class="main" aria-label=${editing ? ctx.t('edit.hero.open', { name: view.plainTitle }) : ctx.t('hero.more', { name: view.plainTitle, value: joinValue(view.number) })} aria-describedby=${lineId} @click=${() => open(view.primaryDeviceId)}>
          ${this.renderNumber(view, plain)}
          ${view.line ? html`<p class="line" id=${lineId}>${view.line}</p>` : nothing}
          ${view.progress === null ? nothing : free ? html`<svg part="hero-line" aria-hidden="true"></svg>` : this.wave(view.progress)}
        </button>
        ${view.stats.length === 0 ? nothing : free
          ? html`<div class="place">${this.renderStats(view, plain, open, true)}<div class="held">${this.renderStats(view, drawn, open)}</div></div>`
          : this.renderStats(view, plain, open)}
      </div>
      ${this.chart && heroChartsOf(this.hero, this.sources).includes(this.chart) ? html`<mh-hero-chart exportparts=${CHART_PARTS} .ctx=${ctx} .hero=${this.hero} chart=${this.chart} .sources=${this.sources} ?readable=${!editing && !still} ?inert=${still}></mh-hero-chart>` : nothing}
    </section>`;
  }
}

if (!customElements.get('mh-hero')) customElements.define('mh-hero', MhHero);

declare global {
  interface HTMLElementTagNameMap { 'mh-hero': MhHero }
}
