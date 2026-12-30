import { limitNotes } from '../../smart/past';
import { LitElement, css, html, nothing, svg, type PropertyValues } from 'lit';
import { heroDeviceIds } from '../../dashboard/hero';
import type { CapRef, HeroSpec } from '../../dashboard/types';
import type { FoundFile } from '../../files/resolve';
import { dayText, timeText } from '../../i18n/format';
import { alarmKind } from '../../recognition/recognize';
import { FREE_STATE } from '../../theme/css/parts';
import { applyTokens } from '../../theme/engine';
import { rustigExpressive } from '../../theme/rustig-expressive';
import type { Mode } from '../../theme/types';
import { slideAt, slidesOf, type FramePhoto, type Slide } from '../../wall/frame';
import { defaultWall, emptyWallHub, type FrameSettings, type WallHub, type WallSettings } from '../../wall/settings';
import { RUSTIG_STYLE, applySectionTheme } from '../apply-theme';
import type { Style } from '../../theme/styles';
import type { UiContext } from '../app/context';
import type { IconName } from '../icons/icons';
import { signSet } from '../icons/sign-set';
import { canBeDark, coloursOn, glowBehind, greyOnPhoto, lettersOn, lettersTogether, lightOf, onAlmostBlack, shadeBehind, styleOnAlmostBlack, type Letters, type Spot } from '../model/backdrop-view';
import { REST_STEP, fadeOf, focusBeside, restUnit, roomForText } from '../model/frame-layout';
import type { Size } from '../model/photo-math';
import { heroReadsReal } from '../model/reads-real';
import { attention, shiftAt, temperature, type AttentionItem } from '../model/rest-view';
import { FilledTexts, filledHero, heroUses } from '../parts/filled-text';
import { outerLayerStyles } from '../parts/outer-layer';
import { keptLetters, safeLetters, sharedStyles } from '../parts/shared-styles';
import type { FramedPhoto, FramedSlide } from '../parts/photo-frame';
import { pixels } from '../pixels';
import '../parts/icon';
import '../parts/photo-frame';
import '../parts/wall-message';
import '../parts/wall-camera';
import type { ShownMessage } from '../../wall/message';
import type { ShownCamera } from '../../wall/camera';
import type { ReadSource, ReadState } from '../../widgets/live-reads';
import { formatDegrees, weatherIconName, weatherState, type Weather } from '../../widgets/weather';
import type { CareOptions } from '../../widgets/care';

/** Weather older than this is not on the rest screen: it would be read as now from across the room. */
export const REST_WEATHER_MS = 3 * 3_600_000;

/** The wave of the battery, in the units of the rest screen; its line has round ends. */
const WAVE = { height: 44, stroke: 14, length: 96, amplitude: 10, gap: 12, width: 1152 };
const END = WAVE.stroke / 2;

/** The wave from its left end to x, or '' when there is no room for it. */
function wavePath(x: number): string {
  const mid = WAVE.height / 2;
  const y = (at: number): string => (mid + WAVE.amplitude * Math.sin((at / WAVE.length) * Math.PI * 2)).toFixed(2);
  if (x <= END) return '';
  let d = `M${END} ${y(END)}`;
  for (let at = END + 2; at < x; at += 2) d += ` L${at} ${y(at)}`;
  return `${d} L${x} ${y(x)}`;
}

/** The name and what is the matter apart, so that a long name is cut and not the alarm. */
const itemText = (item: AttentionItem) => html`<span class="text">${item.name ? html`<span class="name"><span class="cut">${item.name}</span>${item.dot ? ' ·' : nothing}</span> ` : nothing}<span class="what">${item.what}</span></span>`;

/** What a part is called where it stands; nothing where own CSS has no say. */
type Named = (name: string) => string | typeof nothing;

/** An album as this tablet shows it, instead of the plain rest screen. `name`: '' when it has none, and then none is shown. `pairs`: two photos across the screen may stand beside each other. */
export interface RestFrame { name: string; photos: readonly FramePhoto[]; seed: string; settings: FrameSettings; pairs: boolean }
/** What is shown of it now: `next` and `until` for what is fetched ahead, `alone` when there is nothing to change to. */
interface Shown { slide: FramedSlide; next: FramedSlide | null; until: number; place: string; alone: boolean }

/** The white letters on a photo. */
const FRAME_FG = rustigExpressive.system['frame-fg']!;
/**
 * What the letters of a corner are now, on which photos, and whether that was `sure`: not for as long as nobody said how
 * light one of them is. `before`: what they were on the photos before those. And how strong the shade or the light behind
 * them is.
 */
interface Chosen { on: string; sure: boolean; letters: Letters; before: Letters; shade: number; glow: number }
/** A slide as the letters of a corner lie on it. `whole`: no black shows beside its photos there. `box`: where those photos are while nothing is moved. */
interface Beneath { slide: FramedSlide; spots: readonly Spot[]; whole: boolean; box: DOMRect }
/** A corner with what lies under its letters, the newest slide last, how far the furthest of them is, and where they end on the side of the corner beside it. */
interface Corner { name: string; element: HTMLElement; place: DOMRect; beneath: readonly Beneath[]; far: number; edge: number }

/** So many times as wide as it is high is what lies behind the letters of a corner. */
const WIDE = Number(rustigExpressive.system['frame-shade-wide']);

/**
 * Where the letters of a corner are, line by line, also where they stick out of it, and without what is cut off of them; as
 * large as the corner while it has none.
 */
function lettersIn(corner: HTMLElement, place: DOMRect): DOMRect[] {
  const range = document.createRange();
  const lines = [...corner.children].flatMap((line) => {
    range.selectNodeContents(line);
    const letters = range.getBoundingClientRect();
    const [left, top] = [Math.max(place.left, letters.left), Math.max(place.top, letters.top)];
    const right = line.classList.contains('cut') ? Math.min(place.right, letters.right) : letters.right;
    const [width, height] = [right - left, Math.min(place.bottom, letters.bottom) - top];
    return width > 0 && height > 0 ? [new DOMRect(left, top, width, height)] : [];
  });
  return lines.length > 0 ? lines : [place];
}

/**
 * How far the furthest letter of a corner is from the corner of the screen, sideways. What is up or down counts for as much
 * more as the shade is wider than high: on one round of it everything is as far.
 */
const furthest = (lines: readonly DOMRect[], place: DOMRect, side: { right: boolean; top: boolean }): number => lines.reduce((most, letters) => Math.max(most, Math.hypot(
  side.right ? place.right - letters.left : letters.right - place.left,
  (side.top ? letters.bottom - place.top : place.bottom - letters.top) * WIDE,
)), 0);

/** How large a photo is, 0 when that is not known. */
const sizeOf = ({ info: { width = 0, height = 0 } }: FoundFile): Size => ({ width, height });

/** The app works these out anew each time; the same again is no change. */
const differs = (a: unknown, b: unknown): boolean => JSON.stringify(a) !== JSON.stringify(b);

/**
 * The rest screen of a wall tablet: over everything while nobody touches it. By day the time,
 * two temperatures, what needs attention and the battery; at night only a faint clock, and alarms that matter. It only
 * draws: what wakes it is decided elsewhere. Nothing in it moves by itself.
 *
 * With an album it is a photo frame by day: a photo over all of it and the rest small in the corners. Each corner chooses its
 * letters by the photo under it: dark ones or white ones, for which that photo changes least, on a light or a shade that is as
 * strong as that place of that photo asks and goes out softly from the corner of the screen. During a red alarm the photo stands
 * still and almost black under the plain picture, in the dark values of the theme. Own CSS has no say in either.
 *
 * Own CSS can draw what lies under it, and the time, the day, the weather and the hero; at night only the clock. What needs
 * attention, a message and a camera lie over that, and so does a hero that says a real state. All of the plain picture is
 * still there, unseen: it alone says where what lies over it stands.
 */
