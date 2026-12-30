import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import type { TemplateKind } from '../../templates/types';
import type { HomeySnapshot } from '../../homey/types';
import { t as dutch, type MessageKey, type Translate } from '../../i18n';
import { DEFAULT_HOUSE, shownSeed, type DeviceLook, type HouseLook, type LookRole } from '../../theme/choose';
import { BUILT_IN, KNOB_VALUES, type KnobName, type Knobs, type ThemeFile } from '../../theme/look';
import type { PrepareTools } from '../../files/prepare';
import { fromPackText, PACK_LIMITS, type StylePack } from '../../theme/package-file';
import { fromFileText, fromPackCode, fromShareCode, type FromCode } from '../../theme/share-code';
import { liveBytes, type Follow, type LooksLive } from '../../theme/live-doc';
import { LIVE_LIMITS } from '../../theme/live-file';
import type { SkyStand } from '../../theme/sky';
import { computeLook, styleOf } from '../../theme/styles';
import { LIMITS_LOOKS, newThemeId, valueCount } from '../../theme/theme-file';
import { picturesOf, type Pictures } from '../../theme/theme-assets';
import { themeUses, usesOf, type FoundUse } from '../../files/uses';
import { themesBytes } from '../../theme/looks-doc';
import { rustigExpressive } from '../../theme/rustig-expressive';
import { canFix, dangerClear, fixPoor, poorList, poorVeil, VEIL } from '../model/all-values';
import type { InsideOutcome } from '../model/inside-check';
import type { Density, Mode, ModePreference } from '../../theme/types';
import type { IconInUse } from '../model/icons-in-use';
import { asksForSun, isOfOther, lookChoice, lookTarget, lookWords, poorPlaces, styleOwner, themeName, themeNote, withStarter, type LookTarget } from '../model/look-view';
import { lightByName, photoLights } from '../model/photo-lights';
import { sharedStyles } from '../parts/shared-styles';
import { galleryStyles, panelStyles, stackStyles } from './panel-styles';
import { poorBackdropNote, type PoorBackdrop } from './poor-backdrop';
import type { LookOption } from '../parts/look-picker';
import { behindWindow } from '../parts/focus-trap';
import '../parts/button';
import '../parts/choice-group';
import '../parts/icon';
import '../parts/look-picker';
import '../parts/note';
import '../parts/sheet';
import '../parts/swatch-group';
import '../parts/switch';
import '../parts/text-field';
import type { ValuesPreview, ValuesSave } from './all-values';
import type { FollowHouse } from './live-value';
import './all-values';
import './follow-part';
import { isPack, type MhImportPanel } from './import-panel';
import { galleryLink, type PanelPacks, type ShareMore } from './share-panel';
import './style-step';
import { templatesEntry, templatesPage, type PanelTemplates, type TemplatesPage } from './theme-templates';
import { cssLines } from '../../theme/css/lines';
import { allowCss, writtenCss } from '../../storage/looks-store';
import type { Slots } from '../../value-text/types';
import type { Weather } from '../../widgets/weather';
import type { FilesContext, UiContext } from '../app/context';
import { safeStorage } from '../app/safe-storage';
import { fileSize } from '../../i18n/format';
import type { CssFrom } from '../../theme/looks-doc';
import { cssFakesAlarm } from '../../theme/css/fake-alarm';
import { GALLERY_TEXT, GALLERY_URL } from '../../app/links';

/** What the theme panel knows of this device's looks. */
export interface PanelLook {
  role: LookRole;
  device: DeviceLook;
  house: HouseLook | null;
  themes: readonly ThemeFile[];
  /** Where the CSS of each theme comes from; absent when none has CSS. */
  cssFrom?: Readonly<Record<string, CssFrom>>;
  /** The themes taken in from someone else. */
  takenIn?: readonly string[];
}

/** A change of the look, for this device or the whole house; only the fields that change. */
export interface LookChoose { target: LookTarget; theme?: string; seed?: string; mode?: ModePreference }

/** A theme to show on the dashboard without keeping it; null: no longer. `from`: the theme it is a copy of, as in `LookSave`; `live`: only of who says what it follows, and `slots` the devices in the places of that. */
export interface LookPreview extends Pick<ValuesPreview, 'live' | 'slots' | 'trial'> { file: ThemeFile | null; cssFrom?: CssFrom; from?: string }
/** A theme to keep and to use. `poor`: in how many places it is hard to read; `takenIn`: it is someone else's; `from`: the theme it is a copy of, which can follow something and choose templates. */
export interface LookSave extends Pick<ValuesSave, 'live' | 'slots'> { file: ThemeFile; poor?: number; cssFrom?: CssFrom; takenIn?: boolean; from?: string }

/** What the app gives colours that follow the house, beside `live` and `stand`: the house, its weather, the devices in the places of each theme (absent where nobody can keep them), and the places of lights that templates give a theme. */
export interface PanelHouse { ctx: UiContext; weather: Weather | null; slots?: Readonly<Record<string, Slots>> | undefined; lamps?(themeId: string): readonly string[] }

/** What the app gives letters, icons and shapes: the icons that tiles show now, and whether it draws icons that move. */
export interface PanelPicks { iconsInUse?: readonly IconInUse[]; livingIcons?: boolean }

/** Where a package is from: a file, or a code of so many signs. */
type CameFrom = { file: string; bytes: number } | { count: number };
/** A package that was read. `dropped`: what fell away of it, by where it stood. */
interface ReadPack { pack: StylePack; from: CameFrom; dropped: readonly string[] }

type View = { kind: 'main' | 'adjust' | 'import' | TemplatesPage } | { kind: 'all' | 'style'; file: ThemeFile } | { kind: 'share'; id: string; more?: boolean };
const PAGES = {
  main: ['theme.title', 'palette'], adjust: ['theme.adjust', 'tune'], style: ['style.title', ''], all: ['theme.allValues', 'tune'], share: ['theme.share', 'share'],
  import: ['theme.fromOther', 'download'], templates: ['templates.title', 'view_quilt'], kinds: ['templateKinds.title', ''],
} as const;

