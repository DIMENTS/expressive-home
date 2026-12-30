import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { live } from 'lit/directives/live.js';
import { assetName } from '../../files/resolve';
import { t as dutch, type MessageKey, type Translate } from '../../i18n';
import { KIND_STATES } from '../../theme/css/parts';
import { knobSystem } from '../../theme/knobs';
import { LETTER_STACKS } from '../../theme/letters';
import { EMPTY_BASE, KNOB_VALUES, RUSTIG_KNOBS, VALUE_LAYERS, type Knobs, type ThemeFile, type ThemeValues } from '../../theme/look';
import type { CssFrom } from '../../theme/looks-doc';
import { BUNDLED_LETTERS, picksOf, withPicks, type BundledLetter, type IconSet, type NewLetter, type IconFileRef, type PickChange, type Picks, type ShapePick } from '../../theme/picks';
import { rustigExpressive } from '../../theme/rustig-expressive';
import type { ShapeName } from '../../theme/shapes';
import { styleOf } from '../../theme/styles';
import { LIMITS_LOOKS, fileFormat, newThemeId } from '../../theme/theme-file';
import { SHAPE_SCALE } from '../../theme/values/kinds';
import type { FilesContext } from '../app/context';
import type { IconName } from '../icons/icons';
import { canFix, createSteps, fixPoor, poorList, poorVeil, VEIL, type PoorPlace } from '../model/all-values';
import { iconWords, MOST_ICONS, type IconInUse } from '../model/icons-in-use';
import type { InsideOutcome } from '../model/inside-check';
import { aboutIcon, whyNotIcon } from '../model/own-icon';
import { lightByName, photoLights } from '../model/photo-lights';
import { readRoom } from '../own-shape';
import '../parts/button';
import '../parts/choice-group';
import '../parts/icon';
import { MATERIAL } from '../parts/icon-set-cards';
import { SAME } from '../parts/letter-cards';
import type { MotionChoice } from '../parts/motion-cards';
import '../parts/motion-cards';
import '../parts/note';
import { shapeAddress } from '../parts/shape-picker';
import { sharedStyles } from '../parts/shared-styles';
import '../parts/switch';
import '../parts/text-field';
import { fileOf } from './block-props';
import { panelStyles } from './panel-styles';
import { pickFile } from './pick-file';

type LetterName = 'font-family' | 'font-display';
type Corners = 'round' | 'square-corners';

const MOTION_NAMES = ['motion-spatial', 'motion-effects', 'easing-spatial', 'duration-spatial'] as const;
const SQUARE_PX = parseFloat(knobSystem({ ...RUSTIG_KNOBS, roundness: 'square' })['shape-lg']!);
/** A spring of one's own begins as one that can be seen to be a spring. */
const FIRST_SPRING = { bounce: 60, damping: 40 };
/** What stands behind an icon when nothing was chosen. */
const ICON_SHAPES = { off: 'circle', on: 'cookie-12' } as const;

const valueIn = (file: ThemeFile, name: string): string | null => VALUE_LAYERS.map((layer) => file.values?.[layer]?.[name]).find((value) => value !== undefined) ?? null;

/** The theme with these values for light and dark alike, and without its own of the names in `gone`. */
function withValues(file: ThemeFile, gone: readonly string[], set: Readonly<Record<string, string>> = {}): ThemeFile {
  const values: ThemeValues = {};
  for (const layer of VALUE_LAYERS) {
    const kept = Object.entries(file.values?.[layer] ?? {}).filter(([name]) => !gone.includes(name));
    const own = Object.fromEntries([...kept, ...(layer === 'both' ? Object.entries(set) : [])]);
    if (Object.keys(own).length > 0) values[layer] = own;
  }
  const { values: _values, ...rest } = file;
  const next: ThemeFile = Object.keys(values).length > 0 ? { ...rest, values } : rest;
  return { ...next, format: fileFormat(next) };
}
const withKnob = <Name extends keyof Knobs>(file: ThemeFile, name: Name, value: Knobs[Name]): ThemeFile => ({ ...file, knobs: { ...file.knobs, [name]: value } });
const isEmpty = (file: ThemeFile): boolean => file.base === EMPTY_BASE;
const isKnobLetter = (letter: string): letter is Knobs['letter'] => (KNOB_VALUES.letter as readonly string[]).includes(letter);
const shapeFile = (pick: ShapePick | null): string | null => (pick && 'file' in pick ? pick.file : null);
const shapeId = (pick: ShapePick): string => ('shape' in pick ? pick.shape : pick.file);

