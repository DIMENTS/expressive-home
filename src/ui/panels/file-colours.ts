import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { photoSeeds } from '../../files/photo-seeds';
import type { SeenFile } from '../../files/types';
import { t as dutch, type Translate } from '../../i18n';
import { ratioText } from '../../i18n/format';
import { shownSeed } from '../../theme/choose';
import { applyTokens, tokensRead } from '../../theme/engine';
import { BUILT_IN, type ThemeFile } from '../../theme/look';
import { ratioUnder, shownVeil, type LightMap } from '../../theme/photo-light';
import { layerOf, pairsOn } from '../../theme/photo-pairs';
import { overPhoto, styleOf } from '../../theme/styles';
import { LIMITS_LOOKS, newThemeId } from '../../theme/theme-file';
import type { Mode } from '../../theme/types';
import type { FilesContext } from '../app/context';
import { VEIL } from '../model/all-values';
import { coloursOn, veilUnder } from '../model/backdrop-view';
import { lookChoice, lookTarget, poorPlaces, themeName } from '../model/look-view';
import { lightByName, photoLights } from '../model/photo-lights';
import '../parts/button';
import '../parts/icon';
import '../parts/note';
import '../parts/seed-picker';
import { sharedStyles } from '../parts/shared-styles';
import '../parts/switch';
import '../parts/veil-slider';
import { panelStyles } from './panel-styles';
import type { LookChoose, PanelLook } from './theme-panel';

const MODES = ['light', 'dark'] as const;
/** What has to read at this much is text; a mark may stand out less. */
const TEXT = 4.5;

/** "zonsondergang-op-zee" as the name of a theme: "Zonsondergang op zee", or that with the first number that is free: "Zonsondergang op zee 2". */
const calledAfter = (file: string, taken: ReadonlySet<string>): string => {
  const words = file.replaceAll('-', ' ').trim();
  const wanted = `${words.charAt(0).toUpperCase()}${words.slice(1)}`.slice(0, LIMITS_LOOKS.nameLength);
  let name = wanted;
  for (let number = 2; taken.has(name); number += 1) name = `${wanted} ${number}`;
  return name;
};

/** The cards that show what light and dark become. */
const toneStyles = css`
  .tones { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-10); }
  .tone { display: grid; gap: var(--space-8); padding: var(--space-12) var(--space-14) var(--space-14); border-radius: var(--sheet-row-radius); background: var(--c-surface); color: var(--c-on-surface); box-shadow: inset 0 0 0 var(--field-outline-width) var(--c-outline-variant); }
  .tone b { font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong); }
  .roles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-6); }
  .roles i { height: var(--space-24); border-radius: var(--shape-sm); background: var(--c-primary); }
  .roles .quiet { background: var(--c-primary-container); }
  .roles .second { background: var(--c-secondary-container); }
  .roles .third { background: var(--c-tertiary-container); }
`;

/**
 * A theme out of a photo: which colours it has to give, what those make of light and dark, and the photo behind the page under a
 * veil. What somebody touches is tried out on the dashboard with `look-preview`, as the new theme will be; that ends with a file
 * of null. Reports `look-save` with the new theme, and for the open theme `look-choose` with { seed }, or `look-recolour` with
 * the theme itself where that keeps a colour of its own.
 */
export class MhFileColours extends LitElement {
  static override properties = {
    t: { attribute: false },
    files: { attribute: false },
    file: { attribute: false },
    look: { attribute: false },
    mode: { type: String },
    seeds: { state: true },
    seed: { state: true },
    behind: { state: true },
    veil: { state: true },
    told: { state: true },
  };

  declare t: Translate;
  /** Another object each time they change. */
  declare files: FilesContext;
  /** The photo. */
  declare file: SeenFile;
  declare look: PanelLook;
  /** What the dashboard is shown in now. */
  declare mode: Mode;
  /** What suits a theme, the best first; undefined while it is read, null when it did not come. */
  private declare seeds: readonly string[] | null | undefined;
  private declare seed: string | null;
  /** The photo comes behind the page. */
  private declare behind: boolean;
  /** The veil somebody chose; null: as strong as was measured. */
  private declare veil: number | null;
  /** What was done, in one line. */
  private declare told: string;
  /** Something of it is shown on the dashboard. */
  private trying = false;
  /** The theme that is tried out, and that is kept under this id when somebody wants it. */
  private newId = newThemeId();
  private readonly lights = photoLights(() => this.requestUpdate());

  constructor() {
    super();
    this.t = dutch;
    this.files = undefined as unknown as FilesContext;
    this.file = undefined as unknown as SeenFile;
    this.look = undefined as unknown as PanelLook;
    this.mode = 'light';
    this.seeds = undefined;
    this.seed = null;
    this.behind = true;
    this.veil = null;
    this.told = '';
  }

