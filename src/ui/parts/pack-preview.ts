import { LitElement, css, html, type PropertyValues } from 'lit';
import { mayBeFree } from '../../controls/real-state';
import { tilesFor } from '../../dashboard/classify';
import { isDeviceTile, type DeviceTileSpec, type TileSpec } from '../../dashboard/types';
import type { Waiting } from '../../files/incoming';
import { keptOffTiles } from '../../files/no-tile';
import { assetName, createFileLookup, type FileLookup } from '../../files/resolve';
import { createNoFiles } from '../../files/source';
import type { FileType, SeenFile, StoredFile } from '../../files/types';
import type { Device, Flow, HomeySnapshot } from '../../homey/types';
import type { Store } from '../../state/store';
import { chooseTemplate } from '../../templates/choose';
import { createTemplateSheets, partsOf, templateCss } from '../../templates/css';
import { createPreparer } from '../../templates/prepare';
import { createTemplateRoom } from '../../templates/room';
import { sampleFor } from '../../templates/sample';
import type { TemplatesContext } from '../../templates/source';
import { canTemplate, type ForKind, type PreparedTemplate, type TemplateKinds, type TemplatesDoc } from '../../templates/types';
import { shownSeed } from '../../theme/choose';
import { applyTokens } from '../../theme/engine';
import { lettersOf } from '../../theme/letters';
import type { ThemeFile } from '../../theme/look';
import type { ShapePick } from '../../theme/picks';
import { shapeRoom } from '../../theme/shapes';
import { computeLook, styleOf } from '../../theme/styles';
import type { Pictures } from '../../theme/theme-assets';
import type { Mode } from '../../theme/types';
import type { Slots } from '../../value-text/types';
import type { FilesContext, StyleContext, UiActions, UiContext } from '../app/context';
import { applyTileShape } from '../apply-theme';
import { boxOf, ownCss, PLAIN_BOX, type OwnCss } from '../own-css';
import { createOwnLetters, type OwnLetters } from '../own-letters';
import '../tiles/index';
import { createTile, tileTag } from '../tiles/registry';
import { sharedStyles } from './shared-styles';

/** A file that waits for a yes. `average`: the colour of all of it together; `contents`: of letters, which show nothing by an address. */
export type PackWaiting = Waiting & { average?: string | undefined; contents?: Uint8Array | undefined };
/** The tile it is shown on. `samples`: what is on it and is not in this house. */
export interface PreviewTile { spec: TileSpec; samples: readonly Device[]; flow?: Flow }

/**
 * Everything a tile, or whatever is in one, tells the page around it. Of a tile that is only looked at the page hears none of
 * it: nothing opens, nothing is asked and nothing starts.
 */
export const TILE_EVENTS: readonly string[] = [
  'tile-flow', 'tile-menu', 'tile-resize', 'tile-resize-measure', 'tile-shape', 'tile-size', 'template-fell',
  'dim', 'confirm-danger', 'hold-hint', 'go', 'ask', 'slide', 'commit', 'step', 'change', 'input', 'submit', 'select', 'close',
  'chart-read', 'photo-shown', 'photo-failed', 'list-count', 'cover-tap', 'widget-anew', 'widget-height', 'widget-leave', 'tile-widget-ready', 'face-fault',
];

/** Whatever is done with such a tile, nothing comes of it. */
const NO_ACTIONS: UiActions = {
  toggle: () => {}, slide: () => {}, press: () => {}, setCapability: () => {}, guard: () => {}, lamps: () => {}, nudge: () => {}, aim: () => {},
  startFlow: async () => true, openDevice: () => {},
};
const NOWHERE = createNoFiles();
const NO_TEMPLATES: TemplatesDoc = { revision: 0, items: [], themes: {} };
const TYPES: Readonly<Record<Waiting['kind'], FileType>> = { photo: 'image/webp', font: 'font/woff2', icon: 'image/svg+xml' };
/** Own CSS is written for the tiles of the dashboard; here it is that of one tile. */
const ON_PAGE = 'mh-app::part(';
const HERE = '.shown::part(';