/** Where the focus goes once an icon was replaced, or is its own again. */
const KIND_PLACES = ['.add-kind', '.kind .other', '.undo'] as const;

/** The letter a theme has by itself, which is also behind one of the house. */
const plainLetter = (file: ThemeFile): BundledLetter => picksOf(file).letter ?? (isEmpty(file) ? 'system' : styleOf(file).knobs.letter);
/** A letter as its card is called; '' for one that has none. */
function letterOf(file: ThemeFile, name: LetterName): string {
  const own = valueIn(file, name);
  if (own !== null) return assetName(own) !== null ? own : BUNDLED_LETTERS.find((letter) => LETTER_STACKS[letter] === own) ?? '';
  return name === 'font-family' ? plainLetter(file) : picksOf(file).display ?? SAME;
}
function withTextLetter(file: ThemeFile, letter: string): ThemeFile {
  if (!isKnobLetter(letter) && assetName(letter) === null) return withPicks(withValues(file, ['font-family']), { letter: letter as NewLetter });
  const plain = withPicks(file, { letter: null });
  // what always has to be read is never in a letter of the house: behind that is the one of the dashboard
  if (!isKnobLetter(letter)) return withKnob(withValues(plain, ['font-family'], { 'font-family': letter }), 'letter', 'sans');
  // the knobs do nothing on the empty base, which has the letter of the system
  if (isEmpty(file)) return withValues(plain, ['font-family'], letter === 'system' ? {} : { 'font-family': LETTER_STACKS[letter] });
  return withKnob(withValues(plain, ['font-family']), 'letter', letter);
}
function withDisplayLetter(file: ThemeFile, letter: string): ThemeFile {
  const own = assetName(letter) !== null;
  return withPicks(withValues(file, ['font-display'], own ? { 'font-display': letter } : {}), { display: own || letter === SAME ? null : letter as BundledLetter });
}

const cornersOf = (file: ThemeFile): Corners =>
  (parseFloat(valueIn(file, 'shape-lg') ?? styleOf(file).system['shape-lg'] ?? rustigExpressive.system['shape-lg']!) <= SQUARE_PX ? 'square-corners' : 'round');
function withCorners(file: ThemeFile, corners: Corners): ThemeFile {
  const next = withPicks(file, { tileShape: null });
  // how round they were stays
  if (cornersOf(next) === corners) return next;
  if (isEmpty(file)) return withValues(next, SHAPE_SCALE, corners === 'round' ? Object.fromEntries(SHAPE_SCALE.map((name) => [name, rustigExpressive.system[name]!])) : {});
  return withKnob(withValues(next, SHAPE_SCALE), 'roundness', corners === 'round' ? 'round' : 'square');
}

function motionOf(file: ThemeFile): MotionChoice | '' {
  const own = MOTION_NAMES.map((name) => valueIn(file, name));
  if (own.some((value) => value !== null)) return own.every((value, i) => value === rustigExpressive.system[MOTION_NAMES[i]!]) ? 'springy' : '';
  const { motion } = picksOf(file);
  return motion === null ? (isEmpty(file) ? 'none' : 'springy') : typeof motion === 'string' ? motion : 'spring';
}
function withMotion(file: ThemeFile, choice: MotionChoice, spring: { bounce: number; damping: number }): ThemeFile {
  const own = choice === 'springy' && isEmpty(file) ? Object.fromEntries(MOTION_NAMES.map((name) => [name, rustigExpressive.system[name]!])) : {};
  return withPicks(withValues(file, MOTION_NAMES, own), { motion: choice === 'springy' ? null : choice === 'spring' ? spring : choice });
}

/** Files of the house that were chosen here or before; they stay to go back to. */
interface Own { letters: readonly string[]; tile: readonly string[]; icon: readonly string[] }

/**
 * "Letters, iconen en vormen": what a theme chooses of letters, icons, shapes and movement. It starts from the theme that is
 * shown, as a try-out that the dashboard follows at once, and every choice can be taken back until it is as it began. Reports
 * `look-preview` while something is tried out, with { file: null } when it is over, also when it is taken off the page;
 * `look-save` with what is to be kept; and `style-close` when it was kept or thrown away.
 */