export class MhRestScreen extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    hero: { attribute: false },
    heroSeed: { attribute: false },
    mode: { type: String },
    look: { attribute: false },
    battery: { attribute: false, hasChanged: differs },
    wall: { attribute: false },
    hub: { attribute: false, hasChanged: differs },
    care: { attribute: false, hasChanged: differs },
    now: { attribute: false },
    message: { attribute: false },
    camera: { attribute: false },
    cameraLive: { attribute: false },
    frame: { attribute: false, hasChanged: differs },
    baseSeed: { attribute: false },
    night: { type: Boolean },
    away: { type: Boolean },
    leaving: { type: Boolean, reflect: true },
  };

  declare ctx: UiContext;
  /** The hero of the dashboard this device starts with. */
  declare hero: HeroSpec | null;
  declare heroSeed: string | null;
  declare mode: Mode;
  declare look: Style;
  /** The state of charge of the large battery, to tell that it is almost empty. */
  declare battery: CapRef | null;
  declare wall: WallSettings;
  declare hub: WallHub;
  /** What the maintenance widget of the house counts; null: the house has none. */
  declare care: Required<CareOptions> | null;
  declare now: Date;
  /** A message from a flow on the hub, that stands here instead of over the dashboard. */
  declare message: ShownMessage | null;
  /** A camera from a flow on the hub, that stands here instead of over the dashboard. */
  declare camera: ShownCamera | null;
  /** Whether the picture of that camera is live. */
  declare cameraLive: boolean;
  /** The album that is shown by day; null, or without one photo that is there: the plain picture. */
  declare frame: RestFrame | null;
  /** The base colour of the page, for the values of the theme in the dark. */
  declare baseSeed: string;
  declare night: boolean;
  /** The hub does not answer. */
  declare away: boolean;
  /** It was touched: it is there until the finger is lifted, but not to be seen. */
  declare leaving: boolean;
  private listening: (() => void)[] = [];
  /** What was told of the battery and the tanks; it stays until it is well past its limit. */
  private told: ReadonlySet<string> = new Set();
  private wide = WAVE.width;
  private resize: ResizeObserver | null = null;
  private watched: Element | null = null;
  /** The name and the line of the hero, which is not there at night. */
  private readonly texts = new FilledTexts(this, { ctx: () => this.ctx, uses: () => (this.hero && !this.night ? Object.values(heroUses(this.hero, this.ctx)) : []), clock: false });

  constructor() {
    super();
    this.hero = null;
    this.heroSeed = null;
    this.mode = 'light';
    this.look = RUSTIG_STYLE;
    this.battery = null;
    this.wall = defaultWall();
    this.hub = emptyWallHub();
    this.care = null;
    this.now = new Date();
    this.message = null;
    this.camera = null;
    this.cameraLive = true;
    this.frame = null;
    this.baseSeed = rustigExpressive.color.defaultSeed;
    this.night = false;
    this.away = false;
    this.leaving = false;
  }

  static override styles = [sharedStyles, outerLayerStyles, css`
    :host { position: fixed; inset: 0; z-index: var(--layer-rest); display: block; touch-action: none; user-select: none; -webkit-user-select: none; --_u: var(--rest-unit); --_clock: var(--rest-clock); }
    @media (orientation: portrait) { :host { --_u: var(--rest-unit-portrait); --_clock: var(--rest-clock-portrait); } }
    /* on a layer of its own, also once it stands still: so it is drawn alike whatever lies unseen on the page, and coming and going it is not drawn anew */
    .screen { will-change: opacity; position: absolute; inset: 0; overflow: hidden; background: var(--rest-bg); color: var(--rest-fg); animation: show var(--motion-effects); transition: opacity var(--motion-effects); }
    :host([leaving]) .screen { opacity: 0; }
    @keyframes show { from { opacity: 0; } }
    .wake { all: unset; position: absolute; inset: 0; cursor: none; }
    /* the picture lies over the button that wakes (it comes later), so that a message on it can be touched itself; every other touch is caught all the same */
    .screen { cursor: none; }
    .attention.message { flex-wrap: wrap; }
    .wake:focus-visible { outline: none; }
    .picture {
      position: absolute; display: flex; flex-direction: column; transform: translate(calc(var(--_x) * var(--rest-shift)), calc(var(--_y) * var(--rest-shift)));
      --_top: max(calc(var(--_u) * var(--rest-pad-top)), env(safe-area-inset-top)); --_bottom: max(calc(var(--_u) * var(--rest-pad-bottom)), env(safe-area-inset-bottom));
      --_left: max(calc(var(--_u) * var(--rest-pad-x)), env(safe-area-inset-left)); --_right: max(calc(var(--_u) * var(--rest-pad-x)), env(safe-area-inset-right));
      inset: var(--_top) var(--_right) var(--_bottom) var(--_left);
    }
    .top { display: flex; justify-content: space-between; align-items: flex-start; gap: calc(var(--_u) * var(--rest-gap) * 2); }
    .clock, .number { font-family: var(--font-display, inherit); }
    .pill, .faint { ${keptLetters} }
    /* a hero that says whether something is open or locked does so in letters of the app too */
    :host([kept-letter]) :is(.number, .line, .title, .stat b) { ${safeLetters} }
    .clock { font-size: calc(var(--_u) * var(--_clock)); line-height: var(--rest-clock-line); font-weight: var(--weight-strong); letter-spacing: var(--rest-tracking); font-variant-numeric: tabular-nums; white-space: nowrap; margin-left: calc(var(--_u) * var(--rest-clock-inset)); }
    .date { margin-top: calc(var(--_u) * var(--rest-gap) * 1.6); font-size: calc(var(--_u) * var(--rest-date)); line-height: var(--type-title-line); font-weight: var(--weight-medium); color: var(--rest-fg-muted); }
    .weather { display: flex; align-items: center; gap: calc(var(--_u) * var(--rest-gap)); margin-top: calc(var(--_u) * var(--rest-gap)); font-size: calc(var(--_u) * var(--rest-date)); line-height: var(--type-title-line);
      font-weight: var(--weight-medium); color: var(--rest-fg-muted); --icon-size: calc(var(--_u) * var(--rest-date) * 1.2); }
    .weather mh-icon { color: var(--rest-accent); }
    .stale .weather mh-icon { color: var(--rest-fg-muted); }
    .temps { display: grid; gap: calc(var(--_u) * var(--rest-gap) * 2); padding-top: calc(var(--_u) * var(--rest-gap)); }
    .temp, .stat { display: flex; align-items: center; gap: calc(var(--_u) * var(--rest-gap)); --icon-size: calc(var(--_u) * var(--rest-icon)); }
    .temp > mh-icon { color: var(--rest-fg-muted); }
    .temp b, .stat b { display: block; line-height: var(--type-value-line); font-weight: var(--weight-strong); letter-spacing: var(--tracking-display); white-space: nowrap; }
    .stat > div { min-width: 0; }
    .stat.long b { font-size: max(var(--type-label-s-size), calc(var(--_u) * var(--rest-line))); white-space: normal; }
    .stat.long b, .stat span, .line, .title, .number.long { overflow: hidden; overflow-wrap: anywhere; hyphens: auto; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
    .temp b { font-size: calc(var(--_u) * var(--rest-temp)); }
    .stat b { font-size: calc(var(--_u) * var(--rest-stat)); }
    .temp span, .stat span { display: block; font-size: max(var(--type-label-s-size), calc(var(--_u) * var(--rest-label))); line-height: var(--type-label-s-line); color: var(--rest-fg-muted); overflow-wrap: anywhere; hyphens: auto; }
    .attention { flex: 1; min-height: 0; display: flex; align-items: center; align-content: center; gap: calc(var(--_u) * var(--rest-gap)); padding: calc(var(--_u) * var(--rest-gap)) 0; }
    .pill {
      display: inline-flex; align-items: center; gap: calc(var(--_u) * var(--rest-gap) * .8); min-width: 0; max-width: 100%; min-height: calc(var(--_u) * var(--rest-pill)); padding: 0 calc(var(--_u) * var(--rest-gap) * 1.6) 0 calc(var(--_u) * var(--rest-gap) * 1.2);
      border-radius: calc(var(--_u) * var(--rest-pill) / 2); font-size: max(var(--type-label-s-size), calc(var(--_u) * var(--rest-pill-text))); line-height: var(--type-title-line); font-weight: var(--weight-strong);
      background: var(--rest-warn-bg); color: var(--rest-warn-fg); --icon-size: calc(var(--_u) * var(--rest-pill-text) * 1.3);
    }
    /* name and what is the matter beside each other when they fit, otherwise under each other; a long name is cut */
    .text { display: flex; flex-wrap: wrap; column-gap: calc(var(--_u) * var(--rest-gap) * .4); min-width: 0; }
    .name { display: flex; min-width: 0; max-width: 100%; white-space: pre; }
    .cut { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    .what { min-width: 0; max-width: 100%; overflow: hidden; overflow-wrap: anywhere; hyphens: auto; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
    .pill.alarm { background: var(--rest-alarm-bg) !important; color: var(--rest-alarm-fg) !important; text-shadow: none !important; }
    .pill.more { flex: none; background: none; color: var(--rest-fg-muted); padding: 0; }
    .number.long { font-size: calc(var(--_u) * var(--rest-unit-text)); line-height: var(--type-value-line); letter-spacing: var(--tracking-display); white-space: normal; }
    .title { margin-bottom: calc(var(--_u) * var(--rest-gap)); font-size: calc(var(--_u) * var(--rest-line)); line-height: var(--type-title-line); font-weight: var(--weight-medium); color: var(--rest-fg-muted); overflow-wrap: anywhere; }
    .values { display: flex; flex-wrap: wrap; align-items: flex-end; gap: calc(var(--_u) * var(--rest-gap)) calc(var(--_u) * var(--rest-gap) * 1.75); margin-bottom: calc(var(--_u) * var(--rest-gap)); }
    .number { font-size: calc(var(--_u) * var(--rest-number)); line-height: var(--rest-number-line); font-weight: var(--weight-strong); letter-spacing: var(--rest-tracking); color: var(--rest-accent); white-space: nowrap; }
    .unit { margin-left: calc(var(--_u) * var(--rest-gap) * .4); font-size: calc(var(--_u) * var(--rest-unit-text)); font-weight: var(--weight-medium); letter-spacing: 0; }
    .line { max-width: calc(var(--_u) * var(--rest-line-width)); font-size: max(var(--type-label-s-size), calc(var(--_u) * var(--rest-line))); line-height: var(--type-title-line); color: var(--rest-fg-muted); }
    .stats { margin-left: auto; display: flex; flex-wrap: wrap; gap: calc(var(--_u) * var(--rest-gap)) calc(var(--_u) * var(--rest-gap) * 2.5); }
    .stat { max-width: calc(var(--_u) * var(--rest-stat-width)); }
    .stat > mh-icon { color: var(--rest-accent); flex: none; }
    .wave { display: block; width: 100%; height: calc(var(--_u) * var(--rest-wave-height)); overflow: visible; }
    path { fill: none; stroke-linecap: round; stroke-width: var(--rest-wave-stroke); }
    .active { stroke: var(--rest-accent); }
    .rest { stroke: var(--rest-wave-track); }
    .stale .number, .stale .temp b, .stale .stat b, .stale .stat > mh-icon { color: var(--rest-fg-muted); font-weight: var(--weight-medium); }
    .stale .active { stroke: var(--rest-stale-wave); }
    @media (orientation: portrait) {
      .attention { flex-wrap: wrap; }
      .top { flex-direction: column; gap: calc(var(--_u) * var(--rest-gap) * 3.5); }
      .temps { display: flex; gap: calc(var(--_u) * var(--rest-gap) * 4.5); padding: 0; }
      .stats { width: 100%; margin: calc(var(--_u) * var(--rest-gap)) 0; }
    }
    .screen.night { background: var(--rest-night-bg); color: var(--rest-night-fg); forced-color-adjust: none; }
    .night .picture { inset: 0; align-items: center; justify-content: center; gap: calc(var(--_u) * var(--rest-gap) * 2); transform: translate(calc(var(--_x) * var(--rest-night-shift-x)), calc(var(--_y) * var(--rest-night-shift-y))); }
    .night .clock { margin: 0; font-size: calc(var(--_u) * var(--rest-night-clock)); font-weight: var(--weight-regular); letter-spacing: var(--tracking-display); }
    /* what own CSS draws: a backdrop over all of the screen, and an inside as large, with the room at the edges in it */
    .screen.free { isolation: isolate; }
    .free:not(.night) > .picture { inset: 0; padding: var(--_top) var(--_right) var(--_bottom) var(--_left); }
    .free > .picture > :is(.top, .kept, .clock) { visibility: hidden; }
    .free > .picture > :is(.attention, .front, .hero) { z-index: var(--layer-box-controls); }
    /* without more own CSS everything in it stands where the plain picture has it: under the day the hero, at the bottom */
    .picture > .outer { padding: inherit; grid-template: auto auto auto minmax(0, 1fr) auto / auto minmax(0, 1fr) auto; column-gap: calc(var(--_u) * var(--rest-gap)); }
    .outer > .clock { grid-area: 1 / 1; }
    .outer > .date { grid-area: 2 / 1; }
    .outer > .weather { grid-area: 3 / 1; }
    .outer > .temps { grid-area: 1 / -2 / span 4 / -1; align-self: start; }
    .outer > .hero { grid-area: 5 / 1 / auto / -1; }
    @media (orientation: portrait) {
      .picture > .outer { grid-template: auto auto auto auto minmax(0, 1fr) auto / auto minmax(0, 1fr); column-gap: 0; }
      .outer > .temps { grid-area: 4 / 1 / auto / -1; justify-self: start; margin-top: calc(var(--_u) * var(--rest-gap) * 3.5); }
      .outer > .hero { grid-area: 6 / 1 / auto / -1; }
    }
    .night .outer { grid-template: auto / auto; place-content: center; justify-items: center; }
    .night .outer.above { grid-template-rows: auto var(--_below, 0px); row-gap: calc(var(--_u) * var(--rest-gap) * 2); }
    .front { align-self: stretch; display: flex; flex-direction: column; align-items: center; gap: inherit; }
    .front.bare { display: contents; }
    /* an alarm keeps the ground its letters are made for, whatever is drawn under it */
    .screen { --_ground: var(--rest-bg); }
    .screen.night { --_ground: var(--rest-night-bg); }
    .free :is(.faint, .pill.more) { background: var(--_ground); box-shadow: 0 0 0 calc(var(--_u) * var(--rest-gap) * .5) var(--_ground); border-radius: calc(var(--_u) * var(--rest-pill) / 2); }
    /* over a photo: small in the corners, by the rules above, in the one of two colours that was measured */
    .framed { background: var(--frame-bg); }
    .framed .picture { gap: calc(var(--_u) * var(--rest-gap)); }
    .edge { display: flex; justify-content: space-between; align-items: flex-start; gap: calc(var(--_u) * var(--rest-gap) * 2); }
    .said ~ .edge { align-items: flex-end; }
    .said { flex: 1; min-height: 0; display: grid; align-content: center; justify-items: center; }
    .framed :is(.clock, .date, .weather, .weather mh-icon, .title, .number) { color: var(--frame-fg); }
    .framed :is(.dark, .dark :is(.clock, .date, .weather, .weather mh-icon, .title, .number)) { color: var(--frame-fg-dark); }
    .framed.stale :is(.weather, .weather mh-icon, .number) { color: var(--_grey); }
    .framed.stale .dark :is(.weather, .weather mh-icon, .number) { color: var(--_grey-dark); }
    .corner {
      position: relative; min-width: 0; color: var(--frame-fg); --_shade: 0; --_glow: 0; --_far: 0px;
      --_fade: 0px; --_wide: calc(var(--_far) + var(--_fade)); --_high: calc(var(--_wide) / var(--frame-shade-wide));
    }
    .corner, .corner :is(.clock, .date, .weather, .weather mh-icon, .title, .number) { transition: color var(--frame-letters-turn); }
    /* a shade for white letters and a light for dark ones, out of the corner of the screen: whole as far as the furthest letter, and from there on as softly gone as a wave: no edge of it is seen */
    .corner::before, .corner::after {
      content: ''; position: absolute; left: calc(var(--_wide) * -1); bottom: calc(var(--_high) * -1); width: calc(var(--_wide) * 2); height: calc(var(--_high) * 2);
      background: radial-gradient(closest-side, var(--_tone) var(--_far), color-mix(in srgb, var(--_tone) 96.6%, transparent) calc(var(--_far) + var(--_fade) * .1), color-mix(in srgb, var(--_tone) 86.9%, transparent) calc(var(--_far) + var(--_fade) * .2),
        color-mix(in srgb, var(--_tone) 72.4%, transparent) calc(var(--_far) + var(--_fade) * .3), color-mix(in srgb, var(--_tone) 55.2%, transparent) calc(var(--_far) + var(--_fade) * .4), color-mix(in srgb, var(--_tone) 37.9%, transparent) calc(var(--_far) + var(--_fade) * .5),
        color-mix(in srgb, var(--_tone) 22.6%, transparent) calc(var(--_far) + var(--_fade) * .6), color-mix(in srgb, var(--_tone) 11%, transparent) calc(var(--_far) + var(--_fade) * .7), color-mix(in srgb, var(--_tone) 3.7%, transparent) calc(var(--_far) + var(--_fade) * .8),
        color-mix(in srgb, var(--_tone) .6%, transparent) calc(var(--_far) + var(--_fade) * .9), transparent);
      transition: opacity var(--frame-crossfade);
    }
    .corner::before { --_tone: var(--frame-shade); opacity: var(--_shade); }
    .corner::after { --_tone: var(--frame-glow); opacity: var(--_glow); }
    .corner::before { clip-path: var(--_off, none); }
    .corner::after { clip-path: var(--_on, none); }
    .place::before, .place::after { top: calc(var(--_high) * -1); bottom: auto; }
    .value::before, .value::after { left: auto; right: calc(var(--_wide) * -1); }
    /* no shade of one corner lies over what stands in another */
    .corner > *, .framed :is(.attention, .said) { position: relative; z-index: var(--layer-box-controls); }
    /* beside an upright photo, or on a slim one, no text is wider than the room there */
    .place, .now { max-width: var(--_column, none); }
    .value > .title { margin-left: auto; max-width: var(--_column, none); }
    .place { font-size: max(var(--type-label-s-size), calc(var(--_u) * var(--frame-name))); line-height: var(--type-title-line); font-weight: var(--weight-strong); }
    .place > .cut { display: block; white-space: nowrap; }
    .framed :is(.attention, .value) { flex: none; margin-left: auto; max-width: calc(var(--_u) * var(--frame-attention-width)); }
    .value { text-align: right; }
    .framed .clock { margin-left: calc(var(--_u) * var(--rest-clock-inset) * var(--frame-clock-scale)); font-size: calc(var(--_u) * var(--_clock) * var(--frame-clock-scale)); }
    .framed :is(.date, .weather) { margin-top: calc(var(--_u) * var(--rest-gap) * .75); font-size: max(var(--type-label-s-size), calc(var(--_u) * var(--frame-text))); --icon-size: calc(var(--_u) * var(--frame-text) * 1.2); }
    .framed .weather { flex-wrap: wrap; row-gap: calc(var(--_u) * var(--rest-gap) * .4); }
    .sky { display: flex; align-items: center; min-width: 0; gap: calc(var(--_u) * var(--rest-gap) * .65); }
    /* what the weather says goes on under itself, part by part, and within a part only when that alone is wider than the room */
    .part { display: inline-block; max-width: 100%; overflow-wrap: anywhere; }
    .inside { flex: none; display: flex; align-items: center; gap: calc(var(--_u) * var(--rest-gap) * .4); font-size: max(var(--type-label-s-size), calc(var(--_u) * var(--frame-name))); --icon-size: calc(var(--_u) * var(--frame-name) * 1.2); }
    .framed .title { margin-bottom: calc(var(--_u) * var(--rest-gap) * .5); font-size: max(var(--type-label-s-size), calc(var(--_u) * var(--frame-name))); }
    .framed .number { font-size: calc(var(--_u) * var(--rest-number) * var(--frame-number-scale)); }
    .framed .unit { font-size: calc(var(--_u) * var(--rest-unit-text) * var(--frame-number-scale)); }
    .framed .number.long { font-size: max(var(--type-label-s-size), calc(var(--_u) * var(--frame-text))); }
    .framed .attention { flex-flow: column nowrap; align-items: flex-end; padding: 0; }
    .framed .pill.more { position: relative; padding: 0 calc(var(--_u) * var(--rest-gap) * 1.2); background: var(--rest-bg); }
    /* that ground can be seen through: the page lies under it, as under the plain picture, and not the photo */
    .framed .pill.more::before { content: ''; position: absolute; inset: 0; z-index: var(--layer-page-backdrop); border-radius: inherit; background: var(--page-bg); }
    .faint { display: flex; align-items: center; gap: calc(var(--_u) * var(--rest-gap)); max-width: calc(var(--_u) * var(--rest-night-width)); color: var(--rest-night-alarm); font-size: calc(var(--_u) * var(--rest-night-text)); line-height: var(--type-title-line); font-weight: var(--weight-strong); --icon-size: calc(var(--_u) * var(--rest-night-text) * 1.2); }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    this.listen();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.deafen();
    this.hearWeather();
    this.resize?.disconnect();
    this.resize = null;
    this.watched = null;
  }

  override focus(options?: FocusOptions): void {
    this.shadowRoot?.querySelector<HTMLElement>('.wake')?.focus(options);
  }

  private deafen(): void {
    for (const stop of this.listening) stop();
    this.listening = [];
  }

  /** Hears of the weather of the hub, once for as long as the screen is there: a hub told anew is no reason to ask again. */
  private hearWeather(): void {
    const weather = this.isConnected ? this.ctx?.widgets?.weather ?? null : null;
    if (weather === this.weatherHeard?.source) return;
    this.weatherHeard?.stop();
    this.weatherHeard = weather ? { source: weather, stop: weather.listen((state) => { this.weather = state; this.requestUpdate(); }) } : null;
  }

  /** Hears of the devices it shows something of, and of those that can raise an alarm. */
  private listen(): void {
    this.deafen();
    if (!this.ctx || !this.isConnected) return;
    const { store } = this.ctx;
    const ids = new Set<string>([
      ...(this.hero ? heroDeviceIds(this.hero) : []),
      ...[this.battery, this.hub.inside, this.hub.outside].flatMap((ref) => (ref ? [ref.deviceId] : [])),
      ...Object.keys(this.hub.tanks),
      ...store.getDevices().filter((device) => Object.values(device.capabilities).some((cap) => alarmKind(cap.baseId) === 'danger')).map((device) => device.id),
    ]);
    const redraw = (): void => this.requestUpdate();
    this.hearWeather();
    this.listening = [
      store.subscribeStructure(() => {
        this.listen();
        redraw();
      }),
      ...[...ids].map((id) => store.subscribeDevice(id, redraw)),
      // the values past a limit of a tile, as the clock of the house colours them
      ...(this.ctx.smart ? [this.ctx.smart.subscribe(redraw)] : []),
      ...(this.frame ? this.listenForFrame(redraw) : []),
    ];
  }

  /** Hears of the photos of the house, of a tablet that is turned, and of letters that came in: those can be wider than the ones that stood there. */
  private listenForFrame(redraw: () => void): (() => void)[] {
    const { fonts } = this.ownerDocument;
    window.addEventListener('resize', redraw);
    fonts?.addEventListener('loadingdone', this.measure);
    const stop = this.ctx.files?.source.onChange(redraw);
    return [() => window.removeEventListener('resize', redraw), () => fonts?.removeEventListener('loadingdone', this.measure), ...(stop ? [stop] : [])];
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('ctx') || changed.has('hero') || changed.has('battery') || changed.has('hub') || changed.has('frame')) this.listen();
    const { ctx, hero } = this;
    this.toggleAttribute('kept-letter', ctx?.style?.ownLetters === true && hero !== null && heroReadsReal(hero, (id) => ctx.store.getDevice(id), true));
  }

  protected override updated(): void {
    const { x, y } = shiftAt(Math.floor(this.now.getTime() / 60_000));
    this.style.setProperty('--_x', String(x));
    this.style.setProperty('--_y', String(y));
    this.moved = { x, y };
    this.wear();
    this.wearHero();
    this.watchSize();
    this.measure();
  }

  /** Whether the photo stands still, almost black, under the plain picture. */
  private dimmed = false;
  /** The values the screen has of its own, over those of the page. */
  private worn: Record<string, string> | null = null;

  /** The dark values of the theme for as long as the photo is almost black. */
  private wear(): void {
    const { look, baseSeed, worn } = this;
    const screen = this.shadowRoot?.querySelector<HTMLElement>('.screen');
    const dark = this.dimmed ? onAlmostBlack(look, baseSeed) : null;
    // the page has them already
    const wanted = dark === null || (this.mode === 'dark' && dark === coloursOn(look, baseSeed, 'dark')) ? null : dark;
    if (!screen || wanted === worn) return;
    for (const name of Object.keys(worn ?? {})) screen.style.removeProperty(name);
    if (wanted) applyTokens(screen, wanted);
    this.worn = wanted;
  }

  /** What the colour of the hero was drawn with last. */
  private heroIn: readonly unknown[] = [];

  /** The hero in a colour of its own; on a photo that is almost black in what reads there. */
  private wearHero(): void {
    const { heroSeed, baseSeed, dimmed } = this;
    const mode = dimmed ? 'dark' : this.mode;
    const look = dimmed ? styleOnAlmostBlack(this.look, baseSeed, heroSeed) : this.look;
    const wanted = [heroSeed, mode, look];
    const other = wanted.some((one, at) => one !== this.heroIn[at]);
    this.heroIn = wanted;
    for (const hero of this.shadowRoot?.querySelectorAll<HTMLElement>('.hero') ?? []) {
      // a hero that comes back is drawn anew, without its colour
      if (!other && hero.dataset['seed'] !== undefined) continue;
      applySectionTheme(hero, heroSeed, mode, look);
      hero.dataset['seed'] = heroSeed ?? '';
    }
  }

  /** What each corner chose last. */
  private chosen = new Map<string, Chosen>();
  /** How far everything is moved on the screen now, in steps. */
  private moved = { x: 0, y: 0 };

  /** Which letters each corner has, and how strong what is behind them: as the worst place asks that lies there, of every photo that is seen. */
  private readonly measure = (): void => {
    const screen = this.shadowRoot?.querySelector<HTMLElement>('.screen');
    const elements = ['place', 'now', 'value'].flatMap((name) => {
      const element = this.shadowRoot?.querySelector<HTMLElement>(`.corner.${name}`);
      return element ? [{ name, element }] : [];
    });
    // one that comes back has its letters, and what lies behind them, before the browser has to know how it looks: nothing of it turns or grows once more
    for (const { name, element } of elements) this.dress(name, element);
    const [grey, darkGrey] = elements.length > 0 && this.away ? [greyOnPhoto(this.look, this.baseSeed), greyOnPhoto(this.look, this.baseSeed, 'dark')] : [null, null];
    for (const [name, value] of [['--_grey', grey], ['--_grey-dark', darkGrey], ['--_column', this.column()]] as const) {
      if (value) screen?.style.setProperty(name, value);
      else screen?.style.removeProperty(name);
    }
    if (elements.length === 0) {
      // the photo is still there under an alarm; at night it is not, and the next one comes out of the black
      if (!this.dimmed) this.chosen.clear();
      return;
    }
    const corners = elements.map(({ name, element }): Corner => {
      const place = element.getBoundingClientRect();
      const lines = lettersIn(element, place);
      const right = name === 'value';
      const edge = right ? Math.min(place.left, ...lines.map((line) => line.left)) : Math.max(place.right, ...lines.map((line) => line.right));
      return { name, element, place, beneath: this.beneath(lines), far: furthest(lines, place, { right, top: name === 'place' }), edge };
    });
    const unit = restUnit({ width: window.innerWidth, height: window.innerHeight });
    const wide = ({ far }: Corner): number => far + fadeOf(far, unit);
    /** How strong what lies behind these letters in a corner is, on the slide that is seen last or on every one. */
    const behind = ({ name, element, beneath }: Corner, all: boolean): { shade: number; glow: number } => {
      const spots = all ? beneath.flatMap((one) => one.spots) : beneath.at(-1)?.spots ?? [];
      const greys = element.querySelector('.weather, .number') !== null;
      return this.chosen.get(name)!.letters === 'dark' ? { shade: 0, glow: glowBehind(spots, greys ? darkGrey : null) } : { shade: shadeBehind(spots, (greys && grey) || FRAME_FG), glow: 0 };
    };
    const [now, value] = ['now', 'value'].map((name) => corners.find((one) => one.name === name));
    /** How much room there is from the side of a corner to the letters of the one beside it. */
    const room = (corner: Corner): number => (now && value && corner.name !== 'place' ? corner === now ? value.edge - now.place.left : value.place.right - now.edge : Infinity);
    this.choose(corners, (corner) => { const { shade, glow } = behind(corner, false); return shade + glow > 0 && wide(corner) > room(corner); });
    const unlike = now && value && this.chosen.get('now')!.letters !== this.chosen.get('value')!.letters;
    for (const corner of corners) {
      const { name, element, element: { style }, far } = corner;
      const own = this.chosen.get(name)!;
      const asked = behind(corner, false);
      // what the photo that goes asked for the other letters is nothing for these
      const { shade, glow } = own.letters === 'light' && own.before === 'light' ? behind(corner, true) : asked;
      this.chosen.set(name, { ...own, shade, glow });
      this.dress(name, element);
      // a shade under dark letters, or a light under white ones, is not what those were measured on; that of the photo that goes goes with it
      const most = unlike && asked.shade + asked.glow > 0 ? room(corner) : Infinity;
      const end = Math.max(far, Math.min(wide(corner), most));
      style.setProperty('--_far', pixels(far));
      style.setProperty('--_fade', pixels(end - far));
      if (glow > 0) style.setProperty('--_on', this.within(corner, end, most, true));
      if (end > most) style.setProperty('--_off', this.within(corner, end, most, false));
      else style.removeProperty('--_off');
    }
  };

  /** Gives a corner the letters that were chosen for it last, and what lies behind them. */
  private dress(name: string, { style, classList }: HTMLElement): void {
    const { letters, shade, glow } = this.chosen.get(name) ?? { letters: 'light', shade: 0, glow: 0 };
    classList.toggle('dark', letters === 'dark');
    style.setProperty('--_shade', String(shade));
    style.setProperty('--_glow', String(glow));
  }

  /**
   * What is to be cut off of what lies behind the letters of a corner, for it to go no further than so far. A light stays `on`
   * the photo they are on too: on the black beside it it is grey. The corner moves a little each minute, and the photo only
   * does so too when no other follows it.
   */
  private within({ name, place, beneath }: Corner, end: number, most: number, on: boolean): string {
    const right = name === 'value';
    const along = this.shadowRoot!.querySelector('mh-photo-frame')!.shift ?? { x: 0, y: 0 };
    const [x, y] = [(right ? place.right : place.left) - along.x * REST_STEP, (name === 'place' ? place.top : place.bottom) - along.y * REST_STEP];
    const { box } = beneath.at(-1)!;
    const beside = on ? [box.top - (y - end / WIDE), x + end - box.right, y + end / WIDE - box.bottom, box.left - (x - end)] : [0, 0, 0, 0];
    return `inset(${beside.map((cut, side) => pixels(Math.max(0, cut, side === (right ? 3 : 1) ? end - most : 0))).join(' ')})`;
  }

  /**
   * What lies under some lines of letters, of every slide that is seen: where they are now, and everywhere else they come
   * while it is shown. All of the picture moves a little each minute, and that is no reason to look otherwise.
   */
  private beneath(lines: readonly DOMRect[]): Beneath[] {
    const photos = this.shadowRoot!.querySelector('mh-photo-frame')!;
    const tenth = (at: number): number => Math.round(at * 10) / 10;
    const seen = lines.map(({ left, top, width, height }) =>
      photos.shown(new DOMRect(tenth(left - (this.moved.x + 1) * REST_STEP), tenth(top - (this.moved.y + 1) * REST_STEP), tenth(width + 2 * REST_STEP), tenth(height + 2 * REST_STEP))));
    return seen[0]!.map(({ slide }, at) => ({
      slide,
      whole: seen.every((slides) => slides[at]!.whole),
      box: seen.map((slides) => slides[at]!.box).find(({ width }) => width > 0) ?? new DOMRect(),
      spots: seen.flatMap((slides) => slides[at]!.spots.map(({ photo: { light }, area }) => ({ light: light ?? null, area }))),
    }));
  }

  /**
   * The letters of the corners on the photos that are seen last. They are chosen once for those, as soon as it was said of
   * each how light it is, and are white until then; a tablet that is turned draws them another way, and then they are chosen
   * anew. What stands there changes every minute, and that turns no letters: what lies behind them changes with it. Only dark
   * ones that come to lie partly beside a photo turn white, as nothing makes them read there. `reaches`: whether what lies
   * behind a corner at the bottom goes as far as the letters of the other one there: then both are given the same ones.
   */
  private choose(corners: readonly Corner[], reaches: (corner: Corner) => boolean): void {
    const slide = corners[0]!.beneath.at(-1)?.slide;
    const on = (slide?.photos ?? []).map(({ id, fit }) => `${id} ${fit}`).join();
    const sure = slide?.photos.every(({ light }) => light !== undefined) ?? false;
    const wholly = ({ beneath }: Corner): readonly Spot[] | null => { const last = beneath.at(-1); return sure && last?.whole ? last.spots : null; };
    const best = lettersTogether(corners.map(wholly));
    const stays = corners.filter((corner, at) => {
      const was = this.chosen.get(corner.name);
      if (was?.on === on && was.sure) {
        if (was.letters === 'dark' && !canBeDark(wholly(corner))) this.chosen.set(corner.name, { ...was, letters: 'light' });
        return true;
      }
      this.chosen.set(corner.name, { on, sure, letters: best[at]!, before: (was?.on === on ? was.before : was?.letters) ?? 'light', shade: 0, glow: 0 });
      return false;
    });
    const pair = corners.filter(({ name }) => name !== 'place');
    const old = pair.filter((corner) => stays.includes(corner));
    const [one, other] = pair.map(({ name }) => this.chosen.get(name)!.letters);
    if (pair.length < 2 || old.length === 2 || one === other || !pair.some(reaches)) return;
    const [a, b] = pair.map(wholly);
    // one that comes beside one that stands there goes along with it, unless it cannot
    const both = old[0] ? this.chosen.get(old[0].name)!.letters : lettersOn(a && b ? [...a, ...b] : null);
    if (both === 'dark' && !pair.every((corner) => canBeDark(wholly(corner)))) return;
    for (const { name } of pair) this.chosen.set(name, { ...this.chosen.get(name)!, letters: both });
  }

  /**
   * How wide the text in the corners can be to stay beside or on every photo of the album: the same for all of them, so
   * that nothing of it moves when another one comes. A photo that does not leave room for the clock is not one of them.
   */
  private column(): string | null {
    const clock = this.shadowRoot?.querySelector('.now > .clock');
    if (!clock || this.album.rooms.length === 0) return null;
    const range = document.createRange();
    range.selectNodeContents(clock);
    const least = range.getBoundingClientRect().width;
    const rooms = this.album.rooms.filter((room) => room >= least);
    return rooms.length > 0 ? pixels(Math.min(...rooms)) : null;
  }

  /** The photos of the album that are there, as this screen shows them together; the same until something of that changes. */
  private album: { of: readonly unknown[]; slides: Slide[]; count: number; rooms: number[] } = { of: [], slides: [], count: 0, rooms: [] };
  /** Every slide that is shown or comes next, so that it is given as the same one for as long as it is. */
  private given = new Map<string, FramedSlide>();
  /** From when the photo stands still, during a red alarm. */
  private still: number | null = null;
  /** So many photos further than the clock says. */
  private skip = 0;

  private slides(frame: RestFrame, files: NonNullable<UiContext['files']>, upright: boolean): { slides: Slide[]; count: number } {
    const size = { width: window.innerWidth, height: window.innerHeight };
    const of = [frame, files, files.version(), size.width, size.height];
    if (of.some((one, at) => one !== this.album.of[at])) {
      const photos = frame.photos.filter(({ file }) => files.find(file, 'photo') !== null);
      const slides = slidesOf(photos, { upright, pairs: frame.pairs });
      const across = new Set(photos.filter((photo) => photo.upright !== upright).map(({ file }) => file));
      const rooms = slides.flatMap((slide) => (slide.photos.every((file) => across.has(file)) ? roomForText(slide.photos.map((file) => sizeOf(files.find(file, 'photo')!)), size) ?? [] : []));
      this.album = { of, slides, count: photos.length, rooms };
    }
    return this.album;
  }

  /** What the frame shows now, or null: then it is the plain picture. A red alarm holds it, and after that comes the next one. */
  private shown(red: boolean): Shown | null {
    const { frame, ctx: { files, t } } = this;
    if (!frame || !files || this.night) return null;
    const upright = window.innerHeight >= window.innerWidth;
    const { slides, count } = this.slides(frame, files, upright);
    if (slides.length === 0) return null;
    const { every, order, name } = frame.settings;
    const now = this.now.getTime();
    const turn = (at: number): number => Math.floor(at / (every * 60_000));
    if (red) this.still ??= now;
    else if (this.still !== null) {
      this.skip += 1 - (turn(now) - turn(this.still));
      this.still = null;
    }
    const plan = slideAt(this.still ?? now, slides, { every, order, seed: frame.seed, skip: this.skip })!;
    const across = new Map(frame.photos.map((photo) => [photo.file, photo.upright !== upright]));
    const [slide, next] = [plan.now, plan.next].map((one) => one && this.slideOf(one, across));
    this.given = new Map([slide, next].flatMap((one) => (one ? [[one.key, one]] : [])));
    return { slide: slide!, next: next ?? null, until: plan.until, place: name && frame.name ? t('frame.place', { name: frame.name, n: plan.now.place, count }) : '', alone: slides.length === 1 };
  }

  /** A slide with where its photos are. One across the screen is seen whole, one along it fills it. */
  private slideOf({ photos: names }: Slide, across: ReadonlyMap<string, boolean>): FramedSlide {
    const files = names.map((name) => this.ctx.files!.find(name, 'photo')!);
    const focuses = files.map((file, at) => (names.length > 1 ? focusBeside(sizeOf(file), { width: window.innerWidth, height: window.innerHeight }, at > 0) : undefined));
    const key = names.map((name, at) => `${name} ${files[at]!.address('whole')} ${across.get(name)}`).join(' ');
    const known = this.given.get(key);
    if (known && !differs(known.photos.map(({ focus }) => focus), focuses)) return known;
    const given = [...this.given.values()].flatMap((slide) => slide.photos);
    const photos = names.map((name, at): FramedPhoto => {
      const [file, focus] = [files[at]!, focuses[at]];
      // the same photo from elsewhere, or put elsewhere, is as light as it was
      const { light } = given.find((photo) => photo.id === file.info.id) ?? {};
      return { id: file.info.id, src: file.address('whole'), ...sizeOf(file), fit: across.get(name) ? 'contain' : 'cover', ...(light === undefined ? {} : { light }), ...(focus ? { focus } : {}) };
    });
    for (const [at, photo] of photos.entries()) {
      void lightOf(files[at]!).then((light) => {
        // one that does not come again, as with the hub away, is no less known for it
        photo.light = light ?? photo.light ?? null;
        this.measure();
      });
    }
    return { key, photos };
  }

  /**
   * The wave is drawn in units: how many there are follows from the size it gets. At night there is none, and the clock that
   * own CSS draws stands over what is under the plain one: as high as that is.
   */
  private watchSize(): void {
    const own = this.shadowRoot?.querySelector('.hero:not(.kept) svg.wave, .front') ?? null;
    if (own === this.watched || typeof ResizeObserver === 'undefined') return;
    this.resize?.disconnect();
    this.watched = own;
    if (!own) return;
    this.resize = new ResizeObserver(([entry]) => {
      const { width = 0, height = 0 } = entry?.contentRect ?? {};
      if (own.matches('.front')) {
        this.style.setProperty('--_below', pixels(height));
        return;
      }
      const wide = height > 0 ? Math.round((width / height) * WAVE.height) : 0;
      if (wide === 0 || wide === this.wide) return;
      this.wide = wide;
      this.requestUpdate();
    });
    this.resize.observe(own);
  }

  private renderWave(progress: number) {
    const width = this.wide;
    const full = width - END;
    const end = progress >= 100 ? full : (width * progress) / 100;
    const active = wavePath(Math.min(end, full));
    const from = active === '' ? END : end + WAVE.gap + WAVE.stroke;
    return html`<svg class="wave" viewBox="0 0 ${width} ${WAVE.height}" preserveAspectRatio="none" aria-hidden="true">
      ${active === '' ? nothing : svg`<path class="active" d=${active}></path>`}
      ${from < full ? svg`<path class="rest" d="M${from} ${WAVE.height / 2} L${full} ${WAVE.height / 2}"></path>` : nothing}
    </svg>`;
  }

  /** The hero; or, `kept`, only what keeps its place under the one that own CSS draws. */
  private renderHero(named: Named, kept = false) {
    const { hero, ctx } = this;
    if (!hero) return nothing;
    // the same minute as the clock above it
    this.texts.now = this.now;
    const view = filledHero(this.texts, hero, ctx);
    const long = view.number.word ? 'long' : '';
    return html`<div class=${kept ? 'hero kept' : 'hero'} aria-hidden="true">
      ${view.kind === 'battery' ? nothing : html`<div class="title">${view.title}</div>`}
      <div class="values">
        <div class="number ${long}">${view.number.text}${view.number.unit ? html`<span class="unit">${view.number.unit}</span>` : nothing}</div>
        ${view.line ? html`<div class="line">${view.line}</div>` : nothing}
        ${view.stats.length ? html`<div class="stats">${view.stats.map((stat) => html`<div class="stat ${stat.word ? 'long' : ''}" part=${named('rest-stat')}><mh-icon name=${stat.icon}></mh-icon><div><b>${stat.value}</b> <span>${stat.label}</span></div></div>`)}</div>` : nothing}
      </div>
      ${view.progress === null ? nothing : kept ? html`<svg class="wave" aria-hidden="true"></svg>` : this.renderWave(view.progress)}
    </div>`;
  }

  /** What the rest screen knows of the weather of the hub. */
  private weather: ReadState<Weather> | null = null;
  /** The weather it hears of, and how to stop. */
  private weatherHeard: { source: ReadSource<Weather>; stop: () => void } | null = null;

  /** The weather of now, unless it is not known or too old, and what is said of it. `degrees`: the temperature, or null when that stands elsewhere. */
  private weatherNow(degrees: (weather: Weather) => string | null): { icon: IconName; text: string } | null {
    const weather = this.weather?.value;
    if (!weather || weather.at === null || this.now.getTime() - weather.at >= REST_WEATHER_MS) return null;
    const { t } = this.ctx;
    const parts = [degrees(weather), weatherState(weather, t).toLocaleLowerCase(t.locale), weather.max === null ? null : `↑ ${formatDegrees(weather.max, t)}`];
    return { icon: weatherIconName(weather.icon), text: parts.filter((part) => part !== null).join(' · ') };
  }

  private degreesAt(place: 'inside' | 'outside'): string | null {
    return temperature(this.hub[place], (id) => this.ctx.store.getDevice(id), this.ctx.t);
  }

  /** One line under the date: the weather of now, without its temperature when an outside sensor already says it. Its icon may move where it is `seen`. */
  private renderWeather(named: Named, seen: boolean) {
    const weather = this.weatherNow(({ temperature: degrees }) => (this.degreesAt('outside') === null ? formatDegrees(degrees, this.ctx.t) : null));
    return weather === null ? nothing : html`<div class="weather" part=${named('rest-weather')}><mh-icon name=${weather.icon} .living=${seen && !this.away}></mh-icon><span>${weather.text}</span></div>`;
  }

  /** On a photo there is only that line: outside is the temperature in it, and inside stands after it. */
  private renderFrameWeather() {
    const { t } = this.ctx;
    const [inside, outside] = [this.degreesAt('inside'), this.degreesAt('outside')];
    const first = this.weatherNow(({ temperature: degrees }) => outside ?? formatDegrees(degrees, t)) ?? (outside === null ? null : { icon: 'park' as const, text: `${outside} ${t('wall.outside')}` });
    if (first === null && inside === null) return nothing;
    const parts = first?.text.split(' · ') ?? [];
    return html`<div class="weather">${first === null ? nothing : html`<span class="sky"><mh-icon name=${first.icon} .living=${!this.away}></mh-icon><span>${parts.map((part, at) => html`${at > 0 ? ' ' : nothing}<span class="part">${part}${at < parts.length - 1 ? '\u00a0·' : nothing}</span>`)}</span></span>`}
      ${inside === null ? nothing : html`<span class="inside"><mh-icon name="home"></mh-icon>${inside} ${t('wall.inside')}</span>`}</div>`;
  }

  /** Of the hero only its number, with its name unless it is a battery. */
  private renderValue() {
    if (!this.hero) return nothing;
    this.texts.now = this.now;
    const view = filledHero(this.texts, this.hero, this.ctx);
    return html`<div class="corner value">
      ${view.kind === 'battery' ? nothing : html`<div class="title">${view.title}</div>`}
      <div class="number ${view.number.word ? 'long' : ''}">${view.number.text}${view.number.unit ? html`<span class="unit">${view.number.unit}</span>` : nothing}</div>
    </div>`;
  }

  private renderTemperatures() {
    const { ctx } = this;
    const found = [
      { icon: 'home' as const, label: ctx.t('wall.inside'), value: this.degreesAt('inside') },
      { icon: 'park' as const, label: ctx.t('wall.outside'), value: this.degreesAt('outside') },
    ].filter((temp) => temp.value !== null);
    return found.length === 0 ? nothing : html`<div class="temps">${found.map((temp) => html`<div class="temp"><mh-icon name=${temp.icon}></mh-icon><div><b>${temp.value}</b> <span>${temp.label}</span></div></div>`)}</div>`;
  }

  override render() {
    const { ctx, night } = this;
    if (!ctx) return nothing;
    const devices = ctx.store.getDevices();
    const limits = ctx.smart ? limitNotes(ctx.smart.pastLimits(), Object.fromEntries(devices.map((device) => [device.id, device])), ctx.t) : [];
    const { items, more, active, red } = attention({
      devices, away: this.away, lowBattery: this.wall.lowBattery, battery: this.battery, tanks: this.hub.tanks, night, before: this.told, limits, care: this.care,
    }, ctx.t);
    this.told = active;
    const shown = this.shown(red);
    this.dimmed = shown !== null && red;
    const framed = shown !== null && !red;
    const time = timeText(this.now, ctx.t);
    const rest = more > 0 ? ctx.t('rest.more', { n: more }) : '';
    // a message is read out and can be touched; nothing else of the picture is either. It is there before any message
    // comes, unseen and empty, so that one that comes while this is shown is read out.
    const { message } = this;
    const card = html`<mh-wall-message data-rest-through .t=${ctx.t} .message=${message} look=${night ? 'night' : 'rest'}></mh-wall-message>`;
    const told = html`${items.map((item) => html`<div class="faint" aria-hidden="true"><mh-icon name=${item.icon} .set=${signSet(item.icon, item.tone === 'alarm')} filled></mh-icon>${itemText(item)}</div>`)}${rest ? html`<div class="faint more" aria-hidden="true">${rest}</div>` : nothing}`;
    const free = shown === null && ctx.box?.free.rest === true;
    // a hero that says a real state is as it always was, in the layer of what needs attention: its boxes are no buttons here
    const heroFree = free && this.hero !== null && !heroReadsReal(this.hero, (id) => ctx.store.getDevice(id), true);
    const named: Named = (name) => (shown ? nothing : night ? `${name} night` : name);
    const drawn: Named = (name) => `${night ? `${name} night` : name} ${FREE_STATE}`;
    const clock = (own: Named) => html`<div class="clock" part=${own('rest-clock')} aria-hidden=${night ? 'true' : nothing}>${time}</div>`;
    const now = (own: Named) => html`${clock(own)}<div class="date" part=${own('rest-date')}>${dayText(this.now, ctx.t)}</div>${this.renderWeather(own, !free || own === drawn)}`;
    const pills = html`${items.map((item) => html`<div class="pill ${item.tone}" aria-hidden="true"><mh-icon name=${item.icon} .set=${signSet(item.icon, item.tone === 'alarm')} filled></mh-icon>${itemText(item)}</div>`)}${rest ? html`<div class="pill more" aria-hidden="true">${rest}</div>` : nothing}`;
    const under = message !== null || items.length > 0;
    const picture = framed
      ? html`<div class="edge" aria-hidden="true">
          ${shown.place ? html`<div class="corner place"><span class="cut">${shown.place}</span></div>` : nothing}
          <div class="attention">${pills}</div>
        </div>
        <div class="said">${card}</div>
        <div class="edge" aria-hidden="true">
          <div class="corner now">${clock(named)}<div class="date">${dayText(this.now, ctx.t)}</div>${this.renderFrameWeather()}</div>
          ${this.renderValue()}
        </div>`
      : night
      ? free ? html`<div class="outer ${under ? 'above' : ''}" part=${drawn('rest-inside')} aria-hidden="true">${clock(drawn)}</div>${clock(named)}<div class="front ${under ? '' : 'bare'}">${card}${told}</div>` : html`${clock(named)}${card}${told}`
      : html`${free ? html`<div class="outer" part=${drawn('rest-inside')} aria-hidden="true">${now(drawn)}${this.renderTemperatures()}${heroFree ? this.renderHero(drawn) : nothing}</div>` : nothing}
        <div class="top" aria-hidden="true"><div>${now(named)}</div>${this.renderTemperatures()}</div>
        <div class="attention ${message ? 'message' : ''}">${card}${pills}</div>
        ${this.renderHero(named, heroFree)}`;
    return html`<button class="wake" aria-label=${ctx.t('rest.label')}></button>
      <div class="screen ${night ? 'night' : ''} ${!night && this.away ? 'stale' : ''} ${free ? 'free' : ''} ${framed ? 'framed' : ''}" part=${named('rest')}>${shown ? html`<mh-photo-frame aria-hidden="true" .slide=${shown.slide} .next=${red ? null : shown.next} .until=${shown.until} ?dimmed=${red} .shift=${shown.alone ? shiftAt(Math.floor(this.now.getTime() / 60_000)) : null} @slide-shown=${this.measure}></mh-photo-frame>` : nothing}${free ? html`<div class="outer" part=${drawn('rest-backdrop')} aria-hidden="true"></div>` : nothing}<div class="picture">${picture}</div></div>
      <mh-wall-camera data-rest-through .ctx=${ctx} .camera=${this.camera} .live=${this.cameraLive} look=${night ? 'night' : 'rest'}></mh-wall-camera>`;
  }
}

if (!customElements.get('mh-rest-screen')) customElements.define('mh-rest-screen', MhRestScreen);

declare global {
  interface HTMLElementTagNameMap { 'mh-rest-screen': MhRestScreen }
}