/** The first tile of this house that a package draws, of the kinds in their order; of the example house where there is none. */
export function previewTile(kinds: TemplateKinds, { store, t }: Pick<UiContext, 'store' | 't'>): PreviewTile {
  const drawn = Object.entries(kinds).filter(([, use]) => use !== false).map(([kind]) => kind as ForKind);
  const wanted = drawn.length > 0 ? drawn : (['light'] as const);
  const specs = store.getDevices().filter(({ available }) => available)
    .flatMap((device) => tilesFor(device).filter((spec) => isDeviceTile(spec) && canTemplate(spec) && mayBeFree(spec, device)));
  for (const kind of wanted) {
    const spec = specs.find((own) => own.kind === (kind === 'any' ? 'light' : kind)) ?? (kind === 'any' ? specs[0] : undefined);
    if (spec) return { spec, samples: [] };
  }
  const sample = sampleFor(wanted[0]!, t);
  return 'device' in sample ? { spec: sample.spec, samples: [sample.device] } : { spec: sample.spec, samples: [], flow: sample.flow };
}

/** The house with what it does not have beside it, and nobody who does anything. */
function staged(real: Store, { samples, flow }: PreviewTile): Store {
  const stand = new Map(samples.map((device) => [device.id, device]));
  let known: { of: HomeySnapshot; made: HomeySnapshot } | null = null;
  return {
    load: () => {}, apply: () => {}, touch: () => {}, setPlaces: () => {}, control: async () => {},
    getRoute: () => 'local',
    getDevice: (id) => stand.get(id) ?? real.getDevice(id),
    getDevices: () => [...real.getDevices(), ...samples],
    getSnapshot() {
      const of = real.getSnapshot();
      if (!of) return null;
      if (known?.of !== of) known = { of, made: { ...of, devices: { ...of.devices, ...Object.fromEntries(stand) }, flows: flow ? [...of.flows, flow] : of.flows } };
      return known.made;
    },
    subscribeDevice: (id, listener) => (stand.has(id) ? () => {} : real.subscribeDevice(id, listener)),
    subscribeStructure: (listener) => real.subscribeStructure(listener),
  };
}

/** The spec of a tile that is only looked at: nothing is done with it, and nothing hides or colours it. */
function trialSpec(spec: TileSpec): TileSpec {
  const { tap: _tap, hold: _hold, double: _double, show: _show, screens: _screens, limits: _limits, photo: _photo, phoneSize: _phone, cols: _cols, rows: _rows, template: _template, ...own } = spec as DeviceTileSpec;
  return { ...own, id: `preview:${spec.id}`, ...(spec.kind === 'flow' ? { size: 'single', cols: 2 } : { size: 'wide' }) } as TileSpec;
}

/** What waits, as a file of the house: it has no number there yet. */
function seenOf({ name, kind, bytes, colours, average }: PackWaiting): SeenFile {
  const info: SeenFile = { id: `waiting-${name}`, name, aliases: [], kind, type: TYPES[kind], bytes, small: 0, light: false, added: '', ...(colours ? { colours } : {}), ...(average === undefined ? {} : { average }), from: 'package' };
  // what the house leaves off its tiles once it has it
  return keptOffTiles(info as StoredFile) ? { ...info, noTile: true } : info;
}

/**
 * One tile as somebody else's package would draw it here, for beside the words that say what it is. It wears the colours of the
 * package itself, has the own CSS of the theme on itself alone, and shows what waits on this page without a request for it. It
 * is only for looking: no finger, key or screen reader gets to it, and nothing it tells gets out.
 */
export class MhPackPreview extends LitElement {
  static override properties = {
    ctx: { attribute: false }, file: { attribute: false }, seed: { type: String }, mode: { type: String }, example: { attribute: false }, doc: { attribute: false }, slots: { attribute: false },
    files: { attribute: false }, waiting: { attribute: false }, allowed: { type: Boolean }, off: { type: Boolean },
  };

  declare ctx: UiContext;
  declare file: ThemeFile;
  /** The base colour that is chosen here; a theme can keep one of its own. */
  declare seed: string;
  declare mode: Mode;
  declare example: PreviewTile;
  /** The templates it would have; null draws the plain tile. */
  declare doc: TemplatesDoc | null;
  declare slots: Slots;
  /** The files of the house, for what it has already; and those that wait for a yes. */
  declare files: FilesContext | undefined;
  declare waiting: readonly PackWaiting[];
  /** All of its CSS is used, as on a device that allowed it. */
  declare allowed: boolean;
  /** Nothing of one's own is shown, as on the safe page. */
  declare off: boolean;