export class MhStyleStep extends LitElement {
  static override properties = {
    t: { attribute: false },
    base: { attribute: false },
    startName: { type: String },
    seed: { type: String },
    cssFrom: { type: String },
    takenIn: { type: Boolean },
    full: { type: Boolean },
    useOnly: { type: Boolean },
    found: { attribute: false },
    files: { attribute: false },
    iconsInUse: { attribute: false },
    livingIcons: { type: Boolean },
    draft: { state: true },
    name: { state: true },
    own: { state: true },
    refused: { state: true },
    picking: { state: true },
    noIcon: { state: true },
  };

  declare t: Translate;
  /** The theme it starts from. */
  declare base: ThemeFile;
  /** How that is called, for the line at the top. */
  declare startName: string;
  /** The base colour the theme is shown in. */
  declare seed: string;
  /** Where the CSS of the theme it starts from comes from: nothing of it changes here. */
  declare cssFrom: CssFrom;
  /** It starts from someone else's theme: what is kept is someone else's too. */
  declare takenIn: boolean;
  /** As many themes as there may be already. */
  declare full: boolean;
  /** This device may only use what the house shows. */
  declare useOnly: boolean;
  /** What was found when the insides of the tiles were measured on this screen. */
  declare found: readonly InsideOutcome[];
  /** The files of the house, another object each time they change; undefined where nothing is known of them. */
  declare files: FilesContext | undefined;
  /** The icons that tiles of the house show now; without them no icon can be replaced. */
  declare iconsInUse: readonly IconInUse[] | undefined;
  /** The app draws icons that move; without it that cannot be chosen. */
  declare livingIcons: boolean;
  private declare draft: ThemeFile | null;
  private declare name: string;
  private declare own: Own;
  /** Why the drawing that was asked for did not become the shape of tiles. */
  private declare refused: 'style.ownShapeSmall' | 'style.ownShapeGone' | null;
  /** The icons that can be replaced are shown. */
  private declare picking: boolean;
  /** The file that may not stand for an icon, and why; null when there is none. */
  private declare noIcon: { name: string; why: MessageKey } | null;

  private steps = createSteps<ThemeFile>(null as unknown as ThemeFile);
  /** Everything it stands in, the nearest first: what is told once it is off the page goes past all of it. */
  private around: readonly Node[] = [];
  /** The last thing that was asked of the shape of tiles: what was measured for an earlier one comes too late. */
  private asked = 0;
  /** The sliders of the spring as they were left. */
  private spring = FIRST_SPRING;
  /** Where the sliders are now, until the next frame shows it. */
  private sliding: { spring: { bounce: number; damping: number }; frame: number } | null = null;
  /** The last step is of the sliders that still move. */
  private dragging = false;
  /** Kept, thrown away or off the page: it begins anew only once it is put on the page again. */
  private over = false;

  constructor() {
    super();
    this.t = dutch;
    this.startName = '';
    this.seed = rustigExpressive.color.defaultSeed;
    this.cssFrom = 'house';
    this.takenIn = false;
    this.full = false;
    this.useOnly = false;
    this.found = [];
    this.files = undefined;
    this.iconsInUse = undefined;
    this.livingIcons = false;
    this.draft = null;
    this.name = '';
    this.own = { letters: [], tile: [], icon: [] };
    this.refused = null;
    this.picking = false;
    this.noIcon = null;
  }

