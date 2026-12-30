import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { assetName, createFileLookup } from '../../files/resolve';
import type { SeenFile } from '../../files/types';
import { t as dutch, type MessageKey, type Translate } from '../../i18n';
import { EMPTY_BASE, type ThemeFile, type ThemeValues, type ValueLayer } from '../../theme/look';
import { liveLampName } from '../../theme/bases';
import { pairOf } from '../../theme/legible';
import { LIVE_MOMENTS, liveSlots, mayFollow, type LiveTheme } from '../../theme/live-file';
import { LETTER_STACKS, ownFamily } from '../../theme/letters';
import { cssFakesAlarm } from '../../theme/css/fake-alarm';
import { looksOnPage } from '../../theme/page-photo';
import { FREES_FROM, type FreePlace } from '../../theme/css/free-places';
import { newLines } from '../../theme/css/lines';
import { KIND_STATES, PART_NAMES, PART_NAMES_1, PARTS_VERSION, placeOf } from '../../theme/css/parts';
import { sanitizeCss, type CssAssets } from '../../theme/css/sanitize';
import type { CssFrom } from '../../theme/looks-doc';
import { BUNDLED_LETTERS, isPickName } from '../../theme/picks';
import { rustigExpressive } from '../../theme/rustig-expressive';
import { PHONE_MAX_PX } from '../breakpoints';
import { computeLook, overPhoto, styleOf } from '../../theme/styles';
import { LIMITS_LOOKS, written } from '../../theme/theme-file';
import { picturesOf, type Pictures } from '../../theme/theme-assets';
import type { Mode } from '../../theme/types';
import { CATALOGUE, GROUPS, entryOf, type Entry, type Group } from '../../theme/values/catalogue';
import type { Slots } from '../../value-text/types';
import {
  canFix, changedCount, createSteps, dangerClear, fixPoor, followedAt, fractionOf, ownValue, poorList, poorVeil, setValue, shownRows, valueAt, VEIL, withFollowed, wordsOf,
  type Following, type PoorPlace,
} from '../model/all-values';
import { coloursOn, veilUnder } from '../model/backdrop-view';
import { pathBeside, pieceAt, piecesBeside, ruleAt } from '../model/part-at';
import { lightByName, photoLights } from '../model/photo-lights';
import { themePhoto } from '../model/theme-photo';
import type { FilesContext, UiContext } from '../app/context';
import type { Trial } from '../app/live-look';
import type { InsideOutcome } from '../model/inside-check';
import { sharedStyles } from '../parts/shared-styles';
import { phoneMedia } from '../phone';
import { pixels } from '../pixels';
import { CssField, cssAssets, cssFieldStyles, cssMessages, cssNames } from './css-field';
import { followSwatch, followWords, type FollowHouse, type LiveSet } from './live-value';
import { panelStyles } from './panel-styles';
import { pickFile } from './pick-file';
import '../parts/button';
import '../parts/choice-group';
import '../parts/file-thumb';
import '../parts/icon';
import '../parts/note';
import '../parts/point-at';
import type { MhPointAt } from '../parts/point-at';
import '../parts/slider';
import '../parts/switch';
import '../parts/text-field';
import '../parts/veil-slider';
import { poorBackdropNote, type PoorBackdrop } from './poor-backdrop';
import { colourPickStyles, paintSwatches, renderColourPick, swatchOf } from './value-colour';
import { Follows } from './value-slots';

/** What the editor reports: a try-out to show, a theme to keep, or nothing kept. Only where a theme can follow the house: what it follows, null being nothing, with one moment of that to look at, or the devices in its places. */
export interface ValuesPreview { file: ThemeFile; cssFrom: CssFrom; live?: LiveTheme | undefined; slots?: Slots; trial?: Trial | null }
export interface ValuesSave { file: ThemeFile; poor: number; cssFrom: CssFrom; takenIn: boolean; live?: LiveTheme | null; slots?: Slots }

const MOTION_GROUP: Group = 'motion';
const KIND_START = 'kind-';
/** The groups with a value on the list; the others have a button only where the rest is shown as well. */
const LISTED_GROUPS = new Set(CATALOGUE.filter((entry) => entry.listed).map((entry) => entry.group));
const MODES = ['light', 'dark'] as const;
/** What a step holds: the theme, and what it follows. */
interface Made { file: ThemeFile; following: Following }
/** The photo behind the page, whose veil is `VEIL`. */
const PAGE_PHOTO = 'page-photo';
/** What stands there when nobody chose anything. */
const NOTHING_CHOSEN: Readonly<Record<string, string>> = { [PAGE_PHOTO]: 'none', [VEIL]: 'auto' };
/** What headings have when they have the letter of the text. */
const SAME_LETTER = 'initial';
/** A letter of the house as a look has it, in front of the one behind it. */
const OWN_LETTER = new RegExp(`^"${ownFamily('([a-z0-9-]+)')}"`);
const PLACES: readonly FreePlace[] = ['tile', 'section', 'hero', 'page', 'rest', 'popup'];

/** What is pointed at on the dashboard; without a name when own CSS does not reach it. */
interface Pointed { element: Element; name: string | null; states: readonly string[] }

/** The size of a text as a person reads it: kB with one decimal. */
const sizeText = (bytes: number): string => `${(bytes / 1024).toFixed(1)} kB`;

/**
 * "Alle waarden": every value of a theme, for light, dark or both. Starts from a theme with what was adjusted; a
 * try-out until it is saved. The panel draws in Rustig, whatever is changed: the dashboard beside it shows the try-out.
 * Reports `values-preview` with { file } at every change (and with a house what it follows, with the devices in its places), `look-save` with { file, poor }, `values-discard`, and
 * `values-boxes` with { on } to show a line around every box of the dashboard while own CSS is written. Asks for a photo
 * behind the page and for a picture in own CSS with `pick-file`.
 */
export class MhAllValues extends LitElement {
  static override properties = {
    t: { attribute: false },
    file: { attribute: false },
    seed: { type: String },
    mode: { type: String },
    startName: { type: String },
    cssFrom: { type: String },
    takenIn: { type: Boolean },
    otherBytes: { type: Number },
    full: { type: Boolean },
    found: { attribute: false },
    files: { attribute: false },
    poorBackdrop: { attribute: false },
    lamps: { attribute: false },
    house: { attribute: false },
    beside: { attribute: false },
    draft: { state: true },
    following: { state: true },
    trial: { state: true },
    layer: { state: true },
    query: { state: true },
    group: { state: true },
    rest: { state: true },
    picking: { state: true },
    told: { state: true },
    name: { state: true },
    reduced: { state: true },
    typing: { state: true },
    step: { state: true },
    moving: { state: true },
    boxes: { state: true },
    pointing: { state: true },
    piece: { state: true },
  };