const modes = (t: Translate) => [
  { id: 'light', label: t('theme.mode.light'), icon: 'light_mode' as const },
  { id: 'dark', label: t('theme.mode.dark'), icon: 'dark_mode' as const },
  { id: 'auto', label: t('theme.mode.auto'), icon: 'brightness_auto' as const },
];
const densities = (t: Translate) => [
  { id: 'comfortable', label: t('theme.density.comfortable'), icon: 'view_agenda' as const },
  { id: 'compact', label: t('theme.density.compact'), icon: 'density_small' as const },
];
const KNOBS = Object.keys(KNOB_VALUES) as KnobName[];
/**
 * The theme panel. On a device that may edit: the style, base colour, light or dark and roominess, for this device or
 * for the whole house, the simple editor, sharing and themes of others. On a device that may only use: what the house
 * shows and its own roominess. In a browser with its own key and in the example house: all of it, for this browser.
 * High contrast is on every device, for that device only. It decides nothing itself: every choice is reported, and
 * what is chosen comes back through `look`.
 */
export class MhThemePanel extends LitElement {
  static override properties = {
    t: { attribute: false },
    open: { type: Boolean },
    look: { attribute: false },
    density: { type: String },
    presets: { attribute: false },
    phone: { type: Boolean },
    safe: { type: Boolean },
    away: { type: Boolean },
    systemDark: { type: Boolean },
    sunDark: { attribute: false },
    boardTheme: { attribute: false },
    found: { attribute: false },
    files: { attribute: false },
    poorBackdrop: { attribute: false },
    used: { attribute: false },
    picks: { attribute: false }, follow: { attribute: false }, live: { attribute: false }, stand: { attribute: false }, snapshot: { attribute: false }, liveOff: { type: Boolean },
    starters: { type: Boolean }, templates: { attribute: false }, at: { attribute: false }, house: { attribute: false }, packs: { attribute: false },
    view: { state: true },
    draft: { state: true },
    draftName: { state: true },
    imported: { state: true },
    pack: { state: true },
    importText: { state: true },
    allowCss: { state: true },
    addAsNew: { state: true },
    trying: { type: Boolean, reflect: true },
  };

  declare t: Translate;
  declare open: boolean;
  declare look: PanelLook;
  declare density: Density;
  declare presets: { id: string; seed: string }[];
  /** On a phone roomy or compact makes no difference. */
  declare phone: boolean;
  /** Opened with `#veilig`: the page shows Rustig whatever was chosen. */
  declare safe: boolean;
  /** This page is away from home: what only the house may decide is not offered. */
  declare away: boolean;
  declare systemDark: boolean;
  /** Whether it is dark outside at the hub, by its weather; null when that is not known. */
  declare sunDark: boolean | null;
  /** The theme of its own that the open dashboard shows; null when it shows the look chosen here. */
  declare boardTheme: string | null;
  /** What was found when the insides own CSS draws were measured on this screen. */
  declare found: readonly InsideOutcome[];
  /** The files of the house, another object each time they change; undefined where nothing is known of them. */
  declare files: FilesContext | undefined;
  /** The open dashboard, when the photo behind it is hard to read on in the look shown now, also while one is tried out. */
  declare poorBackdrop: PoorBackdrop | null;
  /** Gives where those files are used, for as far as this page knows; null where nobody does. */
  declare used: (() => readonly FoundUse[]) | null;
  // each of the next is absent where the app cannot carry it out, and then there is nothing of it here
  declare picks: PanelPicks | undefined;
  /** What the base colour chosen here follows, null being nothing; with it what the house and its themes follow, the sky of now, and the house for its lamps. */
  declare follow: Follow | null | undefined;
  declare live: LooksLive | undefined;
  declare stand: SkyStand | null | undefined;
  declare snapshot: HomeySnapshot | null | undefined;
  /** Living colours are off on this device. */
  declare liveOff: boolean | undefined;
  /** There are themes to begin with. */
  declare starters: boolean | undefined;
  declare templates: PanelTemplates | undefined;
  /** The kind of tile whose choices it opens at; null: it opens as it always does. */
  declare at: TemplateKind | null;
  declare house: PanelHouse | undefined;
  /** A theme can be shared with all that belongs to it. */
  declare packs: PanelPacks | undefined;
  declare view: View;
  /** The theme being adjusted, shown on the dashboard while the editor is open. */
  declare draft: ThemeFile | null;
  declare draftName: string;
  declare imported: FromCode | null;
  /** What came with more than a theme by itself, and is looked at in a window of its own. */
  declare pack: ReadPack | null;
  declare importText: string;
  /** Someone else's CSS of the theme being taken in is allowed in full on this device. */
  declare allowCss: boolean;
  declare addAsNew: boolean;
  /** The window over it tries something out on the dashboard. */
  declare trying: boolean;
  /** For the files of a package, other than what the browser has. */
  importTools: PrepareTools | undefined = undefined;

  constructor() {
    super();
    this.t = dutch;
    this.open = false;
    this.look = { role: 'own', device: { followStyle: false, followMode: false, theme: 'rustig', seed: null, mode: 'auto', fromBefore: false, helder: false, ignoreBoards: false }, house: null, themes: BUILT_IN };
    this.density = 'comfortable';
    this.presets = [];
    this.phone = false;
    this.safe = false;
    this.away = false;
    this.systemDark = false;
    this.sunDark = null;
    this.boardTheme = null;
    this.found = [];
    this.files = undefined;
    this.poorBackdrop = null;
    this.used = null;
    this.at = null;
    this.view = { kind: 'main' };
    this.draft = null;
    this.draftName = '';
    this.imported = null;
    this.pack = null;
    this.importText = '';
    this.allowCss = false;
    this.addAsNew = false;
    this.trying = false;
  }