  static override styles = [sharedStyles, panelStyles, css`
    :host { display: block; min-width: 0; }
    .stack { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-20); }
    .top { display: flex; align-items: center; justify-content: space-between; gap: var(--space-8); }
    .head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 0 var(--space-16); margin: 0 var(--space-4) var(--space-8); }
    .head h3 { margin: 0; }
    h4 { margin: var(--space-8) var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); font-weight: var(--weight-regular); color: var(--c-on-surface-variant); }
    .line { margin: 0; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    .lead, .rule { margin: 0 var(--space-4); }
    mh-note { margin-top: var(--space-8); }
    .stack > mh-note { margin-top: 0; }
    .actions { display: grid; gap: var(--space-8); }
    .kinds { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-8); }
    .kinds > .line { margin: 0 var(--space-4); }
    .kinds > mh-note { margin-top: 0; }
    .kind { align-items: stretch; flex-direction: column; gap: var(--space-8); padding-inline-end: var(--space-8); }
    .kind > div { display: flex; align-items: center; gap: var(--space-8); }
    /* where a name would be cut in pieces, what can be done with it goes on a line of its own */
    .kind > .named { flex-wrap: wrap; }
    .does { flex: none; display: flex; align-items: center; gap: var(--space-8); margin-inline-start: auto; }
    .label b { font-weight: inherit; }
    .label, .label small { overflow-wrap: anywhere; }
    /* as wide as its longest word, which is only cut where a whole line is not enough */
    .named > .label { flex: 1 1 min-content; }
    .named > .label, .named > .label small { overflow-wrap: break-word; }
    .swap { flex: none; display: flex; align-items: center; gap: var(--space-4); --icon-size: var(--icon-l); }
    .swap > mh-icon:not(:last-child) { color: var(--c-on-surface-variant); }
    .swap > .to { --icon-size: var(--icon-s); }
    .own-colours { padding-inline-end: var(--space-8); }
    .which { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-4); }
    .which button {
      all: unset; box-sizing: border-box; cursor: pointer; display: flex; align-items: center; gap: var(--space-12); min-height: var(--pick-row-height);
      padding: var(--space-6) var(--space-16); border-radius: var(--sheet-row-radius); background: var(--sheet-row-bg); --icon-size: var(--icon-l);
    }
    .which button:hover { background: color-mix(in srgb, currentColor var(--state-hover), var(--sheet-row-bg)); }
    .which button:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: calc(-1 * var(--focus-width)); }
    .which mh-icon { color: var(--c-on-surface-variant); }
  `];