  private readonly prepare = createPreparer();
  private readonly sheets = createTemplateSheets();
  private readonly room = createTemplateRoom();
  private sheet: CSSStyleSheet | null = null;
  private letters: OwnLetters | null = null;
  private lookup: FilesContext = { find: () => null, source: NOWHERE, version: () => 0 };
  private tile: HTMLElement & { spec: TileSpec; ctx: UiContext } | null = null;
  private version = 0;

  constructor() {
    super();
    this.seed = '';
    this.mode = 'light';
    this.doc = null;
    this.slots = {};
    this.files = undefined;
    this.waiting = [];
    this.allowed = false;
    this.off = false;
  }

  static override styles = [sharedStyles, css`
    /* whatever its CSS does, it stays within its own edges: nothing of it lies over the words and the buttons around it */
    :host { contain: layout paint; display: grid; box-sizing: border-box; min-height: var(--pack-preview-height); padding: var(--space-12); border-radius: var(--shape-lg); background: var(--section-bg); color: var(--section-fg); font-family: var(--font-family); pointer-events: none; }
    .ground { display: grid; grid-template-columns: minmax(0, 1fr); align-items: center; min-width: 0; }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    this.setAttribute('aria-hidden', 'true');
    this.inert = true;
    if (this.hasUpdated) this.requestUpdate('file', undefined);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.letters?.stop();
    this.letters = null;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    const { ctx, file, example, mode } = this;
    if (!ctx || !file || !example) return;
    if (['file', 'seed', 'mode'].some((name) => changed.has(name as keyof MhPackPreview))) applyTokens(this, this.valuesIn(mode));
    if (changed.has('files') || changed.has('waiting')) this.lookup = this.filesOf();
    // a change that is drawn after it went must not hang its letters on the page again
    if (this.isConnected) {
      this.letters ??= createOwnLetters(document, () => this.lookup);
      this.letters.want(this.off ? [] : this.allowed ? lettersOf(file) : lettersOf(withoutCss(file)));
    }
    const own = this.stage();
    const spec = trialSpec(example.spec);
    if (this.tile?.localName !== tileTag(spec.kind)) {
      this.tile = createTile(spec, own, 'comfortable') as NonNullable<typeof this.tile>;
      this.tile.classList.add('shown');
      Object.assign(this.tile, { wide: true });
    } else {
      if (JSON.stringify(this.tile.spec) !== JSON.stringify(spec)) this.tile.spec = spec;
      this.tile.ctx = own;
    }
  }

  private valuesIn(mode: Mode): Record<string, string> {
    const { file, seed } = this;
    return computeLook(styleOf(file), { seed: shownSeed(file, seed) ?? seed, mode, density: 'comfortable' }, false);
  }

  /** What the tile gets of the page. */
  private stage(): UiContext {
    const { ctx, file, example, doc, slots, lookup, off } = this;
    const { picks } = styleOf(file);
    const shape: ShapePick | null = !off && picks.tileShape && 'shape' in picks.tileShape ? picks.tileShape : null;
    const calm = ctx.box?.calm ?? false;
    const css = this.cssOf(calm);
    this.wear(css, calm);
    const style: StyleContext = {
      iconFiles: off ? {} : picks.iconFiles, ownLetters: !off && lettersOf(file).length > 0,
      shape: shape && 'shape' in shape ? { name: shape.shape, room: shapeRoom(shape.shape), mask: null } : null,
    };
    applyTileShape(this, style.shape);

    const store = staged(ctx.store, example);
    const templates: TemplatesContext = {
      version: this.version += 1,
      choose: (spec, device) => chooseTemplate(spec, device, {
        doc: doc ?? NO_TEMPLATES, theme: file.id, themeSlots: { [file.id]: slots }, prepare: this.prepare, getDevice: (id) => store.getDevice(id), writtenHere: () => true, safe: off, contrast: false,
      }),
      sheet: (prepared) => this.sheetOf(prepared, calm),
      room: this.room,
    };
    const { widgets: _widgets, camera: _camera, popups: _popups, plans: _plans, smart: _smart, ...rest } = ctx;
    return {
      ...rest, store, templates, style, files: { ...lookup, version: () => this.version }, box: { ...boxOf(css, new Map(), '', PLAIN_BOX, calm, shape), report: () => {} },
      actions: NO_ACTIONS, busy: () => null, status: () => ({ ...ctx.status(), route: 'local', canControl: true, canStartFlows: true }),
    };
  }

  // ----- what waits, and what the house has -----

  private filesOf(): FilesContext {
    const { files, waiting } = this;
    const come = waiting.filter(({ why, there }) => why === null && !there);
    const infos = new Map(come.map((one) => [one, seenOf(one)]));
    const find: FileLookup = (ref, kind) => {
      const name = assetName(ref) ?? ref;
      const own = come.find((one) => one.name === name);
      if (!own) return files ? files.find(ref, kind) : createFileLookup(NOWHERE)(ref, kind);
      return own.kind === kind ? { info: infos.get(own)!, address: () => own.preview, bytes: async () => own.contents ?? null, light: async () => null } : null;
    };
    return { find, source: files?.source ?? NOWHERE, version: () => this.version };
  }

  /** The colours of a file by its name, for whether something looks like an alarm with it. */
  private readonly pictures: Pictures = (name) => {
    const { info } = this.lookup.find(name, 'photo') ?? this.lookup.find(name, 'icon') ?? {};
    return info ? [...info.colours ?? [], ...(info.average === undefined ? [] : [info.average])] : [];
  };

  // ----- its CSS -----

  /** The own CSS of the theme, as that of somebody else on this device. */
  private cssOf(calm: boolean): OwnCss {
    const { file, allowed, off, lookup } = this;
    // only an address of the page itself gets into a sheet, so what waits is put in its place once it is written
    const files: FileLookup = (ref, kind) => {
      const found = lookup.find(ref, kind);
      return found?.address()?.startsWith('data:') ? { ...found, address: () => standIn(found.info) } : found;
    };
    return ownCss({ shown: file, resting: file, cssFrom: { [file.id]: 'other' }, allowed: () => allowed, role: 'edit', off, calm, files, here: () => true });
  }

  private wear(css: OwnCss, calm: boolean): void {
    let text = [css.dashboard, (calm ? css.plain : css.effects).dashboard].filter(Boolean).join('\n').replaceAll(ON_PAGE, HERE);
    for (const { name, preview } of this.waiting) {
      if (preview !== null) text = text.replaceAll(standIn({ name }), preview);
    }
    this.sheet ??= sheetIn(this.renderRoot as ShadowRoot);
    this.sheet?.replaceSync(text);
  }

  private sheetOf({ id, template }: PreparedTemplate, calm: boolean): CSSStyleSheet | null {
    if (template.css.trim() === '') return null;
    const list = this.allowed ? 'wide' : 'narrow';
    const { css: written } = templateCss(template.css, partsOf(template), {
      list, prefix: id, looks: [this.valuesIn('light'), this.valuesIn('dark')], calm, pictures: this.pictures,
      assets: { picture: (name, size) => {
        const file = this.lookup.find(name, 'photo') ?? this.lookup.find(name, 'icon');
        return !file || (size === 'small' && file.info.noTile) ? null : file.address(size);
      } },
    });
    return this.sheets.of(written, written);
  }

  // ----- the tile -----

  override render() {
    return html`<div class="ground">${this.tile}</div>`;
  }

  protected override firstUpdated(): void {
    const ground = this.shadowRoot!.querySelector('.ground')!;
    for (const type of TILE_EVENTS) ground.addEventListener(type, (event) => event.stopPropagation());
  }
}

const withoutCss = ({ css: _css, ...file }: ThemeFile): ThemeFile => file;

/** Where a file that waits would be on this page, if it were there: nothing ever asks for it. */
const standIn = ({ name }: Pick<SeenFile, 'name'>): string => new URL(`/waiting/${name}/`, document.baseURI).href;

/** A sheet of its own on the shadow root, after the others; null where the browser has none. */
function sheetIn(root: ShadowRoot): CSSStyleSheet | null {
  try {
    const sheet = new CSSStyleSheet();
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
    return sheet;
  } catch {
    return null;
  }
}

if (!customElements.get('mh-pack-preview')) customElements.define('mh-pack-preview', MhPackPreview);

declare global {
  interface HTMLElementTagNameMap { 'mh-pack-preview': MhPackPreview }
}