  static override styles = [sharedStyles, panelStyles, stackStyles, galleryStyles, css`
    /* the dashboard shows what is tried out, so it is not dimmed */
    :host([trying]) mh-sheet { --scrim: transparent; }
    .follows { display: grid; gap: var(--space-6); margin-top: var(--space-10); }
    .follows .label { margin: 0 var(--space-4); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); color: var(--c-on-surface-variant); }
    .help { margin: var(--space-8) var(--space-4) 0; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    .css-code {
      display: grid; padding: var(--space-10) 0; border-radius: var(--sheet-cell-radius); background: var(--sheet-row-bg); overflow-x: auto;
      font-family: var(--share-code-font); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line);
    }
    .css-line { display: flex; gap: var(--space-12); white-space: pre; }
    .css-line .num { flex: none; width: var(--space-32); text-align: end; color: var(--c-outline); }
    .css-line.not-yet .text { text-decoration: line-through; color: var(--c-on-surface-variant); }
    .css-line.never .text { text-decoration: line-through; color: var(--field-error); }
    .theme-row, .page-row { cursor: pointer; }
    .page-row { border: 0; text-align: start; }
    :is(.theme-row, .page-row):hover { background: color-mix(in srgb, currentColor var(--state-hover), var(--sheet-row-bg)); }
  `];

  private emit(type: string, detail: unknown = null): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  protected override updated(changed: PropertyValues<this>): void {
    // closing the panel ends what was open in it; an adjustment that was not saved is gone
    if (changed.has('open') && !this.open && changed.get('open') === true) this.leave();
  }

  private leave(): void {
    // what somebody said yes to still comes in, and its files wait in the window until then
    if (this.taking) return;
    if (this.draft || (this.house && this.view.kind === 'all')) this.emit('look-preview', { file: null });
    this.showBoxes(false);
    this.view = { kind: 'main' };
    this.draft = null;
    this.imported = null;
    this.pack = null;
    this.importText = '';
  }

  private get taking(): boolean {
    return this.shadowRoot!.querySelector<MhImportPanel>('mh-import-panel')?.busy === true;
  }

  private get target(): LookTarget { return lookTarget(this.look.role, this.look.device); }
  private get choice() { return lookChoice(this.look.role, this.look.device, this.look.house); }
  /** The theme that is chosen, which everything made here begins with. */
  get base(): ThemeFile { return this.look.themes.find((file) => file.id === this.choice.theme) ?? BUILT_IN[0]!; }
  /** The base colour that is chosen: as long as nobody chose one, that of a theme which brings one along. */
  get seed(): string {
    const { base, look: { role, device, house } } = this;
    return styleOwner(role, device, house).seed ?? (base.userSeed ? base.seed : null) ?? this.choice.seed;
  }
  private get shownMode(): Mode {
    const mode = this.choice.mode;
    if (mode === 'sun' && this.sunDark !== null) return this.sunDark ? 'dark' : 'light';
    return mode === 'auto' || mode === 'sun' ? (this.systemDark ? 'dark' : 'light') : mode;
  }

  /** What the cards draw the photos of the themes from: nothing while nobody sees them, for the panel is always there. */
  private get shownFiles(): FilesContext | undefined {
    return this.open ? this.files : undefined;
  }

  private option(file: ThemeFile): LookOption {
    return { id: file.id, label: themeName(file, this.t), note: themeNote(file, this.look.role, this.t, this.live), file, seed: shownSeed(file, this.choice.seed) ?? this.choice.seed, mode: this.shownMode };
  }

  private choose(change: Omit<LookChoose, 'target'>): void {
    this.emit('look-choose', { target: this.target, ...change } satisfies LookChoose);
  }

  override render() {
    const t = this.t;
    const view = this.view;
    const [title, icon] = PAGES[view.kind];
    const pack = view.kind === 'import' && this.look.role !== 'use' ? this.pack : null;
    return html`<mh-sheet .t=${t} ?open=${this.open} subheading=${pack ? this.cameFrom(pack) : ''} heading=${pack ? t('pack.in.title', { name: themeName(pack.pack.theme, t) }) : view.kind === 'share' ? t(view.more ? 'pack.out.title' : title, { name: this.nameOf(view.id) }) : t(title)} ?wide=${view.kind === 'all' || view.kind === 'style' || (!this.phone && ((view.kind === 'share' && view.more) || pack))} ?long-heading=${view.kind === 'style' || view.kind === 'share' || pack} icon=${pack ? '' : icon} ?back=${view.kind !== 'main'}
      @back=${(e: Event) => { e.stopPropagation(); this.back(); }}
      @close=${(e: Event) => { e.stopPropagation(); this.emit('close'); }}>
      ${this.look.role === 'use' || pack ? nothing : html`<mh-button class="files-open" slot="action" variant="icon" label=${t('files.title')} @click=${() => this.emit('open-files', { start: 'list' })}><mh-icon name="folder"></mh-icon></mh-button>`}
      ${view.kind === 'all' ? this.renderAll(view.file) : view.kind === 'style' ? this.renderStyle(view.file) : view.kind === 'templates' || view.kind === 'kinds' ? templatesPage(view.kind, this) : view.kind === 'adjust' ? this.renderAdjust() : view.kind === 'share' ? this.renderShare(view.id) : view.kind === 'import' ? this.renderImport() : this.renderMain()}
    </mh-sheet>`;
  }

  private back(): void {
    // one step back within a page comes first
    if ((this.shadowRoot!.querySelector('mh-templates') ?? this.shadowRoot!.querySelector('mh-template-kinds'))?.back() || this.taking) return;
    const { kind } = this.view;
    if (kind === 'adjust' || kind === 'all') this.emit('look-preview', { file: null });
    this.showBoxes(false);
    this.draft = null;
    this.imported = null;
    this.pack = null;
    this.importText = '';
    this.view = { kind: kind === 'kinds' ? 'templates' : 'main' };
    void this.focusOn(`.${kind}-open`);
  }

  private nameOf(id: string): string {
    const file = this.look.themes.find((item) => item.id === id);
    return file ? themeName(file, this.t) : '';
  }

  // ----- the panel itself -----