  declare t: Translate;
  /** The theme it starts from. */
  declare file: ThemeFile;
  /** The base colour the theme is shown in. */
  declare seed: string;
  /** Light or dark as the device shows it now. */
  declare mode: Mode;
  /** The name of the theme it starts from, for the line at the top. */
  declare startName: string;
  /** Where the CSS of the theme it starts from comes from; written here, it is the house's. */
  declare cssFrom: CssFrom;
  /** It starts from someone else's theme: what is saved is someone else's too. */
  declare takenIn: boolean;
  /** All values, or the step for own CSS. */
  declare step: 'values' | 'css';
  /** Whether to move the CSS to the newest version is being asked: the dashboard shows it as it would be. */
  declare moving: boolean;
  /** A line around every box of the dashboard. */
  declare boxes: boolean;
  /** Pointing at a piece of the dashboard, to hear what own CSS calls it. */
  declare pointing: boolean;
  declare piece: Pointed | null;
  /** Texts of CSS that were taken away whole, with the version they were in: put back, they are what they were. */
  private taken = new Map<string, number>();
  /** Where its CSS is typed: that counts after a pause. */
  private readonly field = new CssField(this, (text, apart) => {
    // apart from what was typed before it and what is typed after it
    if (apart) this.lastField = null;
    this.applyCss(text);
    if (apart) this.lastField = null;
  });
  /** The field being typed in and its text, kept as typed while the value it stands for is shown on the page. */
  declare typing: { field: string; text: string } | null;
  /** What the other themes of the house or this browser take together, for the limit of all together. */
  declare otherBytes: number;
  /** As many themes as there may be already. */
  declare full: boolean;
  /** What was found when the insides own CSS draws were measured on this screen. */
  declare found: readonly InsideOutcome[];
  /** The files of the house, to choose from and for their colours: another object once something of them changed. */
  declare files: FilesContext | undefined;
  /** The open dashboard, when the photo behind it is hard to read on in this look: said here, and mended in its own window. */
  declare poorBackdrop: PoorBackdrop | null;
  /** The places of lights in the theme it starts from, whose colour own CSS can read. */
  declare lamps: readonly string[] | undefined;
  /** The house, when a colour can follow it; without it every value is fixed. */
  declare house: FollowHouse | undefined;
  /** The window that this is in, with the dashboard beside it; without one there is nothing to point at. */
  declare beside: Element | undefined;
  declare draft: ThemeFile;
  /** What the try-out follows, beside its fixed values. */
  declare following: Following;
  /** The one moment that the dashboard shows. */
  declare trial: Trial | null;
  declare layer: ValueLayer;
  declare query: string;
  declare group: Group | null;
  declare rest: boolean;
  /** The colour whose picker is open. */
  declare picking: string | null;
  /** What just changed, for a screen reader. */
  declare told: string;
  declare name: string;
  declare reduced: boolean;

  private steps = createSteps<Made>(null as unknown as Made);
  private started: ThemeFile | null = null;
  private motionQuery: MediaQueryList | null = null;
  private readonly onMotion = (): void => { this.reduced = this.motionQuery?.matches ?? false; };
  private readonly onKey = (event: KeyboardEvent): void => this.key(event);

  constructor() {
    super();
    this.t = dutch;
    this.seed = rustigExpressive.color.defaultSeed;
    this.startName = '';
    this.cssFrom = 'house';
    this.takenIn = false;
    this.step = 'values';
    this.typing = null;
    this.mode = 'light';
    this.otherBytes = 0;
    this.full = false;
    this.found = [];
    this.poorBackdrop = null;
    this.moving = false;
    this.boxes = false;
    this.pointing = false;
    this.piece = null;
    this.layer = 'both';
    this.query = '';
    this.group = 'colour';
    this.rest = false;
    this.picking = null;
    this.told = '';
    this.name = '';
    this.reduced = false;
    this.trial = null;
    new Follows(this, () => Object.values(this.following?.slots ?? {}).map(({ deviceId }) => deviceId));
  }

  /** Whose house it is, for whoever draws again when something of that changes. */
  get ctx(): UiContext {
    return this.house?.ctx as UiContext;
  }