  static override styles = [sharedStyles, panelStyles, toneStyles, css`
    :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-16); min-width: 0; }
    p { margin: 0 var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    .colours { display: grid; gap: var(--space-10); }
    h3 { margin-bottom: 0; }
    .behind { display: grid; gap: var(--space-12); }
    .actions { display: grid; gap: var(--space-8); }
    [role="status"]:empty { display: none; }
  `];

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('files')) this.lights.again();
    const before = changed.get('file');
    if (before && before.id !== this.file.id) this.begin();
    if (changed.has('file') && before?.id !== this.file.id) void this.read();
    // it did not come: maybe it does now
    else if (changed.has('files') && this.seeds === null) void this.read();
  }

  /** As many themes as there may be: a new one cannot be kept. */
  private get full(): boolean { return this.look.themes.length - BUILT_IN.length >= LIMITS_LOOKS.themes; }
  private wasFull = false;
  private hasDrawn = false;

  protected override updated(changed: PropertyValues<this>): void {
    for (const mode of MODES) {
      const card = this.renderRoot.querySelector<HTMLElement>(`[data-mode="${mode}"]`);
      if (card) applyTokens(card, tokensRead(this.coloursIn(mode), toneStyles.cssText));
    }
    // the button that made the last one went away under the focus
    const lost = document.activeElement === null || document.activeElement === document.body;
    if (this.full && !this.wasFull && this.hasDrawn && lost) this.renderRoot.querySelector<HTMLElement>('mh-switch')?.focus();
    [this.wasFull, this.hasDrawn] = [this.full, true];
    // on the dashboard it goes by its name
    if (this.trying && changed.has('file') && changed.get('file')?.name !== this.file.name) this.tryOut();
  }

  /** Another photo: nothing of what was going on with the one before. */
  private begin(): void {
    this.stop();
    [this.seeds, this.seed, this.behind, this.veil, this.told] = [undefined, null, true, null, ''];
  }

  private async read(): Promise<void> {
    const { file: { id }, files: { source } } = this;
    const seeds = await photoSeeds(source, id);
    if (id !== this.file.id) return;
    this.seeds = seeds;
    this.seed ??= seeds?.[0] ?? null;
  }

  private emit(type: string, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  // ----- the open theme, and the one that comes out of the photo -----

  /** The theme that is chosen now, for whoever the theme panel chooses for. */
  private get choice() { return lookChoice(this.look.role, this.look.device, this.look.house); }
  private get open(): ThemeFile {
    const { theme } = this.choice;
    return this.look.themes.find(({ id }) => id === theme) ?? BUILT_IN[0]!;
  }

  /** The new theme: what the open one starts from and its knobs, in the colour of the photo and with the photo; nothing else of it. */
  private made(veil = this.veil): ThemeFile {
    const { open, seed, behind, look, t, file: { name } } = this;
    const taken = new Set(look.themes.map((theme) => themeName(theme, t)));
    const values = behind ? { both: { 'page-photo': `asset:${name}`, ...(veil === null ? {} : { [VEIL]: `${veil}%` }) } } : null;
    return {
      format: values || open.base === 'leeg' ? 2 : 1, id: this.newId, name: calledAfter(name, taken), maker: '', base: open.base,
      // a photo without a colour leaves that as the open theme has it
      ...(seed === null ? { seed: open.seed, userSeed: open.userSeed } : { seed, userSeed: false }),
      knobs: { ...open.knobs }, app: __APP_VERSION__, ...(values ? { values } : {}),
    };
  }

  private seedOf(file: ThemeFile): string { return shownSeed(file, this.choice.seed) ?? this.choice.seed; }
  /** Every value of the new theme; the veil changes no colour, so nothing is worked out again for that. */
  private coloursIn(mode: Mode): Record<string, string> {
    const file = this.made(null);
    return coloursOn(this.behind ? overPhoto(styleOf(file)) : styleOf(file), this.seedOf(file), mode);
  }

  // ----- on the dashboard -----

  private tryOut(): void {
    this.trying = true;
    this.told = '';
    this.emit('look-preview', { file: this.made(), cssFrom: 'house' });
  }

  private stop(): void {
    if (this.trying) this.emit('look-preview', { file: null });
    this.trying = false;
  }

  private onVeil(event: CustomEvent<{ value: number }>): void {
    event.stopPropagation();
    const { value } = event.detail;
    if (value === this.veil && this.trying) return;
    this.veil = value;
    this.tryOut();
  }

  // ----- keeping it -----

  private keep(): void {
    const file = this.made();
    this.emit('look-save', { file, poor: poorPlaces(file, this.seedOf(file), lightByName(this.files.find, this.lights)), cssFrom: 'house', takenIn: false });
    this.stop();
    this.newId = newThemeId();
    this.told = this.t('files.newThemeDone', { name: themeName(file, this.t) });
  }

  private recolour(seed: string): void {
    const { open, look: { role, device } } = this;
    if (open.seed !== null && !open.userSeed) this.emit('look-recolour', { file: { ...open, seed } });
    else this.emit('look-choose', { target: lookTarget(role, device), seed } satisfies LookChoose);
    this.stop();
    this.told = this.t('files.onlyColourDone');
  }

  // ----- what it shows -----

  private map: LightMap | null = null;
  private weakest: Partial<Record<Mode, number | null>> = {};
  private weakestOf: readonly unknown[] = [];
  /** The weakest veil in each mode, for as far as that is known: the same object for as long as the photo and the colours are. */
  private measure(): Partial<Record<Mode, number | null>> {
    const found = this.files.find(`asset:${this.file.name}`, 'photo');
    this.map = (found && this.lights.of(found)) ?? null;
    const { map } = this;
    const from = [map, ...MODES.map((mode) => this.coloursIn(mode))];
    if (from.some((what, at) => what !== this.weakestOf[at])) {
      this.weakestOf = from;
      this.weakest = map ? Object.fromEntries(MODES.map((mode) => [mode, veilUnder(map, this.coloursIn(mode), 'page')])) : {};
    }
    return this.weakest;
  }

  override render() {
    const { t, seeds, seed, behind, told, full } = this;
    return html`<section class="colours"><h3>${t('files.colours')}</h3>
        ${seeds?.length ? nothing : html`<p>${t(seeds === undefined ? 'veil.measuring' : seeds ? 'files.coloursNone' : 'files.coloursNot')}</p>`}
        ${seeds && seed !== null ? html`<mh-seed-picker label=${t('files.colours')} .seeds=${seeds} .value=${seed}
            @change=${(event: CustomEvent<{ seed: string }>) => { event.stopPropagation(); this.seed = event.detail.seed; this.tryOut(); }}></mh-seed-picker>
          <div class="tones">${MODES.map((mode) => html`<div class="tone" data-mode=${mode}><b>${t(`theme.mode.${mode}`)}</b>
            <div class="roles" aria-hidden="true"><i class="quiet"></i><i></i><i class="second"></i><i class="third"></i></div></div>`)}</div>` : nothing}</section>
      ${this.renderBehind()}
      ${full ? html`<mh-note icon="warning" tone="error">${t('import.full')}</mh-note>` : nothing}
      <div class="actions">
        ${full ? nothing : html`<mh-button block ?disabled=${seeds === undefined || (seed === null && !behind)} @click=${() => { this.keep(); }}><mh-icon name="palette"></mh-icon>${t('files.newTheme')}</mh-button>`}
        ${seed === null ? nothing : html`<mh-button variant="text" block @click=${() => { this.recolour(seed); }}>${t('files.onlyColour')}</mh-button>`}</div>
      <div role="status">${told ? html`<mh-note icon="check" tone="ok">${told}</mh-note>` : nothing}</div>`;
  }

  private renderBehind() {
    const { t, behind, mode, veil } = this;
    const least = behind ? this.measure() : {};
    return html`<div class="behind"><div class="row"><span class="label">${t('files.backdrop')}${behind && this.map ? html`<small>${t('files.backdropHelp', { ratio: ratioText(this.ratio(this.map, shownVeil(veil ?? undefined, least[mode])), t) })}</small>` : nothing}</span>
        <mh-switch label=${t('files.backdrop')} ?checked=${behind} @change=${(event: CustomEvent<{ checked: boolean }>) => { event.stopPropagation(); this.behind = event.detail.checked; this.tryOut(); }}></mh-switch></div>
      ${behind ? html`<mh-veil-slider .t=${t} .value=${veil} .least=${least} mode=${mode} @slide=${(event: CustomEvent<{ value: number }>) => { this.onVeil(event); }}
        @commit=${(event: CustomEvent<{ value: number }>) => { this.onVeil(event); }} @auto=${(event: Event) => { event.stopPropagation(); this.veil = null; this.tryOut(); }}></mh-veil-slider>` : nothing}</div>`;
  }

  /** How well the text that is worst off stands out over the photo now: of text alone, a mark may do with less. */
  private ratio(map: LightMap, veil: number): number {
    const tokens = this.coloursIn(this.mode);
    return ratioUnder(map, tokens, pairsOn('page', tokens).filter(({ min }) => min >= TEXT), layerOf('page'), veil);
  }
}

if (!customElements.get('mh-file-colours')) customElements.define('mh-file-colours', MhFileColours);

declare global {
  interface HTMLElementTagNameMap { 'mh-file-colours': MhFileColours }
}