  private renderMain() {
    const t = this.t;
    const { role } = this.look;
    if (role === 'use') return this.renderUse();
    const choice = this.choice;
    const options = this.look.themes.map((file) => this.option(file));
    const board = this.boardTheme === null ? undefined : this.look.themes.find((file) => file.id === this.boardTheme);
    return html`<div class="stack">
      ${this.safe ? html`<mh-note icon="info">${t('theme.safe')}</mh-note>` : nothing}
      ${board ? html`<mh-note icon="info">${t('theme.boardOwn', { name: themeName(board, t) })}</mh-note>` : nothing}
      ${poorBackdropNote(this.poorBackdrop, t)}
      <section><h3>${t('theme.style')}</h3>
        <mh-look-picker label=${t('theme.style')} .options=${this.starters ? withStarter(options, role, t) : options} .value=${choice.theme} .files=${this.shownFiles}
          @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.choose({ theme: e.detail.value }); }}></mh-look-picker></section>
      <section><h3>${t('theme.seed')}</h3>
        <mh-swatch-group .t=${t} label=${t('theme.seed')} .presets=${this.presets} .value=${this.seed}
          @change=${(e: CustomEvent<{ seed: string }>) => { e.stopPropagation(); this.choose({ seed: e.detail.seed }); }}></mh-swatch-group>
        ${this.safe ? nothing : html`<mh-button class="from-photo" variant="text" @click=${() => this.emit('open-files', { start: 'photo' })}><mh-icon name="image"></mh-icon>${t('theme.fromPhoto')}</mh-button>`}
        ${this.open && this.follow !== undefined ? html`<mh-follow-part .t=${t} .look=${this.look} .follow=${this.follow} .live=${this.live} .stand=${this.stand ?? null} .snapshot=${this.snapshot ?? null} .presets=${this.presets} ?off=${this.liveOff}></mh-follow-part>` : nothing}</section>
      <section><h3>${t('theme.mode')}</h3>
        <mh-choice-group label=${t('theme.mode')} .options=${modes(t)} .value=${choice.mode === 'sun' ? 'auto' : choice.mode}
          @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.choose({ mode: e.detail.value as ModePreference }); }}></mh-choice-group>
        ${choice.mode === 'auto' || choice.mode === 'sun' ? html`<div class="follows"><span class="label">${t('theme.mode.follows')}</span>
          <mh-choice-group label=${t('theme.mode.follows')} .options=${[{ id: 'auto', label: t('theme.mode.followDevice'), icon: 'tablet' as const }, { id: 'sun', label: t('theme.mode.followSun'), icon: 'sunny' as const }]} .value=${choice.mode}
            @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); if (e.detail.value === 'auto' || e.detail.value === 'sun') this.choose({ mode: e.detail.value }); }}></mh-choice-group></div>` : nothing}
        ${choice.mode === 'sun' && this.sunDark === null ? html`<p class="help">${t('theme.mode.sunUnknown')}</p>` : nothing}
        ${this.starters && asksForSun(choice) ? html`<p class="help">${t('starter.skyMode')}</p>` : nothing}</section>
      ${this.renderDensity()}
      ${this.renderHelder()}
      ${role === 'edit' ? this.renderForWho() : nothing}
      <div class="actions">
        <mh-button variant="tonal" block @click=${() => this.startAdjust()}><mh-icon name="tune"></mh-icon>${t('theme.adjust')}</mh-button>
        ${this.picks ? html`<mh-button class="style-open" variant="text" block @click=${() => { this.view = { kind: 'style', file: this.begin() }; }}><mh-icon name="category"></mh-icon>${t('style.title')}</mh-button>` : nothing}
        <mh-button variant="text" block @click=${() => this.startAll()}><mh-icon name="code"></mh-icon>${t('theme.allValues')}</mh-button>
      </div>
      ${templatesEntry(this)}
      ${this.renderThemes()}
      ${role === 'edit' ? this.renderBoardsSwitch() : nothing}
      <div class="actions">
        <mh-button variant="text" block @click=${() => { this.view = { kind: 'import' }; }}><mh-icon name="download"></mh-icon>${t('theme.fromOther')}</mh-button>
      </div>
    </div>`;
  }

  private renderDensity() {
    const t = this.t;
    if (this.phone) return nothing;
    return html`<section><h3>${t('theme.density')}</h3>
      <mh-choice-group label=${t('theme.density')} .options=${densities(t)} .value=${this.density}
        @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.emit('density', { density: e.detail.value as Density }); }}></mh-choice-group></section>`;
  }

  /** High contrast, on this device only: every device may switch it on and off, whatever it may do with the house. */
  private renderHelder() {
    const t = this.t;
    return html`<div class="rows"><div class="row"><mh-icon name="contrast"></mh-icon><span class="label">${t('theme.helder')}<small>${t('theme.helderHelp')}</small></span>
      <mh-switch label=${t('theme.helder')} ?checked=${this.look.device.helder} @change=${(e: CustomEvent<{ checked: boolean }>) => { e.stopPropagation(); this.emit('device-look', { helder: e.detail.checked }); }}></mh-switch></div></div>`;
  }

  private renderForWho() {
    const t = this.t;
    const house = this.look.house ?? DEFAULT_HOUSE;
    const note = this.target === 'house' ? t('theme.forWho.houseNote') : t('theme.forWho.deviceNote', { look: lookWords(house.theme, house.mode, this.look.themes, t) });
    return html`<section><h3>${t('theme.forWho')}</h3>
      <mh-choice-group label=${t('theme.forWho')} .options=${[{ id: 'device', label: t('theme.forWho.device'), icon: 'devices' as const }, { id: 'house', label: t('theme.forWho.house'), icon: 'home' as const }]} .value=${this.target}
        @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.emit('look-target', { target: e.detail.value as LookTarget }); }}></mh-choice-group>
      <p class="line">${note}</p>
      ${this.target === 'device' ? html`<mh-button variant="text" @click=${() => this.emit('follow-house')}>${t('theme.followAgain')}</mh-button>` : nothing}
    </section>`;
  }

  private renderBoardsSwitch() {
    const t = this.t;
    const { device } = this.look;
    return html`<div class="rows"><div class="row"><span class="label">${t('theme.boards')}<small>${t('theme.boardsHelp')}</small></span>
      <mh-switch label=${t('theme.boards')} ?checked=${!device.ignoreBoards} @change=${(e: CustomEvent<{ checked: boolean }>) => { e.stopPropagation(); this.emit('device-look', { ignoreBoards: !e.detail.checked }); }}></mh-switch></div></div>`;
  }

  private renderThemes() {
    const t = this.t;
    const own = this.look.themes.filter((file) => !BUILT_IN.some((built) => built.id === file.id));
    if (own.length === 0) return nothing;
    return html`<section><h3>${t(this.look.role === 'own' ? 'theme.themes' : 'theme.themesHouse')}</h3><div class="rows">
      ${own.map((file) => html`<button class="row theme-row hit" @click=${() => { this.view = { kind: 'share', id: file.id }; }}>
        <mh-icon name="share"></mh-icon><span class="label">${themeName(file, t)}<small>${themeNote(file, this.look.role, t, this.live)}</small></span><mh-icon name="chevron_right"></mh-icon></button>`)}
    </div></section>`;
  }

  private renderUse() {
    const t = this.t;
    const { device, house, themes } = this.look;
    const choice = this.choice;
    const file = themes.find((item) => item.id === choice.theme) ?? BUILT_IN[0]!;
    return html`<div class="stack">
      ${device.fromBefore
        ? html`<mh-note icon="history" tone="ok">${t('theme.fromBefore', { look: lookWords(choice.theme, choice.mode, themes, t) })}</mh-note>
          <mh-button block @click=${() => this.emit('follow-house')}><mh-icon name="home"></mh-icon>${t('theme.followFromNow')}</mh-button>`
        : html`<mh-note icon="lock">${t('theme.useOnly')}</mh-note>`}
      <section><h3>${t('theme.style')}</h3>
        <mh-look-picker disabled label=${t('theme.style')} .options=${[this.option(file)]} .value=${file.id} .files=${this.shownFiles}></mh-look-picker>
        ${house && !device.fromBefore ? html`<p class="line">${lookWords(house.theme, house.mode, themes, t)}</p>` : nothing}</section>
      ${this.renderDensity()}
      ${this.renderHelder()}
    </div>`;
  }

  // ----- letters, icons and shapes, and templates -----

  private renderStyle(file: ThemeFile) {
    const { picks, t } = this;
    return html`<mh-style-step .t=${t} .base=${file} startName=${themeName(file, t)} seed=${shownSeed(file, this.seed) ?? this.seed} cssFrom=${this.draftCssFrom} .takenIn=${this.draftTakenIn} ?full=${this.full}
      ?useOnly=${this.look.role === 'use'} .found=${this.found} .files=${this.files} .iconsInUse=${picks?.iconsInUse} .livingIcons=${picks?.livingIcons === true}
      @look-preview=${(e: CustomEvent<LookPreview>) => { e.stopPropagation(); this.tryOut(e.detail); }} @look-save=${this.passSave} @style-close=${(e: Event) => { e.stopPropagation(); this.back(); }}></mh-style-step>`;
  }

  /** Opens a page about templates. */
  show(kind: TemplatesPage): void {
    this.view = { kind };
    void this.focusOn();
  }

  // ----- adjusting -----

  /** Whose theme a try-out begins with, and which: that stays so until it is saved, whatever is shown by then. */
  private begin(): ThemeFile {
    const { base } = this;
    this.draftFrom = base;
    this.draftCssFrom = this.cssFromOf(base);
    this.draftTakenIn = this.isTaken(base) && !this.writtenHere(base);
    return base;
  }

  /** The dashboard shows a try-out, with all that belongs to the theme that was begun with. */
  private tryOut(preview: LookPreview): void {
    this.emit('look-preview', (preview.file ? { ...preview, from: this.draftFrom.id } : preview) satisfies LookPreview);
  }

  /** What a page of its own keeps, with the theme that was begun with. */
  private readonly passSave = (event: CustomEvent<LookSave>): void => {
    event.stopPropagation();
    this.emit('look-save', { ...event.detail, from: this.draftFrom.id } satisfies LookSave);
  };

  /** "Alle waarden": a try-out from the theme shown now, with what it sets and its knobs, until it is saved. */
  private startAll(): void {
    const base = this.begin();
    const file: ThemeFile = { ...base, format: 2, id: newThemeId(), name: '', maker: '', knobs: { ...base.knobs }, values: base.values ?? {}, app: __APP_VERSION__ };
    this.view = { kind: 'all', file };
    this.tryOut({ file, cssFrom: this.draftCssFrom });
  }

  private renderAll(file: ThemeFile) {
    const own = this.look.themes.filter((item) => !BUILT_IN.includes(item));
    return html`<mh-all-values .t=${this.t} .beside=${this} .file=${file} startName=${themeName(this.draftFrom, this.t)} seed=${shownSeed(file, this.choice.seed) ?? this.choice.seed ?? rustigExpressive.color.defaultSeed} mode=${this.shownMode}
      .otherBytes=${themesBytes(own)} ?full=${this.full}
      cssFrom=${this.draftCssFrom} .takenIn=${this.draftTakenIn} .found=${this.found} .files=${this.files} .poorBackdrop=${this.poorBackdrop} .lamps=${this.house?.lamps?.(this.draftFrom.id)} .house=${this.followHouse()}
      @values-boxes=${(e: CustomEvent<{ on: boolean }>) => { e.stopPropagation(); this.showBoxes(e.detail.on); }}
      @values-preview=${(e: CustomEvent<ValuesPreview>) => { e.stopPropagation(); this.tryOut(e.detail); }}
      @values-discard=${(e: Event) => { e.stopPropagation(); this.back(); }}
      @look-save=${(e: CustomEvent<LookSave>) => { this.emit('look-preview', { file: null }); this.showBoxes(false); this.view = { kind: 'main' }; this.passSave(e); }}></mh-all-values>`;
  }

  /** What a colour can follow, and what those of the theme it starts from do. */
  private followHouse(): FollowHouse | undefined {
    const { house, live, draftFrom: { id } } = this;
    return house && {
      ctx: house.ctx, live: live?.themes?.[id], slots: house.slots && (house.slots[id] ?? {}), sky: this.stand ?? null, weather: house.weather, south: live?.house?.south === true,
      bySun: this.choice.mode === 'sun' && this.sunDark !== null, room: LIVE_LIMITS.docBytes - liveBytes(live),
      still: this.liveOff ? 'follow.off' : this.look.device.helder ? 'follow.helder' : undefined,
    };
  }

  /** A line around every box of the dashboard, asked for while own CSS is written: gone with the editor, kept nowhere. */
  private boxesShown = false;
  private showBoxes(on: boolean): void {
    if (on === this.boxesShown) return;
    this.boxesShown = on;
    this.emit('look-boxes', { on });
  }

  /** The theme that is adjusted or tried out starts from this one, and its CSS comes from where that of this one does. */
  private draftFrom: ThemeFile = BUILT_IN[0]!;
  private draftCssFrom: CssFrom = 'house';

  private cssFromOf(file: ThemeFile): CssFrom {
    return this.writtenHere(file) ? 'house' : this.look.cssFrom?.[file.id] ?? 'house';
  }

  /**
   * CSS that was written on this page away from home: the hub keeps it as someone else's until it is the house's, while
   * this page noted that it is its own. A copy made here goes on from it as from CSS of its own; the hub decides again.
   */
  private writtenHere(file: ThemeFile): boolean {
    return this.away && this.look.cssFrom?.[file.id] === 'other' && file.maker === '' && !(this.look.takenIn ?? []).includes(file.id)
      && file.css !== undefined && writtenCss(safeStorage(() => window.localStorage), file.id, file.css.text);
  }

  private isTaken(file: ThemeFile): boolean {
    return isOfOther(file, this.look);
  }

  /** Whether the theme being adjusted, or tried out in Alle waarden, started from someone else's; fixed when it starts. */
  private draftTakenIn = false;

  private startAdjust(): void {
    const base = this.begin();
    this.draft = { ...base, id: newThemeId(), name: '', maker: '', knobs: { ...styleOf(base).knobs }, app: __APP_VERSION__ };
    this.draftName = '';
    this.view = { kind: 'adjust' };
    this.tryOut({ file: this.draft, cssFrom: this.draftCssFrom });
  }

  private setKnob(name: KnobName, value: string): void {
    if (!this.draft) return;
    const allowed = KNOB_VALUES[name] as readonly (string | number)[];
    const chosen = allowed.find((item) => String(item) === value);
    if (chosen === undefined) return;
    this.draft = { ...this.draft, knobs: { ...this.draft.knobs, [name]: chosen } as Partial<Knobs> };
    this.tryOut({ file: this.draft, cssFrom: this.draftCssFrom });
  }

  /** In the colour the theme is shown in; light and dark both count: the house can be either, and so can this device. */
  private poorPlaces(file: ThemeFile): number {
    return poorPlaces(file, shownSeed(file, this.choice.seed) ?? this.choice.seed, lightByName(this.files?.find, this.lights));
  }
  /** How light the photos of the house are that a theme draws behind the page. */
  private readonly lights = photoLights(() => this.requestUpdate());
  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('files')) this.lights.again();
    if (this.open && this.at && (changed.has('open') || changed.has('at'))) this.view = { kind: 'kinds' };
  }

  /** What is hard to read in the theme that is adjusted, and what mends it: more contrast for its colours, and a veil that is measured again for its photo. */
  private renderPoor(draft: ThemeFile) {
    const t = this.t;
    const seed = shownSeed(draft, this.choice.seed) ?? this.choice.seed;
    const poor = poorList(draft, seed, lightByName(this.files?.find, this.lights));
    if (poor.length === 0) return nothing;
    const veil = poor.filter(({ id }) => id === VEIL);
    const mend = (): void => {
      if (veil.length > 0) this.draft = { ...draft, values: fixPoor(draft, seed, veil) };
      if (veil.length < poor.length) this.setKnob('contrast', 'highest');
      else this.tryOut({ file: this.draft, cssFrom: this.draftCssFrom });
    };
    return html`<mh-note icon="visibility" tone="error">${poorVeil(draft, poor, t) ?? t('adjust.poor', { count: new Set(poor.map(({ id }) => id)).size })}
        ${canFix(draft, poor) ? html`<mh-button variant="text" @click=${mend}>${t(veil.length > 0 ? 'veil.fix' : 'adjust.fix')}</mh-button>` : nothing}</mh-note>`;
  }

  private renderAdjust() {
    const t = this.t;
    const draft = this.draft;
    if (!draft) return nothing;
    const knobs = styleOf(draft).knobs;
    return html`<div class="stack">
      <p class="line">${t('adjust.lead', { name: themeName(this.draftFrom, t) })}</p>
      ${KNOBS.map((name) => html`<section><h3>${t(`adjust.${name}` as MessageKey)}</h3>
        <mh-choice-group label=${t(`adjust.${name}` as MessageKey)} .value=${String(knobs[name])}
          .options=${(KNOB_VALUES[name] as readonly (string | number)[]).map((value) => ({ id: String(value), label: typeof value === 'number' ? String(value) : t(`adjust.${name}.${value}` as MessageKey) }))}
          @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.setKnob(name, e.detail.value); }}></mh-choice-group></section>`)}
      ${this.renderPoor(draft)}
      ${poorBackdropNote(this.poorBackdrop, t)}
      <mh-text-field label=${t('adjust.name')} .value=${this.draftName} placeholder=${t('adjust.defaultName')} maxlength=${LIMITS_LOOKS.nameLength}
        @input=${(e: CustomEvent<{ value: string }> | InputEvent) => { this.draftName = (e as CustomEvent<{ value: string }>).detail?.value ?? (e.target as HTMLInputElement).value ?? ''; }}></mh-text-field>
      ${this.full ? html`<mh-note icon="warning" tone="error">${t('import.full')}</mh-note>` : nothing}
      <div class="actions">
        ${this.full ? nothing : html`<mh-button block @click=${() => this.saveDraft()}>${t('adjust.save')}</mh-button>`}
        <mh-button variant="text" block @click=${() => this.back()}>${t('adjust.discard')}</mh-button>
      </div>
    </div>`;
  }

  /** As many themes as there may be: a new one cannot be kept. */
  get full(): boolean {
    return this.look.themes.length - BUILT_IN.length >= LIMITS_LOOKS.themes;
  }

  private saveDraft(): void {
    if (!this.draft || this.full) return;
    const file: ThemeFile = { ...this.draft, name: this.draftName.trim().slice(0, LIMITS_LOOKS.nameLength) || this.t('adjust.defaultName') };
    this.emit('look-save', { file, poor: this.poorPlaces(file), cssFrom: this.draftCssFrom, takenIn: this.draftTakenIn, from: this.draftFrom.id });
    this.emit('look-preview', { file: null });
    this.draft = null;
    this.view = { kind: 'main' };
  }

  /** The page of one theme: sharing it, and taking it away. */
  private renderShare(id: string) {
    const file = this.look.themes.find((item) => item.id === id);
    const back = (): void => { this.back(); };
    const more = (e: CustomEvent<ShareMore>): void => { if (this.view.kind === 'share') this.view = { ...this.view, more: e.detail.more }; };
    return file ? html`<mh-share-panel .t=${this.t} .file=${file} .look=${this.look} .live=${this.live} .files=${this.files} .used=${this.used} .templates=${this.templates} .packs=${this.packs}
      ?away=${this.away} ?safe=${this.safe} @share-more=${more} @look-remove=${back} @pack-remove=${back}></mh-share-panel>` : nothing;
  }

  /** The focus on what opened the page before this one; without one on the window, which says its title. */
  private async focusOn(selector?: string): Promise<void> {
    await this.updateComplete;
    // the window takes the focus itself once its arrow back comes or goes
    const sheet = this.shadowRoot!.querySelector('mh-sheet')!;
    await sheet.updateComplete;
    // a question of the app about what was just kept lies over it, and has the focus
    if (behindWindow(sheet)) return;
    const found = selector ? this.shadowRoot!.querySelector<HTMLElement>(selector) : null;
    // a row within a page is there once that page is drawn
    for (const drawn of [found?.parentElement, found]) await (drawn as Partial<LitElement> | undefined)?.updateComplete;
    found?.focus();
    sheet.keepFocus();
  }

  // ----- a theme of someone else -----

  private check(text: string, file?: File): void {
    this.importText = file ? '' : text;
    this.imported = text.trim() === '' ? null : file ? fromFileText(text) : fromShareCode(text);
    this.addAsNew = false;
    if (this.takesPacks && this.imported?.ok === false) this.checkPack(text, file);
  }

  /** The app takes in more than a theme by itself. */
  private get takesPacks(): boolean {
    return this.packs !== undefined && this.templates !== undefined;
  }

  /** What is no theme by itself can be one with more beside it, which has a window of its own; a theme that only names files needs none. */
  private checkPack(text: string, file: File | undefined): void {
    const read = file ? fromPackText(text) : fromPackCode(text);
    if (!read.ok) this.imported = read;
    else if (!isPack(read.pack)) this.imported = { ok: true, file: read.pack.theme, dropped: read.dropped };
    else {
      this.imported = null;
      this.pack = { pack: read.pack, from: file ? { file: file.name, bytes: file.size } : { count: text.trim().length }, dropped: read.dropped };
      void this.focusOn();
    }
  }

  /** Whose package it is, and where it is from. */
  private cameFrom({ pack: { theme: { maker } }, from }: ReadPack): string {
    const t = this.t;
    return `${maker.trim() ? t('pack.in.maker', { maker }) : t('pack.in.noMaker')} · ${'file' in from ? t('pack.in.fromFile', { file: from.file, size: fileSize(from.bytes, t) }) : t('pack.in.fromCode', { count: from.count })}`;
  }

  private onFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const chosen = input.files?.[0];
    input.value = '';
    if (!chosen) return;
    if (chosen.size > (this.takesPacks ? PACK_LIMITS.fileLength : LIMITS_LOOKS.fileBytes * 2)) { this.imported = { ok: false, reason: 'too-big' }; return; }
    const reader = new FileReader();
    // somebody can have left by the time that it was read
    reader.onload = () => { if (this.view.kind === 'import') this.check(typeof reader.result === 'string' ? reader.result : '', chosen); };
    reader.onerror = () => { this.imported = { ok: false, reason: 'not-a-theme' }; };
    reader.readAsText(chosen);
  }

  private renderImport() {
    const t = this.t;
    if (this.pack) return this.renderPack(this.pack);
    const result = this.imported;
    return html`<div class="stack">
      <mh-text-field label=${t('import.paste')} .value=${this.importText} icon="content_copy"
        @input=${(e: CustomEvent<{ value: string }> | InputEvent) => this.check((e as CustomEvent<{ value: string }>).detail?.value ?? (e.target as HTMLInputElement).value ?? '')}></mh-text-field>
      <mh-button variant="tonal" block @click=${() => this.shadowRoot?.querySelector<HTMLInputElement>('input[type="file"]')?.click()}><mh-icon name="upload"></mh-icon>${t('import.chooseFile')}</mh-button>
      <input type="file" accept=".json,application/json" hidden tabindex="-1" aria-hidden="true" @change=${(e: Event) => { e.stopPropagation(); this.onFile(e); }}>
      ${result === null ? nothing : result.ok ? this.renderChecked(result.file, result.dropped.length) : html`<mh-note icon="error" tone="error">${t(({ 'damaged': 'import.damaged', 'not-a-theme': 'import.notTheme', 'too-new': 'import.tooNew', 'too-big': 'import.tooBig' } as const)[result.reason])}</mh-note>`}
      <section class="row stack gallery"><span class="label">${t('gallery.more')}</span>
        <p>${t('gallery.moreLead')}</p>
        <p class="address">${GALLERY_TEXT}</p>
        ${galleryLink(GALLERY_URL, t('gallery.open'), t)}
      </section>
    </div>`;
  }

  /** A theme with templates, files or what is live beside it; on a device that may only use the dashboard nothing comes in. */
  private renderPack({ pack, dropped }: ReadPack) {
    const { role, device, house } = this.look;
    if (role === 'use') return html`<mh-note icon="lock">${this.t('theme.useOnly')}</mh-note>`;
    return html`<mh-import-panel .t=${this.t} .pack=${pack} .dropped=${dropped} .look=${this.look} .files=${this.files} .templates=${this.templates} .tools=${this.importTools}
      seed=${shownSeed(pack.theme, styleOwner(role, device, house).seed) ?? rustigExpressive.color.defaultSeed} mode=${this.shownMode} ?away=${this.away} ?safe=${this.safe}
      @pack-leave=${() => { if (this.open) this.back(); else this.leave(); }} @pack-told=${() => { if (!this.open) this.leave(); }}></mh-import-panel>`;
  }

  /** A theme by itself, as it always was one. */
  private renderChecked(file: ThemeFile, dropped: number) {
    const t = this.t;
    const poor = this.poorPlaces(file);
    const known = this.look.themes.some((item) => item.id === file.id);
    const full = (!known || this.addAsNew) && this.full;
    return html`<mh-look-picker disabled label=${t('theme.fromOther')} .options=${[this.option(file)]} .value=${file.id} .files=${this.shownFiles}></mh-look-picker>
      <mh-note icon="verified_user">${t('import.checked', { count: valueCount(file), dropped })} ${poor === 0 ? t('import.legible') : poor === 1 ? t('import.poorOne') : t('import.poor', { count: poor })}</mh-note>
      ${this.renderMissingFiles(file)}
      ${file.css?.text.trim() ? this.renderImportedCss(file, file.css.text) : nothing}
      ${dangerClear(file, shownSeed(file, this.choice.seed) ?? this.choice.seed ?? rustigExpressive.color.defaultSeed, this.pictures) ? nothing : html`<mh-note icon="warning">${t('values.danger')}</mh-note>`}
      ${known ? html`<section><h3>${t('import.same')}</h3><mh-choice-group label=${t('import.same')} .value=${this.addAsNew ? 'add' : 'replace'}
        .options=${[{ id: 'replace', label: t('import.replace') }, { id: 'add', label: t('import.add') }]}
        @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.addAsNew = e.detail.value === 'add'; }}></mh-choice-group></section>` : nothing}
      ${full ? html`<mh-note icon="warning" tone="error">${t('import.full')}</mh-note>` : html`<mh-button block @click=${() => this.saveImported(file)}>${t('import.save')}</mh-button>`}`;
  }

  private get pictures(): Pictures {
    return picturesOf(this.files?.source.view().files ?? []);
  }

  /** The files that a theme from someone else names and that are not here, once it is known what is; of one that is lost only the name is. */
  private renderMissingFiles(file: ThemeFile) {
    const { source } = this.files ?? {};
    if (!source || source.why() === 'wait') return nothing;
    const { missing } = usesOf(source.view().files.filter(({ lost }) => !lost), themeUses([file]));
    return missing.length > 0 ? html`<mh-note icon="info">${this.t('import.filesMissing', { names: missing.join(', ') })}</mh-note>` : nothing;
  }

  /** The CSS of a theme from someone else, read only: what waits for permission struck through grey, what never works red. */
  private renderImportedCss(file: ThemeFile, text: string) {
    const t = this.t;
    const { never, notYet } = cssLines(text, file.css?.version);
    const tokens = computeLook(styleOf(file), { seed: shownSeed(file, this.choice.seed) ?? this.choice.seed ?? rustigExpressive.color.defaultSeed, mode: this.shownMode, density: 'comfortable' }, false);
    const lines = text.split('\n');
    const mayAllow = this.look.role !== 'use';
    return html`<mh-note icon="code">${t('import.css', { count: lines.length })}</mh-note>
      ${cssFakesAlarm(text, tokens, file.css?.version, this.pictures) ? html`<mh-note icon="warning">${t('css.fake')}</mh-note>` : nothing}
      <div class="css-code" role="group" aria-label=${t('css.label')}>${lines.map((line, index) => {
        const status = never.has(index + 1) ? 'never' : notYet.has(index + 1) ? 'not-yet' : '';
        return html`<div class=${status ? `css-line ${status}` : 'css-line'}><span class="num" aria-hidden="true">${index + 1}</span><span class="text">${line}</span>${status
          ? html`<span class="unseen">, ${t(status === 'never' ? 'import.cssNever' : 'import.cssNotYet')}</span>` : nothing}</div>`;
      })}</div>
      ${mayAllow ? html`<div class="row"><span class="label">${t('import.cssAllow')}</span>
        <mh-switch label=${t('import.cssAllow')} ?checked=${this.allowCss} @change=${(e: CustomEvent<{ checked: boolean }>) => { e.stopPropagation(); this.allowCss = e.detail.checked; }}></mh-switch></div>` : nothing}`;
  }

  private saveImported(file: ThemeFile): void {
    const keep = this.addAsNew ? { ...file, id: newThemeId() } : file;
    if (keep.css?.text) allowCss(safeStorage(() => window.localStorage), keep.id, keep.css.text, this.allowCss && this.look.role !== 'use', keep.css.version);
    this.emit('look-save', { file: keep, poor: this.poorPlaces(keep), cssFrom: 'other', takenIn: true });
    this.back();
  }
}

if (!customElements.get('mh-theme-panel')) customElements.define('mh-theme-panel', MhThemePanel);

declare global {
  interface HTMLElementTagNameMap { 'mh-theme-panel': MhThemePanel }
}