  private emit(type: string, detail: unknown = null): void {
    // off the page there are two ways up: from here through what was taken away with it, and from what is still there
    const from = this.isConnected ? [this] : [this, this.around.find((node) => node.isConnected)];
    for (const node of from) node?.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  // ----- the try-out -----

  override connectedCallback(): void {
    super.connectedCallback();
    const around: Node[] = [];
    for (let node: Node | null = this.parentNode; node; node = node instanceof ShadowRoot ? node.host : node.parentNode) around.push(node);
    this.around = around;
    this.over = false;
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stop();
  }

  private start(): void {
    const { base } = this;
    this.draft = { ...base, id: newThemeId(), name: '', maker: '', knobs: { ...base.knobs }, app: __APP_VERSION__ };
    this.steps = createSteps(this.draft);
    this.name = '';
    const { tileShape, iconShape: { off, on }, motion } = picksOf(base);
    const files = (refs: readonly (string | null)[]): string[] => [...new Set(refs.filter((ref): ref is string => ref !== null && assetName(ref) !== null))];
    this.own = { letters: files([valueIn(base, 'font-family'), valueIn(base, 'font-display')]), tile: files([shapeFile(tileShape)]), icon: files([shapeFile(off), shapeFile(on)]) };
    this.spring = motion !== null && typeof motion === 'object' ? motion : FIRST_SPRING;
    this.refused = null;
    this.picking = false;
    this.noIcon = null;
    this.preview();
  }

  /** It is over: the dashboard shows again what it showed before. */
  private stop(): void {
    this.over = true;
    this.asked += 1;
    if (!this.draft) return;
    this.letGo();
    this.dragging = false;
    this.draft = null;
    this.emit('look-preview', { file: null });
  }

  private preview(): void {
    this.emit('look-preview', { file: this.draft, cssFrom: this.cssFrom });
  }

  /** A choice: a step, shown at once. `slides`: it goes on from the same slider, and is the same step. */
  private change(next: ThemeFile, slides = false): void {
    if (!this.draft) return;
    this.refused = null;
    this.noIcon = null;
    const same = slides && this.dragging;
    this.dragging = slides;
    if (next === this.draft) return;
    this.draft = next;
    if (same) this.steps.replace(next);
    else this.steps.push(next);
    this.preview();
  }

  private pickIn(change: PickChange): void {
    if (this.draft) this.change(withPicks(this.draft, change));
  }

  private undo(): void {
    this.letGo();
    this.dragging = false;
    this.refused = null;
    this.noIcon = null;
    this.asked += 1;
    const before = this.steps.undo();
    if (!before) return;
    this.draft = before;
    const { motion } = picksOf(before);
    if (motion !== null && typeof motion === 'object') this.spring = motion;
    this.preview();
    if (!this.steps.canUndo) void this.focusOn('.lead');
  }

  private mend(draft: ThemeFile, poor: readonly PoorPlace[]): void {
    this.change({ ...draft, values: fixPoor(draft, this.seed, poor) });
    void this.focusOn('.undo');
  }

  /** The focus on something that is still there, after a button that did its work for the last time. */
  private async focusOn(...places: string[]): Promise<void> {
    await this.updateComplete;
    this.focusFirst(places);
  }

  /** The first of these that is there, for one can go away with what was done. */
  private focusFirst(places: readonly string[]): void {
    places.map((place) => this.shadowRoot?.querySelector<HTMLElement>(place)).find(Boolean)?.focus();
  }

  private keep(): void {
    if (!this.draft || this.full) return;
    const file: ThemeFile = { ...this.draft, name: this.name.trim().slice(0, LIMITS_LOOKS.nameLength) || this.t('adjust.defaultName') };
    this.emit('look-save', { file, poor: new Set(this.poor(file).map(({ id }) => id)).size, cssFrom: this.cssFrom, takenIn: this.takenIn });
    this.leave();
  }

  private leave(): void {
    this.stop();
    this.emit('style-close');
  }

  // ----- files of the house -----

  private keepOwn(of: keyof Own, ref: string): void {
    if (!this.own[of].includes(ref)) this.own = { ...this.own, [of]: [...this.own[of], ref] };
  }

  private async askLetter(name: LetterName): Promise<void> {
    const ref = await pickFile(this, 'font');
    if (ref === null || !this.draft) return;
    this.keepOwn('letters', ref);
    this.change(name === 'font-family' ? withTextLetter(this.draft, ref) : withDisplayLetter(this.draft, ref));
  }

  private async askIconShape(on: boolean): Promise<void> {
    const ref = await pickFile(this, 'icon');
    if (ref === null || !this.draft) return;
    this.keepOwn('icon', ref);
    this.pickIn(on ? { iconOn: { file: ref } } : { iconOff: { file: ref } });
  }

  /** Whether every tile with this icon says a real state, as a lock does: a file has one colour there, and is of this house. */
  private allReal(icon: string): boolean {
    const found = this.iconsInUse?.find((one) => one.icon === icon);
    return found !== undefined && found.real === found.count;
  }

  /** Asks for the file that stands for an icon from now on. `back`: where the focus goes when nothing comes of it. */
  private async askKind(icon: string, back: string): Promise<void> {
    this.noIcon = null;
    const ref = await pickFile(this, 'icon');
    if (!this.draft) return;
    const file = ref === null ? undefined : fileOf(this.files, ref, 'icon');
    const why = file ? whyNotIcon(file, this.allReal(icon)) : null;
    if (why) this.noIcon = { name: file!.name, why };
    else if (ref !== null) {
      this.pickIn({ iconFile: { icon, ref: { file: ref, colours: picksOf(this.draft).iconFiles[icon]?.colours ?? false } } });
      this.picking = false;
    }
    await this.updateComplete;
    // once the other window is closed, which gives the focus back too
    requestAnimationFrame(() => {
      this.focusFirst([back, ...KIND_PLACES]);
      if (this.noIcon) this.shadowRoot?.querySelector('.kinds [role="alert"]')?.scrollIntoView({ block: 'nearest' });
    });
  }

  private dropKind(icon: string): void {
    this.pickIn({ iconFile: { icon, ref: null } });
    void this.focusOn(...KIND_PLACES);
  }

  private async askTileShape(): Promise<void> {
    const ref = await pickFile(this, 'icon');
    if (ref !== null) await this.measure(ref);
  }

  private chooseTile(id: string): void {
    this.asked += 1;
    if (id === 'round' || id === 'square-corners') this.change(withCorners(this.draft!, id));
    else if (assetName(id) === null) this.pickIn({ tileShape: { shape: id as ShapeName } });
    else void this.measure(id);
  }

  /** A drawing becomes the shape of tiles once it is known how much of it is free for what stands on them. */
  private async measure(ref: string): Promise<void> {
    const asked = this.asked += 1;
    const address = await shapeAddress(this.files, ref);
    const room = address === null ? null : await readRoom(address);
    // another shape was chosen meanwhile, or the window went away
    if (this.asked !== asked) return;
    if (room === null) {
      this.refused = address === null ? 'style.ownShapeGone' : 'style.ownShapeSmall';
      // its card shows as the chosen one by now, also when the same was said of it before
      this.requestUpdate();
      return;
    }
    this.keepOwn('tile', ref);
    this.pickIn({ tileShape: { file: ref, room } });
  }

  // ----- the sliders of a spring -----

  private letGo(): void {
    if (this.sliding) cancelAnimationFrame(this.sliding.frame);
    this.sliding = null;
  }

  /** While a slider moves the whole dashboard follows, at most once in every frame. */
  private slide(spring: { bounce: number; damping: number }): void {
    if (this.sliding) { this.sliding.spring = spring; return; }
    this.sliding = { spring, frame: requestAnimationFrame(() => {
      const { spring: last } = this.sliding!;
      this.sliding = null;
      this.springs(last);
    }) };
  }

  private springs(spring: { bounce: number; damping: number }): void {
    if (!this.draft) return;
    this.spring = spring;
    this.change(withMotion(this.draft, 'spring', spring), true);
  }

  // ----- what is drawn -----

  private readonly lights = photoLights(() => { this.measured = null; this.requestUpdate(); });
  private measured: { file: ThemeFile; seed: string; files: FilesContext | undefined; poor: PoorPlace[] } | null = null;
  /** What is hard to read, worked out once for every state of the try-out. */
  private poor(file: ThemeFile): PoorPlace[] {
    if (this.measured?.file !== file || this.measured.seed !== this.seed || this.measured.files !== this.files) {
      this.measured = { file, seed: this.seed, files: this.files, poor: poorList(file, this.seed, lightByName(this.files?.find, this.lights)) };
    }
    return this.measured.poor;
  }

  protected override willUpdate(changed: PropertyValues): void {
    if (changed.has('files')) this.lights.again();
    if (!this.draft && !this.useOnly && this.base && !this.over) this.start();
  }

  private renderPoor(draft: ThemeFile) {
    const t = this.t;
    const poor = this.poor(draft);
    if (poor.length === 0) return nothing;
    return html`<mh-note icon="visibility" tone="error">${poorVeil(draft, poor, t) ?? t('adjust.poor', { count: new Set(poor.map(({ id }) => id)).size })}
      ${canFix(draft, poor) ? html`<mh-button class="fix" variant="text" @click=${() => this.mend(draft, poor)}>${t(poor.some(({ id }) => id === VEIL) ? 'veil.fix' : 'adjust.fix')}</mh-button>` : nothing}</mh-note>`;
  }

  /** An icon that was replaced: the old one beside the new one, whether that has its own colours, and what can be done with it. */
  private renderKind(icon: string, { file: ref, colours }: IconFileRef) {
    const { t, files } = this;
    const name = this.iconsInUse?.find((one) => one.icon === icon)?.name ?? iconWords(icon, t);
    const real = this.allReal(icon);
    const file = fileOf(files, ref, 'icon');
    const found = file && whyNotIcon(file, real) === null ? files!.find(ref, 'icon') : null;
    const note = aboutIcon(files!, ref, file, colours, real);
    return html`<div class="row kind" data-icon=${icon}><div class="named">
        <span class="swap"><mh-icon name=${icon}></mh-icon><mh-icon class="to" name="arrow_forward"></mh-icon><mh-icon name=${icon} .file=${found ? { address: found.address('small'), colours: colours && !real } : null}></mh-icon></span>
        <span class="label"><b>${name}</b><small>${file?.name ?? assetName(ref)}</small></span>
        <span class="does"><mh-button class="other" variant="tonal" small @click=${() => { void this.askKind(icon, `[data-icon="${icon}"] .other`); }}>${t('backdrop.other')}</mh-button>
        <mh-button class="away" variant="icon" label=${t('style.kindsRemove', { name })} @click=${() => this.dropKind(icon)}><mh-icon name="delete"></mh-icon></mh-button></span></div>
      ${real ? html`<p class="line">${t('style.ownColoursNever')}</p>` : html`<div class="own-colours"><span class="label">${t('style.ownColours')}<small>${t('style.ownColoursHelp')}</small></span>
        <mh-switch label=${`${t('style.ownColours')}: ${name}`} .checked=${live(colours)}
          @change=${(event: CustomEvent<{ checked: boolean }>) => { event.stopPropagation(); this.pickIn({ iconFile: { icon, ref: { file: ref, colours: event.detail.checked } } }); }}></mh-switch></div>`}
      ${note ? html`<mh-note icon=${note.icon} role="status">${t(note.text)}</mh-note>` : nothing}</div>`;
  }

  private renderKinds(draft: ThemeFile) {
    const { t, files, iconsInUse, noIcon } = this;
    const own = Object.entries(picksOf(draft).iconFiles);
    if (!iconsInUse || !files || files.source.where === 'none' || (iconsInUse.length === 0 && own.length === 0)) return nothing;
    const left = own.length < MOST_ICONS ? iconsInUse.filter(({ icon }) => own.every(([name]) => name !== icon)) : [];
    return html`<section><h3>${t('style.kinds')}</h3><div class="kinds">
      <p class="line">${t('style.kindsHelp')}</p>
      ${own.map(([icon, ref]) => this.renderKind(icon, ref))}
      ${left.length > 0 ? html`<mh-button class="add-kind" variant="tonal" block expanded=${this.picking ? 'true' : 'false'} @click=${() => { this.picking = !this.picking; }}>${t('style.kindsAdd')}</mh-button>` : nothing}
      ${this.picking && left.length > 0 ? html`<div class="which" role="group" aria-label=${t('style.kindsWhich')}>${left.map(({ icon, name, count }) => html`<button type="button" data-old=${icon} @click=${() => { void this.askKind(icon, `[data-old="${icon}"]`); }}>
          <mh-icon name=${icon}></mh-icon><span class="label">${name} <small>${count === 1 ? t('style.kindsTiles.one') : t('style.kindsTiles.other', { n: count })}</small></span></button>`)}</div>` : nothing}
      ${noIcon ? html`<mh-note icon="warning" role="alert"><b>${noIcon.name}</b> ${t(noIcon.why)}</mh-note>` : nothing}
    </div></section>`;
  }

  private renderLiving({ living, icons }: Picks) {
    const { t } = this;
    if (!this.livingIcons) return nothing;
    return html`<section><div class="head"><h3>${t('adjust.living')}</h3><p class="line">${t('adjust.livingHelp')}</p></div>
      <mh-choice-group class="living" label=${t('adjust.living')} .options=${[{ id: 'off', label: t('adjust.living.off') }, { id: 'on', label: t('adjust.living.on') }]} .value=${live(living ? 'on' : 'off')}
        @change=${chosen((id) => this.pickIn({ living: id === 'on' }))}></mh-choice-group>
      ${icons ? html`<mh-note icon="info">${t('adjust.livingSet')}</mh-note>` : nothing}</section>`;
  }

  /** The kinds of tiles that stayed as they are, for what is on them does not fit in the shape. */
  private renderPlain() {
    const kinds = new Set(this.found.filter(({ kind, found }) => found !== 'ok' && found !== 'low' && KIND_STATES.includes(`kind-${kind}`)).map(({ kind }) => this.t(`css.kind.${kind}` as MessageKey)));
    return kinds.size > 0 ? html`<mh-note icon="info">${this.t('style.tileShapePlain', { kinds: [...kinds].join(', ') })}</mh-note>` : nothing;
  }

  private renderIconShape(which: 'off' | 'on', draft: ThemeFile) {
    const t = this.t;
    const label = t(`style.iconShape.${which}`);
    const pick = picksOf(draft).iconShape[which];
    const set = (value: ShapePick | null): void => this.pickIn(which === 'on' ? { iconOn: value } : { iconOff: value });
    // on the empty base every icon stands on a square of its own, which is none of these
    const value = pick ? shapeId(pick) : isEmpty(draft) ? '' : ICON_SHAPES[which];
    return html`<h4>${label}</h4><mh-shape-picker class=${`icon-${which}`} icon .t=${t} label=${`${t('style.iconShape')}: ${label}`} .value=${live(value)} .own=${this.own.icon} .files=${this.files}
      @change=${chosen((id) => set(assetName(id) !== null ? { file: id } : id === ICON_SHAPES[which] && !isEmpty(draft) ? null : { shape: id as ShapeName }))}
      @pick-own=${heard(() => { void this.askIconShape(which === 'on'); })}></mh-shape-picker>`;
  }

  override render() {
    const { t, draft } = this;
    if (!draft) return nothing;
    const picks = picksOf(draft);
    const behind = t(`style.letter.${plainLetter(draft)}`);
    const head = (title: MessageKey, note?: MessageKey) => html`<div class="head"><h3>${t(title)}</h3>${note ? html`<p class="line">${t(note)}</p>` : nothing}</div>`;
    return html`<div class="stack">
      <div class="top"><p class="line lead" tabindex="-1">${t('adjust.lead', { name: this.startName })}</p>
        <mh-button class="undo" variant="icon" label=${t('style.undo')} ?disabled=${!this.steps.canUndo} @click=${() => this.undo()}><mh-icon name="undo"></mh-icon></mh-button></div>
      <section>${head('style.text', 'style.textNote')}
        <mh-letter-cards class="text" .t=${t} label=${t('style.text')} .value=${live(letterOf(draft, 'font-family'))} .own=${this.own.letters} .files=${this.files} behind=${behind}
          @change=${chosen((id) => this.change(withTextLetter(this.draft!, id)))} @pick-own=${heard(() => { void this.askLetter('font-family'); })}></mh-letter-cards></section>
      <section>${head('style.display')}
        <mh-letter-cards class="display" compact same .t=${t} label=${t('style.display')} .value=${live(letterOf(draft, 'font-display'))} .own=${this.own.letters} .files=${this.files} behind=${behind}
          @change=${chosen((id) => this.change(withDisplayLetter(this.draft!, id)))} @pick-own=${heard(() => { void this.askLetter('font-display'); })}></mh-letter-cards></section>
      <section>${head('style.icons', 'style.iconsNote')}
        <mh-icon-set-cards class="icons" .t=${t} label=${t('style.icons')} .value=${live(picks.icons ?? MATERIAL)}
          @change=${chosen((id) => this.pickIn({ icons: id === MATERIAL ? null : id as IconSet }))}></mh-icon-set-cards></section>
      ${this.renderKinds(draft)}
      ${this.renderLiving(picks)}
      <section>${head('style.tileShape', 'style.tileShapeNote')}
        <mh-shape-picker class="tile" .t=${t} label=${t('style.tileShape')} .value=${live(picks.tileShape ? shapeId(picks.tileShape) : cornersOf(draft))} .own=${this.own.tile} .files=${this.files}
          @change=${chosen((id) => this.chooseTile(id))} @pick-own=${heard(() => { void this.askTileShape(); })}></mh-shape-picker>
        ${this.refused ? html`<mh-note icon="warning" role="alert">${t(this.refused)}</mh-note>` : nothing}
        ${picks.tileShape ? this.renderPlain() : nothing}</section>
      <section>${head('style.iconShape')}${this.renderIconShape('off', draft)}${this.renderIconShape('on', draft)}</section>
      <section>${head('style.motion')}
        <mh-motion-cards class="motion" .t=${t} label=${t('style.motion')} .value=${live(motionOf(draft) as MotionChoice)} .bounce=${live(this.spring.bounce)} .damping=${live(this.spring.damping)}
          @change=${chosen((id) => this.change(withMotion(this.draft!, id as MotionChoice, this.spring)))}
          @spring-slide=${(event: CustomEvent<{ bounce: number; damping: number }>) => { event.stopPropagation(); this.slide(event.detail); }}
          @spring=${(event: CustomEvent<{ bounce: number; damping: number }>) => { event.stopPropagation(); this.letGo(); this.springs(event.detail); this.dragging = false; }}></mh-motion-cards></section>
      ${this.renderPoor(draft)}
      <p class="line rule">${t('style.letterRule')}</p>
      <mh-text-field label=${t('adjust.name')} .value=${this.name} placeholder=${t('adjust.defaultName')} maxlength=${LIMITS_LOOKS.nameLength}
        @input=${(event: CustomEvent<{ value: string }>) => { event.stopPropagation(); this.name = event.detail?.value ?? ''; }}></mh-text-field>
      ${this.full ? html`<mh-note icon="warning" tone="error">${t('import.full')}</mh-note>` : nothing}
      <div class="actions">
        ${this.full ? nothing : html`<mh-button class="save" block @click=${() => this.keep()}>${t('adjust.save')}</mh-button>`}
        <mh-button class="discard" variant="text" block @click=${() => this.leave()}>${t('adjust.discard')}</mh-button>
      </div>
    </div>`;
  }
}

/** What the parts report stays here: what goes on from here is the theme. */
const heard = (run: () => void) => (event: Event): void => { event.stopPropagation(); run(); };
const chosen = (run: (id: string) => void) => (event: CustomEvent<{ value: string }>): void => { event.stopPropagation(); run(event.detail.value); };

if (!customElements.get('mh-style-step')) customElements.define('mh-style-step', MhStyleStep);

declare global {
  interface HTMLElementTagNameMap { 'mh-style-step': MhStyleStep }
}