  static override styles = [sharedStyles, panelStyles, cssFieldStyles, colourPickStyles, css`
    /* in the grid of the panel it takes the width it is given, never that of its longest value */
    :host { display: block; min-width: 0; }
    .stack > * { min-width: 0; }
    .stack { display: grid; gap: var(--space-20); }
    .lead, .count { margin: 0 var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    .steps { display: flex; justify-content: flex-end; gap: var(--space-4); margin-top: calc(-1 * var(--space-12)); }
    .groups { display: flex; flex-wrap: wrap; gap: var(--space-8); }
    .group {
      all: unset; box-sizing: border-box; display: inline-flex; align-items: center; min-height: var(--target-min); padding: 0 var(--space-16);
      border-radius: var(--choice-radius); background: var(--choice-bg); color: var(--choice-fg); cursor: pointer;
      font-size: var(--type-label-l-size); font-weight: var(--weight-strong);
      transition: background-color var(--motion-effects), border-radius var(--motion-spatial);
    }
    .group[aria-pressed="true"] { background: var(--choice-on-bg); color: var(--choice-on-fg); border-radius: var(--choice-radius-on); }
    .group:focus-visible, .swatch:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
    .row.changed .label > span { color: var(--c-primary); }
    .row .value { font-family: var(--share-code-font); max-width: 40%; overflow: hidden; text-overflow: ellipsis; }
    .row mh-slider { flex: 1 1 100%; }
    .row mh-text-field, .row mh-veil-slider, .row mh-note { flex: 1 1 100%; }
    .row mh-file-thumb { flex: none; width: var(--sheet-icon-box); height: var(--sheet-icon-box); border-radius: var(--shape-md); background: var(--c-surface-container-high); --files-specimen-size: var(--icon-l); }
    .swatch {
      all: unset; box-sizing: border-box; display: inline-grid; place-items: center; width: var(--target-min); height: var(--target-min); cursor: pointer; border-radius: var(--shape-full);
    }
    .swatch i { display: block; width: var(--swatch-size); height: var(--swatch-size); border-radius: var(--shape-full); background: var(--swatch, transparent); box-shadow: inset 0 0 0 var(--section-menu-divider) var(--c-outline-variant); }
    mh-live-value > .picker { padding: 0; background: none; }
    mh-live-value h3 { margin: 0; }
    /* on a phone what a value follows stands under its name */
    @media (width < ${PHONE_MAX_PX}px) { .follows .label { flex-basis: 100%; } .follows .value { flex: 1; max-width: none; text-align: start; } }
    .actions { display: grid; gap: var(--space-8); }
    .kinds { margin-top: var(--space-4); margin-bottom: var(--space-8); }
    /* the lines that start to work, a few at a time: the rest is scrolled to */
    .new-lines {
      display: grid; max-height: calc(8 * var(--type-body-s-size) * var(--type-body-s-line)); overflow: auto; padding: var(--space-10) var(--space-14); border-radius: var(--sheet-cell-radius); background: var(--sheet-row-bg);
      font-family: var(--share-code-font); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line);
    }
    .new-lines:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
    .new-lines li { display: flex; gap: var(--space-12); }
    .new-lines .num { flex: none; width: var(--space-32); text-align: end; color: var(--c-on-surface-variant); }
    /* what of the dashboard is beside the window */
    .over { position: fixed; inset: 0 auto 0 0; width: var(--_to); }
    .new-lines code { font: inherit; white-space: pre-wrap; overflow-wrap: anywhere; min-width: 0; }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    this.motionQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
    this.motionQuery?.addEventListener?.('change', this.onMotion);
    this.onMotion();
    this.addEventListener('keydown', this.onKey);
  }

  /** Where the CSS of the try-out comes from now: the text it started with is still whose it was, in every version. */
  private get draftCssFrom(): CssFrom {
    return this.draft.css?.text === this.file.css?.text ? this.cssFrom : 'house';
  }

  override disconnectedCallback(): void {
    this.field.drop();
    this.stopPointing();
    this.motionQuery?.removeEventListener?.('change', this.onMotion);
    this.removeEventListener('keydown', this.onKey);
    super.disconnectedCallback();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('files')) this.lights.again();
    if (changed.has('file') && this.file && this.file !== this.started) {
      this.started = this.file;
      this.draft = { ...this.file, values: this.file.values ?? {} };
      const { live, slots = {} } = this.house ?? {};
      this.following = { live, slots, first: slots };
      this.trial = null;
      this.steps = createSteps<Made>({ file: this.draft, following: this.following });
      this.field.text = this.file.css?.text ?? '';
      this.taken.clear();
      this.moving = false;
      this.stopPointing();
      this.step = 'values';
    }
  }

  protected override updated(): void {
    paintSwatches(this.renderRoot);
    this.laySide();
  }

  private emit(type: string, detail: unknown = null): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  /** A new state of the try-out: kept as a step, shown on the dashboard. */
  private change(next: ThemeFile, field: string | null = null, following = this.following): void {
    if (next === this.draft && following === this.following) return;
    this.draft = next;
    this.following = following;
    if (field !== null && field === this.lastField) this.steps.replace({ file: next, following });
    else this.steps.push({ file: next, following });
    this.lastField = field;
    this.told = '';
    this.preview();
  }

  private setOne(name: string, raw: string | null, field: string | null = null): void {
    if (field === null) this.typing = null;
    const values = setValue(this.draft.values ?? {}, this.layer, name, raw);
    const following = raw === null ? withFollowed(this.following, this.layer, name, null) : this.following;
    if (values === this.draft.values && following === this.following) return;
    this.change({ ...this.draft, values }, field, following);
    const entry = entryOf(name);
    const words = entry ? wordsOf(entry, this.t) ?? name : name;
    // of a photo and a veil what is there now: their button for nothing chosen may as well take a value out as put one in
    const now = raw === null && Object.hasOwn(NOTHING_CHOSEN, name) ? this.shownNow(name, this.tokens()) : raw;
    this.told = this.t('values.changedTo', { name: words, value: now === null ? this.t('values.reset') : entry ? this.said(entry, now) : now });
  }

  /** What a value follows from now on. Fixed where light and dark would go on with what both follow: its fixed value is said there. */
  private follow(name: string, shown: string, { value, slots, field }: LiveSet): void {
    const { draft, layer } = this;
    const following = withFollowed(this.following, layer, name, value, slots);
    const goesOn = value === null && followedAt(following.live, draft.values, layer, name) !== null;
    this.change(goesOn ? { ...draft, values: setValue(draft.values ?? {}, layer, name, shown) } : draft, field ?? null, following);
    this.told = this.t('values.changedTo', { name: wordsOf(entryOf(name)!, this.t) ?? name, value: value ? followWords(value, following.slots, this.ctx) : shown });
  }

  /** The field a step came from: typing on in it changes that step. */
  private lastField: string | null = null;

  /** What is typed counts as soon as it is a value of the kind; a number without a unit gets the unit of the kind. */
  private typed(entry: Entry, field: string, text: string): void {
    this.typing = { field, text };
    const kind = entry.kind;
    const unit = kind.kind === 'size' || kind.kind === 'sizes' ? kind.unit : kind.kind === 'corner' ? 'px' : '';
    const raw = unit && /^\s*-?[\d.]+\s*$/.test(text) ? `${text.trim()}${unit}` : text;
    if (raw.trim() === ownValue(this.draft.values, this.layer, entry.name)) return;
    this.setOne(entry.name, raw, field);
  }

  /** What a field shows: what is being typed in it, or the value. */
  private fieldText(field: string, shown: string): string {
    return this.typing?.field === field ? this.typing.text : shown;
  }

  private undo(): void {
    this.go('undo');
  }

  private redo(): void {
    this.go('redo');
  }

  /** A step back or forward, with the CSS that was typed until now as the last one. */
  private go(way: 'undo' | 'redo'): void {
    if (this.moving) { this.stay(); return; }
    this.typing = null;
    this.field.flush();
    this.lastField = null;
    const state = this.steps[way]();
    if (!state) return;
    this.draft = state.file;
    this.following = state.following;
    this.field.text = this.draft.css?.text ?? '';
    this.preview();
  }

  /** The dashboard shows the try-out as it is now, or as it would be. */
  private preview(file: ThemeFile = this.draft): void {
    const { live, slots } = this.following;
    const tried = this.trial && followedAt(live, file.values, this.trial.layer, this.trial.name);
    // what is no longer there is not looked at any more either
    if (!tried || !(LIVE_MOMENTS[tried.value.source] as readonly string[]).includes(this.trial!.moment)) this.trial = null;
    this.emit('values-preview', { file, cssFrom: this.draftCssFrom, ...(this.house ? { live, slots, trial: this.trial } : {}) } satisfies ValuesPreview);
  }

  private key(event: KeyboardEvent): void {
    const target = event.composedPath()[0];
    // a text field keeps its own undo
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
    if (!(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (key === 'z' && !event.shiftKey) { event.preventDefault(); this.undo(); }
    else if ((key === 'z' && event.shiftKey) || key === 'y') { event.preventDefault(); this.redo(); }
  }

  private get changedMode(): Mode { return this.layer === 'both' ? this.mode : this.layer; }

  /** The tokens of the try-out in the mode that is changed (both: the mode of the device). */
  private tokens(style = styleOf(this.draft)): Record<string, string> {
    return computeLook(style, { seed: this.seed, mode: this.changedMode, density: 'comfortable' }, false);
  }

  override render() {
    if (!this.draft) return nothing;
    if (this.step === 'css') return this.renderCss();
    const t = this.t;
    const tokens = this.tokens();
    const rows = shownRows({ group: this.query.trim() ? null : this.group, query: this.query, rest: this.rest, t }).filter(({ name }) => this.matters(name, tokens));
    const listed = rows.filter((entry) => entry.listed);
    const others = rows.filter((entry) => !entry.listed);
    const poor = this.measured().poor;
    const unused = this.unusedCount();
    return html`<div class="stack">
      <p class="lead">${t('values.lead', { name: this.startName || this.file.name || t('theme.style.rustig') })}</p>
      ${this.renderSteps()}
      <section><h3>${t('values.start')}</h3>
        <mh-choice-group label=${t('values.start')} .value=${this.draft.base === EMPTY_BASE ? 'leeg' : 'theme'}
          .options=${[{ id: 'theme', label: t('values.start.theme') }, { id: 'leeg', label: t('values.start.leeg') }]}
          @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.startFrom(e.detail.value); }}></mh-choice-group></section>
      <mh-text-field label=${t('values.search')} icon="search" .value=${this.query}
        @input=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.query = e.detail?.value ?? ''; }}></mh-text-field>
      <section><h3>${t('values.layer')}</h3>
        <mh-choice-group label=${t('values.layer')} .value=${this.layer}
          .options=${[{ id: 'light', label: t('theme.mode.light') }, { id: 'dark', label: t('theme.mode.dark') }, { id: 'both', label: t('values.layer.both') }]}
          @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.layer = e.detail.value as ValueLayer; }}></mh-choice-group></section>
      <div class="groups" role="group" aria-label=${t('values.groups')}>
        ${GROUPS.filter((group) => this.rest || (group !== 'other' && LISTED_GROUPS.has(group))).map((group) => html`<button class="group" aria-pressed=${this.group === group && !this.query.trim() ? 'true' : 'false'}
          @click=${() => { this.group = group; this.query = ''; }}>${t(`values.group.${group}` as MessageKey)}</button>`)}
      </div>
      ${this.group === MOTION_GROUP && this.reduced ? html`<mh-note icon="info">${t('values.motion')}</mh-note>` : nothing}
      ${rows.length === 0 ? html`<p class="lead">${t('values.none')}</p>` : nothing}
      <ul class="rows">${listed.map((entry) => this.renderRow(entry, tokens))}</ul>
      <div class="row"><span class="label">${t('values.rest')}</span>
        <mh-switch label=${t('values.rest')} ?checked=${this.rest} @change=${(e: CustomEvent<{ checked: boolean }>) => { e.stopPropagation(); this.rest = e.detail.checked; }}></mh-switch></div>
      ${others.length > 0 ? html`<section><h3>${t('values.restHeading')}</h3><ul class="rows">${others.map((entry) => this.renderRow(entry, tokens))}</ul></section>` : nothing}
      ${this.renderPoor(poor)}
      ${poorBackdropNote(this.poorBackdrop, t)}
      ${this.measured().danger ? nothing : html`<mh-note icon="warning">${t('values.danger')}</mh-note>`}
      ${unused > 0 ? html`<mh-note icon="info">${t('values.unused', { count: unused })}</mh-note>` : nothing}
      <section><h3>${t('css.advanced')}</h3>
        <mh-button class="css-open" variant="tonal" block @click=${() => this.openCss()}><mh-icon name="code"></mh-icon>${t('css.button')}</mh-button></section>
      <mh-text-field label=${t('adjust.name')} .value=${this.name} placeholder=${t('adjust.defaultName')} maxlength=${LIMITS_LOOKS.nameLength}
        @input=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.name = e.detail?.value ?? ''; }}></mh-text-field>
      <p class="count">${t('values.changed', { count: changedCount(this.draft, this.following.live) })}</p>
      ${this.renderSave()}
      <p class="unseen" aria-live="polite">${this.told}</p>
    </div>`;
  }

  private get pictures(): Pictures {
    return picturesOf(this.files?.source.view().files ?? []);
  }

  /** How light the photos of the house are that the theme draws behind the page. */
  private readonly lights = photoLights(() => { this.measuredFor = null; this.requestUpdate(); });
  private poorOf(file: ThemeFile): PoorPlace[] {
    return poorList(file, this.seed, lightByName(this.files?.find, this.lights));
  }

  /** What is hard to read and whether danger stands out: worked out once per state of the try-out and of the files, not per key. */
  private measuredFor: { draft: ThemeFile; seed: string; files: FilesContext | undefined; poor: PoorPlace[]; danger: boolean } | null = null;
  private measured(): { poor: PoorPlace[]; danger: boolean } {
    if (this.measuredFor?.draft !== this.draft || this.measuredFor.seed !== this.seed || this.measuredFor.files !== this.files) {
      this.measuredFor = { draft: this.draft, seed: this.seed, files: this.files, poor: this.poorOf(this.draft), danger: dangerClear(this.draft, this.seed, this.pictures) };
    }
    return this.measuredFor;
  }

  /** CSS of a newer app is only read here: its text and its number stay. */
  private get cssNewer(): boolean {
    return (this.draft.css?.version ?? 0) > PARTS_VERSION;
  }

  /** The version a text is in: CSS that is there keeps its own until it is moved, what is written anew has the newest. */
  private versionOf(text: string): number {
    const now = this.draft.css?.version ?? PARTS_VERSION;
    return Math.min(now, this.taken.get(text) ?? now);
  }

  private applyCss(text: string): void {
    const { css: old, ...rest } = this.draft;
    const next: ThemeFile = text.trim() === '' ? rest : { ...rest, format: 2, css: { version: this.versionOf(text), text } };
    if ((old?.text ?? '') === (next.css?.text ?? '')) return;
    if (old && !next.css) this.taken.set(old.text, old.version);
    this.change(next, 'css');
  }

  // ----- to the newest version -----

  /** The try-out with its CSS in the newest version, letter for letter the same. */
  private get moved(): ThemeFile {
    return { ...this.draft, format: 2, css: { version: PARTS_VERSION, text: this.draft.css?.text ?? '' } };
  }

  private askMove(): void {
    this.field.flush();
    if (this.draft.css?.version !== 1) return;
    this.stopPointing();
    this.moving = true;
    this.preview(this.moved);
    void this.focusOn('.move-no');
  }

  /** Not moving: everything as it was before it was asked. */
  private stay(): void {
    if (!this.moving) return;
    this.moving = false;
    this.preview();
    void this.focusOn('.move');
  }

  private move(): void {
    const next = this.moved;
    this.moving = false;
    this.taken.clear();
    this.lastField = null;
    this.change(next);
    void this.focusOn('.undo');
  }

  /** The focus on what took the place of the button that had it. */
  private async focusOn(selector: string): Promise<void> {
    await this.updateComplete;
    this.shadowRoot?.querySelector<HTMLElement>(selector)?.focus();
  }

  // ----- the step for own CSS -----

  private showBoxes(on: boolean): void {
    if (on === this.boxes) return;
    this.boxes = on;
    this.emit('values-boxes', { on });
  }

  /** The focus comes along to the beginning of the step, and with it what is shown of it. */
  private openCss(): void {
    this.step = 'css';
    void this.focusOn('.css-back');
  }

  private leaveCss(): void {
    this.field.flush();
    this.stay();
    this.stopPointing();
    this.showBoxes(false);
    this.step = 'values';
    void this.focusOn('.css-open');
  }

  // ----- pointing at a piece of the dashboard -----

  /** Nothing is beside a window that comes from below. */
  private get mayPoint(): boolean {
    return this.beside !== undefined && phoneMedia()?.matches !== true && !this.moving && !this.cssNewer;
  }

  /** What takes the taps while there is pointing. */
  private get plane(): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>('.over');
  }

  /** The page was scrolled, or it has another size: a piece has another place, and its edge goes along. */
  private readonly onMoved = (): void => {
    if (!this.mayPoint) { this.stopPointing(); return; }
    this.laySide();
    const point = this.renderRoot.querySelector('mh-point-at');
    if (point) point.rect = this.pieceRect();
  };

  /** The plane goes as far as the window that is beside it. */
  private laySide(): void {
    this.plane?.style.setProperty('--_to', pixels(this.closest('mh-sheet')?.panel?.getBoundingClientRect().left ?? 0));
  }

  private startPointing(): void {
    if (!this.mayPoint) { this.requestUpdate(); return; }
    this.pointing = true;
    window.addEventListener('scroll', this.onMoved, true);
    window.addEventListener('resize', this.onMoved);
  }

  private stopPointing(): void {
    window.removeEventListener('scroll', this.onMoved, true);
    window.removeEventListener('resize', this.onMoved);
    this.pointing = false;
    this.piece = null;
  }

  /** Whoever stops was on the plane, and that goes. */
  private endPointing(): void {
    this.stopPointing();
    void this.focusOn('.point');
  }

  /** A second tap on the same piece chooses it. */
  private pointTo({ x, y }: { x: number; y: number }): void {
    const { left, top } = this.plane!.getBoundingClientRect();
    const [window, ...at] = [this.beside!, left + x, top + y] as const;
    const piece = pieceAt(window, ...at, this.versionOf(this.field.text));
    if (piece && piece.element === this.piece?.element) { void this.choosePiece(); return; }
    const [element] = pathBeside(window, ...at);
    this.piece = piece ?? (element instanceof Element ? { element, name: null, states: [] } : null);
  }

  private pointOn(to: 'next' | 'previous'): void {
    const all = piecesBeside(this.beside!, this.plane!.getBoundingClientRect(), this.versionOf(this.field.text));
    const now = all.findIndex(({ element }) => element === this.piece?.element);
    this.piece = all[to === 'next' ? Math.min(now + 1, all.length - 1) : now < 0 ? all.length - 1 : Math.max(now - 1, 0)] ?? null;
  }

  /** To the rule there is for this piece, or an empty one at the end, with the cursor in it. */
  private async choosePiece(): Promise<void> {
    const name = this.piece?.name;
    if (!name) return;
    this.stopPointing();
    const isNew = ruleAt(this.field.text, name) === null;
    if (isNew) this.field.addRule(name);
    await this.updateComplete;
    const area = this.renderRoot.querySelector<HTMLTextAreaElement>('textarea.css');
    if (!area) return;
    const at = isNew ? area.value.lastIndexOf('\n}') : ruleAt(area.value, name)!;
    area.setSelectionRange(at, at);
    area.focus();
  }

  /** Where the piece is on the plane; a piece that went has no place. */
  private pieceRect(): MhPointAt['rect'] {
    const { piece, plane } = this;
    if (!piece?.element.isConnected || !plane) return null;
    const [{ left, top }, { x, y, width, height }] = [plane.getBoundingClientRect(), piece.element.getBoundingClientRect()];
    return { x: x - left, y: y - top, width, height };
  }

  private renderPlane() {
    const { t, piece } = this;
    if (!this.pointing) return nothing;
    // what it says is for here alone
    const heard = <D>(does: (detail: D) => void) => (event: CustomEvent<D>): void => { event.stopPropagation(); does(event.detail); };
    return html`<div class="over"><mh-point-at .t=${t} .rect=${this.pieceRect()} .label=${!piece ? '' : piece.name === null ? t('pointAt.noPart') : t('pointAt.part', { name: piece.name })}
      .detail=${piece?.states.length ? t('pointAt.partState', { states: piece.states.join(', ') }) : ''} @point=${heard<{ x: number; y: number }>((at) => this.pointTo(at))}
      @move=${heard<{ to: 'next' | 'previous' }>(({ to }) => this.pointOn(to))} @choose=${heard(() => void this.choosePiece())} @stop=${heard(() => this.endPointing())}></mh-point-at></div>`;
  }

  // ----- files of the house in own CSS -----

  private insertFile(kind: 'picture' | 'font'): Promise<void> {
    const { started } = this;
    return this.field.addFile(kind, () => this.started === started);
  }

  /**
   * The files that the CSS names, as the dashboard shows them, with how many photos lie there in full at once, that of the theme
   * among them. One that is on its way is there; as long as nobody knows what there is, nothing is missing.
   */
  private cssFiles(): { assets: CssAssets; large: () => number } {
    const { source } = this.files ?? {};
    const whole = new Set<string>();
    return {
      assets: cssAssets(this.files, ({ id }) => whole.add(id)),
      large: () => {
        // of the one by day and the one at night only one is there at a time
        if (whole.size === 0) return 0;
        const find = createFileLookup(source!);
        const style = styleOf(this.draft);
        const behind = MODES.map((mode) => find(themePhoto(style, mode)?.file ?? '', 'photo')?.info.id);
        return whole.size + (behind.some((id) => id !== undefined && !whole.has(id)) ? 1 : 0);
      },
    };
  }

  private renderCss() {
    const t = this.t;
    // under the question it is about the CSS as it would be, as the dashboard shows it; whoever writes it allows all there is,
    // so what the first version says is not allowed yet never will be
    const version = this.moving ? PARTS_VERSION : this.versionOf(this.field.text);
    const { assets, large } = this.cssFiles();
    const { messages } = sanitizeCss(this.field.text, { list: 'wide', keyframes: 'k', version, assets });
    const photos = large();
    const others = [...(photos > 1 ? [t('css.filesMany', { n: photos })] : []), ...this.fell()];
    // of what counts now: while there is typing that is what was there before it
    const { css } = this.moving ? this.moved : this.draft;
const fake = css !== undefined && looksOnPage(styleOf(this.draft), this.changedMode).some((style) => cssFakesAlarm(css.text, this.tokens(style), css.version, this.pictures));
    const phone = phoneMedia()?.matches === true;
    const { mayPoint, pointing } = this;
    const mayInsert = this.hasFiles && !this.moving && !this.cssNewer && version >= FREES_FROM;
    return html`<div class="stack">
      <div><mh-button class="css-back" variant="text" @click=${() => this.leaveCss()}><mh-icon name="arrow_back"></mh-icon>${t('css.back')}</mh-button></div>
      <p class="lead">${t('css.lead')}</p>
      ${this.renderSteps()}
      ${phone ? html`<mh-note icon="info">${t('css.phone')}</mh-note>` : nothing}
      ${this.cssNewer ? html`<mh-note icon="info">${t('css.newer')}</mh-note>` : nothing}
      ${this.renderMove(version, fake)}
      ${this.field.render(t, this.moving || this.cssNewer)}
      ${!mayPoint && !mayInsert ? nothing : html`<div class="actions">
        ${mayPoint ? html`<mh-button class="point" variant="tonal" block @click=${() => { if (pointing) this.endPointing(); else this.startPointing(); }}><mh-icon name=${pointing ? 'close' : 'ads_click'}></mh-icon>${t(pointing ? 'pointAt.stop' : 'pointAt.start')}</mh-button>` : nothing}
        ${mayInsert ? html`<mh-button class="insert-file" variant="tonal" block @click=${() => { void this.insertFile('picture'); }}><mh-icon name="folder"></mh-icon>${t('css.insertFile')}</mh-button>
          <mh-button class="insert-font" variant="tonal" block @click=${() => { void this.insertFile('font'); }}><mh-icon name="text_fields"></mh-icon>${t('files.pick.font')}</mh-button>` : nothing}</div>`}
      ${this.renderPlane()}
      ${fake && !this.moving ? html`<mh-note icon="warning">${t('css.fake')}</mh-note>` : nothing}
      ${cssMessages([...messages.map(({ line, detail, kind }) => t('css.line', { line, detail, reason: t(`css.reason.${kind === 'not-allowed' ? 'never' : kind}` as MessageKey) })), ...others], t)}
      <div class="row"><span class="label">${t('css.boxes')}<small>${t('css.boxesHelp')}</small></span>
        <mh-switch label=${t('css.boxes')} ?checked=${this.boxes} @change=${(e: CustomEvent<{ checked: boolean }>) => { e.stopPropagation(); this.showBoxes(e.detail.checked); }}></mh-switch></div>
      ${this.renderParts(version)}
    </div>`;
  }

  /**
   * CSS of the first version can become one of the newest, after a look at what then starts to work. `fake`: plain tiles
   * would look like an alarm.
   */
  private renderMove(version: number, fake: boolean) {
    const t = this.t;
    if (!this.moving) {
      if (version !== 1 || this.draft.css === undefined) return nothing;
      return html`<div class="actions"><p class="lead">${t('css.upgradeLead')}</p>${this.hasFiles ? html`<p class="lead">${t('css.filesVersion')}</p>` : nothing}
        <mh-button class="move" variant="tonal" block @click=${() => this.askMove()}>${t('css.upgrade')}</mh-button></div>`;
    }
    const text = this.draft.css?.text ?? '';
    const typed = text.split('\n');
    const lines = newLines(text, this.draftCssFrom === 'other' ? 'narrow' : 'wide');
    return html`<div class="actions" role="group" aria-labelledby=${`move-lead ${fake ? 'move-fake ' : ''}move-new`}>
      <p class="lead" id="move-lead">${t('css.upgradeLead')}</p>
      ${fake ? html`<mh-note id="move-fake" icon="warning">${t('css.fake')}</mh-note>` : nothing}
      <p class="lead" id="move-new">${t(lines.length > 0 ? 'css.upgradeNew' : 'css.upgradeNone')}</p>
      ${lines.length > 0 ? html`<ul class="new-lines" tabindex="0" aria-labelledby="move-new">${lines.map((line) => html`<li><span class="num">${line}</span><code>${typed[line - 1]}</code></li>`)}</ul>` : nothing}
      <mh-button block @click=${() => this.move()}>${t('css.upgradeYes')}</mh-button>
      <mh-button class="move-no" variant="text" block @click=${() => this.stay()}>${t('css.upgradeNo')}</mh-button>
    </div>`;
  }

  /** What did not fit inside the boxes, once per kind and reason. */
  private fell(): string[] {
    const t = this.t;
    const kindOf = (kind: string): string => (KIND_STATES.includes(`${KIND_START}${kind}`) || kind === 'hero' ? t(`css.kind.${kind}` as MessageKey) : kind);
    return [...new Set(this.found.filter(({ found }) => found !== 'ok').map(({ kind, found }) => t(`css.fell.${found}` as MessageKey, { kind: kindOf(kind) })))];
  }

  /** The parts there are in a version; from the second on apart from those inside a box, and with the kinds of tiles. */
  private renderParts(version: number) {
    const t = this.t;
    const list = (names: readonly string[]) => cssNames(names.map((name) => ({ name, words: t(`css.part.${name}` as MessageKey) })), t, this.cssNewer ? null : (name) => { if (!this.moving) this.field.addRule(name); }, this.moving);
    if (version === 1) return html`<section><h3>${t('css.parts')}</h3><p class="lead">${t('css.states')}</p>${list(PART_NAMES_1)}</section>`;
    const lamps = [...new Set([...(this.lamps ?? []), ...liveSlots(this.following.live).flatMap(({ name, for: what }) => (what === 'lamp' ? [name] : []))])];
    const kinds = KIND_STATES.map((name) => `${name} (${t(`css.kind.${name.slice(KIND_START.length)}` as MessageKey)})`).join(', ');
    return html`<section><h3>${t('css.parts')}</h3><p class="lead">${t('css.states')}</p><p class="lead kinds">${t('css.kinds', { kinds })}</p><p class="lead">${t('css.widgets')}</p>
        ${list(PART_NAMES.filter((name) => placeOf(name) === null))}
        ${lamps.length > 0 ? cssNames(lamps.map((slot) => ({ name: liveLampName(slot), words: t('css.liveLamp') })), t, null) : nothing}</section>
      <section><h3>${t('css.inside')}</h3>${list(PLACES.flatMap((place) => PART_NAMES.filter((name) => placeOf(name) === place)))}</section>`;
  }

  /** Undoing takes back what was typed last as well, also when it does not count yet. */
  private renderSteps() {
    const t = this.t;
    const canUndo = this.steps.canUndo || this.field.waits;
    return html`<div class="steps">
      <mh-button class="undo" variant="icon" label=${t('values.undo')} ?disabled=${this.moving || !canUndo} @click=${() => this.undo()}><mh-icon name="undo"></mh-icon></mh-button>
      <mh-button variant="icon" label=${t('values.redo')} ?disabled=${this.moving || !this.steps.canRedo} @click=${() => this.redo()}><mh-icon name="redo"></mh-icon></mh-button>
    </div>`;
  }

  /** Names a newer version wrote that this one does not know: kept, never used. A choice of the theme is none of the values here. */
  private unusedCount(): number {
    const values = this.draft.values ?? {};
    return Object.values(values).reduce((sum, layer) => sum + Object.keys(layer ?? {}).filter((name) => !entryOf(name) && !isPickName(name)).length, 0);
  }

  private startFrom(choice: string): void {
    const base = choice === 'leeg' ? EMPTY_BASE : this.file.base === EMPTY_BASE ? 'rustig' : this.file.base;
    if (base === this.draft.base) return;
    this.change({ ...this.draft, base, format: 2 });
  }

  private renderRow(entry: Entry, tokens: Record<string, string>) {
    const t = this.t;
    const words = wordsOf(entry, t);
    const own = ownValue(this.draft.values, this.layer, entry.name);
    const shown = this.shownNow(entry.name, tokens);
    const { house, following: { live, slots } } = this;
    const followed = house ? followedAt(live, this.draft.values, this.layer, entry.name) : null;
    const untouched = own === null && followed?.at !== this.layer;
    const label = words ?? entry.name;
    const veils = entry.name === VEIL && this.photoModes().length > 0;
    const photo = entry.name === PAGE_PHOTO ? this.photoOf(shown) : undefined;
    // a photo and a veil have a button of their own for nothing chosen: often that is what putting back does as well
    const twice = (entry.name === PAGE_PHOTO || veils) && own !== NOTHING_CHOSEN[entry.name] && this.unsaid(entry.name) === null;
    return html`<li class="row ${untouched ? '' : 'changed'}${followed ? ' follows' : ''}">
      ${photo ? html`<mh-file-thumb .info=${photo} .files=${this.files} ?off=${!this.files?.find(shown, 'photo')}></mh-file-thumb>` : nothing}
      <div class="label"><span>${label}</span>${words ? html`<code>${entry.name}</code>` : nothing}</div>
      ${entry.kind.kind === 'colour' || veils ? nothing : html`<span class="value">${this.said(entry, shown)}</span>`}
      ${entry.kind.kind === 'colour' ? html`<span class="value">${followed ? followWords(followed.value, slots, house!.ctx) : shown}</span>
        <button class="swatch" aria-expanded=${this.picking === entry.name ? 'true' : 'false'} aria-label=${t('values.pick', { name: label })}
          @click=${() => { this.picking = this.picking === entry.name ? null : entry.name; }}><i data-colour=${followed ? followSwatch(followed.value, { name: entry.name, file: this.draft, seed: this.seed, mode: this.changedMode, shown, tokens }, slots, house!.ctx) : swatchOf(shown, tokens)}></i></button>` : nothing}
      ${untouched || twice ? nothing : html`<mh-button variant="text" small label=${t('values.resetName', { name: label })} @click=${() => this.setOne(entry.name, null)}>
        <mh-icon name="restart_alt"></mh-icon>${t('values.reset')}</mh-button>`}
      ${this.renderControl(entry, label, shown, tokens)}
    </li>`;
  }

  private renderControl(entry: Entry, label: string, shown: string, tokens: Record<string, string>) {
    const t = this.t;
    const kind = entry.kind;
    if (kind.kind === 'fixed') return nothing;
    if (kind.kind === 'asset') return this.renderPhoto(entry.name, shown);
    if (entry.name === VEIL) return this.photoModes().length > 0 ? this.renderVeil(label, shown) : nothing;
    if (kind.kind === 'colour') return this.picking === entry.name ? this.renderPicker(entry, label, shown, tokens) : nothing;
    if (kind.kind === 'choice' || kind.kind === 'letter') {
      return html`<div class="options" role="group" aria-label=${label}>${kind.also.map((option) => html`<button class="option"
        aria-pressed=${option === shown ? 'true' : 'false'} @click=${() => this.setOne(entry.name, option)}>${kind.kind === 'letter' && option === SAME_LETTER ? t('style.same') : option.split(',')[0]!.replace(/"/g, '')}</button>`)}</div>`;
    }
    const fraction = fractionOf(kind, shown);
    return html`${fraction === null ? nothing : html`<mh-slider label=${label} .fraction=${fraction} valueText=${shown}
        @commit=${(e: CustomEvent<{ fraction: number }>) => { e.stopPropagation(); const value = valueAt(kind, e.detail.fraction); if (value) this.setOne(entry.name, value); }}></mh-slider>`}
      <mh-text-field quiet label=${`${label}: ${t('values.value')}`} .value=${this.fieldText(entry.name, shown)}
        @input=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.typed(entry, entry.name, e.detail?.value ?? ''); }}></mh-text-field>`;
  }

  // ----- the photo behind the page, and its veil -----

  /** What a name shows in the layer that is changed: what is said of it there, or what the theme makes of it. A veil of light or dark alone is not the one for both. */
  private shownNow(name: string, tokens: Record<string, string>): string {
    const own = ownValue(this.draft.values, this.layer, name);
    return own ?? (name === VEIL && this.layer === 'both' ? NOTHING_CHOSEN[VEIL] : tokens[`--${name}`]) ?? '';
  }

  /** What to say of a photo or a veil so that nothing is chosen: the word for that where what was said for both would show, else nothing (null). */
  private unsaid(name: string): string | null {
    const nothingChosen = NOTHING_CHOSEN[name]!;
    const under = this.layer === 'both' ? null : ownValue(this.draft.values, 'both', name);
    return (under ?? nothingChosen) === nothingChosen ? null : nothingChosen;
  }

  /** A value as a person reads it. */
  private said({ kind, name }: Entry, shown: string): string {
    if (kind.kind === 'fixed') return this.t('values.fixed');
    if (kind.kind === 'letter') return this.letterSaid(shown);
    if (name === PAGE_PHOTO) return this.photoOf(shown)?.name ?? assetName(shown) ?? this.t('values.noPhoto');
    return name === VEIL && shown === NOTHING_CHOSEN[VEIL] ? this.t('values.veilAuto') : shown;
  }

  /** The name of a letter: one that comes with the app, or a file of the house. That of headings can say that it is the one of the text. */
  private letterSaid(shown: string): string {
    if (shown === SAME_LETTER) return this.t('style.same');
    const bundled = BUNDLED_LETTERS.find((letter) => LETTER_STACKS[letter] === shown);
    return bundled ? this.t(`style.letter.${bundled}` as MessageKey) : assetName(shown) ?? OWN_LETTER.exec(shown)?.[1] ?? shown;
  }

  private get hasFiles(): boolean {
    return this.files !== undefined && this.files.source.where !== 'none';
  }

  /** What the house has under the name of a photo, also when it cannot be shown. */
  private photoOf(ref: string): SeenFile | undefined {
    const name = assetName(ref);
    return name === null ? undefined : this.files?.source.view().files.find((file) => file.kind === 'photo' && (file.name === name || file.aliases.includes(name)));
  }

  /** The modes, of those that are changed, with a photo behind the page that can be shown. */
  private photoModes(): Mode[] {
    const style = styleOf(this.draft);
    return MODES.filter((mode) => {
      const photo = (this.layer === 'both' || this.layer === mode) && themePhoto(style, mode);
      return photo && !!this.files?.find(photo.file, 'photo');
    });
  }

  /** The modes that the veil which is changed counts in: with a photo, and for both not where light or dark has one of its own. */
  private veilModes(): Mode[] {
    return this.photoModes().filter((mode) => this.layer !== 'both' || ownValue(this.draft.values, mode, VEIL) === null);
  }

  /** Whether there is something to do with a value here: a photo asks for files and a veil for a photo, but what is said of them can always be taken away. */
  private matters(name: string, tokens: Record<string, string>): boolean {
    if (!Object.hasOwn(NOTHING_CHOSEN, name) || ownValue(this.draft.values, this.layer, name) !== null) return true;
    return name === VEIL ? this.photoModes().length > 0 : this.hasFiles || assetName(this.shownNow(name, tokens)) !== null;
  }

  private async choosePhoto(name: string): Promise<void> {
    const { started } = this;
    const ref = await pickFile(this, 'photo');
    // another theme by now
    if (ref === null || !this.isConnected || this.started !== started || ref === ownValue(this.draft.values, this.layer, name)) return;
    this.setOne(name, ref);
  }

  private renderPhoto(name: string, shown: string) {
    const t = this.t;
    const ref = assetName(shown);
    const photo = this.photoOf(shown);
    const missing = ref !== null && !photo && this.files?.source.why() === null;
    // the photo of light or dark alone is not taken away by what is said for both
    const taken = ref !== null && (this.layer !== 'both' || ownValue(this.draft.values, 'both', name) !== null);
    return html`${missing || photo?.lost ? html`<mh-note icon="info">${t(photo?.lost ? `files.lost.${photo.lost}` : 'backdrop.missing')}</mh-note>` : nothing}
      <div class="options">
        ${this.hasFiles ? html`<mh-button class="choose-photo" variant="tonal" small @click=${() => { void this.choosePhoto(name); }}>${t('values.choosePhoto')}</mh-button>` : nothing}
        ${taken ? html`<mh-button variant="text" small @click=${() => { this.setOne(name, this.unsaid(name)); void this.focusOn('.choose-photo'); }}>${t('values.noPhoto')}</mh-button>` : nothing}</div>`;
  }

  /** The weakest veil that text reads on in these modes, as far as it is known. */
  private leastVeil(modes: readonly Mode[]): Partial<Record<Mode, number | null>> {
    const style = styleOf(this.draft);
    const light = lightByName(this.files?.find, this.lights);
    return Object.fromEntries(modes.flatMap((mode) => {
      const photo = themePhoto(style, mode);
      const map = photo && light(photo.file);
      return map ? [[mode, veilUnder(map, coloursOn(overPhoto(style), this.seed, mode), 'page')]] : [];
    }));
  }

  private renderVeil(label: string, shown: string) {
    const t = this.t;
    const chosen = shown === NOTHING_CHOSEN[VEIL] ? null : Number.parseFloat(shown);
    const byItself = (): void => this.setOne(VEIL, this.unsaid(VEIL));
    const modes = this.veilModes();
    // as the device shows it now, or as it is in the other mode when it counts there alone
    const mode = modes.includes(this.mode) ? this.mode : modes[0];
    return html`<mh-veil-slider .t=${t} .value=${chosen} .least=${this.leastVeil(modes)} mode=${mode ?? this.mode} ?idle=${mode === undefined}
        @slide=${(e: Event) => { e.stopPropagation(); }} @commit=${(e: CustomEvent<{ value: number }>) => { e.stopPropagation(); this.setOne(VEIL, `${e.detail.value}%`); }}
        @auto=${(e: Event) => { e.stopPropagation(); byItself(); }}></mh-veil-slider>
      <div class="options" role="group" aria-label=${label}><button class="option" aria-pressed=${chosen === null ? 'true' : 'false'} @click=${byItself}>${t('values.veilAuto')}</button></div>`;
  }

  private renderPicker(entry: Entry, label: string, shown: string, tokens: Record<string, string>) {
    const { name, kind } = entry;
    const field = `${name}:hex`;
    const pick = renderColourPick({ t: this.t, label, shown, tokens, plain: kind.kind === 'colour' && kind.plain === true, typing: this.typing?.field === field ? this.typing.text : null,
      choose: (raw) => this.setOne(name, raw), type: (text) => this.typed(entry, field, text) });
    if (!this.house || !mayFollow(name)) return pick;
    const { following, draft, layer, lamps = [] } = this;
    return html`<mh-live-value .t=${this.t} .house=${this.house} .file=${draft} .following=${following} .tokens=${tokens} .trial=${this.trial} .taken=${lamps} .layer=${layer} .name=${name} .shown=${shown} .seed=${this.seed} .mode=${this.mode}
      @live-set=${(e: CustomEvent<LiveSet>) => this.follow(name, shown, e.detail)} @live-try=${(e: CustomEvent<{ trial: Trial | null }>) => { this.trial = e.detail.trial; this.preview(); }}>${followedAt(following.live, draft.values, layer, name) ? nothing : pick}</mh-live-value>`;
  }

  private renderPoor(poor: readonly PoorPlace[]) {
    const t = this.t;
    if (poor.length === 0) return nothing;
    const first = poor[0]!;
    const pair = pairOf(first.id);
    const entry = pair ? entryOf(pair.fg.slice(2)) : undefined;
    const name = entry ? wordsOf(entry, t) ?? entry.name : first.id;
    const text = poorVeil(this.draft, poor, t)
      ?? (poor.length === 1 ? t('values.poor', { mode: t(`theme.mode.${first.mode}` as MessageKey).toLowerCase(), name }) : t('values.poorMore', { count: poor.length }));
    return html`<mh-note icon="visibility">${text}
      ${canFix(this.draft, poor) ? html`<mh-button variant="text" @click=${() => this.change({ ...this.draft, values: fixPoor(this.draft, this.seed, poor) })}>${t(poor.some(({ id }) => id === VEIL) ? 'veil.fix' : 'adjust.fix')}</mh-button>` : nothing}</mh-note>`;
  }

  private renderSave() {
    const t = this.t;
    const file = this.fileToSave();
    const bytes = new TextEncoder().encode(JSON.stringify(file)).length;
    const total = bytes + this.otherBytes;
    const tooBig = bytes > LIMITS_LOOKS.fileBytes ? { size: sizeText(bytes), limit: sizeText(LIMITS_LOOKS.fileBytes) }
      : total > LIMITS_LOOKS.totalBytes ? { size: sizeText(total), limit: sizeText(LIMITS_LOOKS.totalBytes) } : null;
    return html`${tooBig ? html`<mh-note icon="warning" tone="error">${t('values.tooBig', tooBig)}</mh-note>` : nothing}
      ${this.full ? html`<mh-note icon="warning" tone="error">${t('import.full')}</mh-note>` : nothing}
      <div class="actions">
        ${this.full || tooBig ? nothing : html`<mh-button block @click=${() => this.save()}>${t('adjust.save')}</mh-button>`}
        <mh-button variant="text" block @click=${() => this.emit('values-discard')}>${t('adjust.discard')}</mh-button>
      </div>`;
  }

  private fileToSave(): ThemeFile {
    return written({ ...this.draft, name: this.name.trim().slice(0, LIMITS_LOOKS.nameLength) || this.t('adjust.defaultName') });
  }

  private save(): void {
    const file = this.fileToSave();
    this.emit('look-save', { file, poor: new Set(this.poorOf(file).map((place) => place.id)).size, cssFrom: this.draftCssFrom, takenIn: this.takenIn,
      ...(this.house ? { live: this.following.live ?? null, slots: this.following.slots } : {}) } satisfies ValuesSave);
  }
}

export type { ThemeValues };

if (!customElements.get('mh-all-values')) customElements.define('mh-all-values', MhAllValues);

declare global {
  interface HTMLElementTagNameMap { 'mh-all-values': MhAllValues }
}
