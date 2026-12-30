import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { mayBeFree } from '../../controls/real-state';
import { tilesFor } from '../../dashboard/classify';
import { isDeviceTile, type DeviceTileSpec, type TileSpec } from '../../dashboard/types';
import type { Device, Flow, HomeySnapshot } from '../../homey/types';
import type { Translate } from '../../i18n/index';
import type { Store } from '../../state/store';
import { chooseTemplate } from '../../templates/choose';
import { createTemplateSheets, partsOf, templateCss } from '../../templates/css';
import type { TemplateDraft } from '../../templates/edit';
import { createPreparer } from '../../templates/prepare';
import { placeOf, problemAt, sayProblem } from '../../templates/problems';
import { createTemplateRoom } from '../../templates/room';
import { inState, sampleFor, type PreviewState } from '../../templates/sample';
import type { TemplatesContext } from '../../templates/source';
import { canTemplate, type Block, type FaceSize, type ForKind, type PreparedTemplate, type TemplateSlot } from '../../templates/types';
import { neededIn } from '../../templates/values';
import type { CssAssets } from '../../theme/css/sanitize';
import { applyTokens } from '../../theme/engine';
import { computeLook, type Style } from '../../theme/styles';
import { picturesOf } from '../../theme/theme-assets';
import type { Mode, ShownDensity } from '../../theme/types';
import { checkNames } from '../../value-text/errors';
import type { ValueScope } from '../../value-text/scope';
import type { Slots } from '../../value-text/types';
import type { FilesContext, UiActions, UiContext } from '../app/context';
import { RUSTIG_STYLE } from '../apply-theme';
import '../parts/choice-group';
import '../parts/icon';
import { sharedStyles } from '../parts/shared-styles';
import '../tiles/index';
import { createTile, tileTag } from '../tiles/registry';
import type { FellControl } from '../tiles/template-controls';
import type { TileElement } from '../tiles/tile-base';
import { fieldStyles } from './block-props';
import './slot-list';
import { askedSlot } from './template-kinds';

/** The look a template is shown in: that of the dashboard, with the mode it has now. */
export interface TemplateLook { style: Style; seed: string; mode: Mode }

/** What a template is shown on. `own`: a device of this house; what is not is of an example house, and nobody here has it, like a `flow`. */
export interface TemplateExample { spec: TileSpec; device?: Device; flow?: Flow; own: boolean }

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

type Tile = TileElement<DeviceTileSpec>;
/** How the tile of each size stands there. */
interface Stand { wide: boolean; rows: 1 | 2; density: ShownDensity }
const STANDS: Readonly<Record<FaceSize, Stand>> = {
  wide: { wide: true, rows: 1, density: 'comfortable' }, small: { wide: false, rows: 1, density: 'phone' },
  tall: { wide: false, rows: 2, density: 'comfortable' }, large: { wide: true, rows: 2, density: 'comfortable' },
};
const SIZES: readonly FaceSize[] = ['wide', 'small', 'tall', 'large'];
const STATES: readonly { id: PreviewState; label: 'tile.on' | 'tile.off' | 'tile.unavailable' }[] = [{ id: 'on', label: 'tile.on' }, { id: 'off', label: 'tile.off' }, { id: 'unavailable', label: 'tile.unavailable' }];
const NO_FELL: readonly FellControl[] = [];

// ----- what it is shown on -----

/** Whether a template for these kinds can be on this tile. */
export const goesWith = (kinds: readonly ForKind[], spec: TileSpec): boolean => kinds.includes('any') || (kinds as readonly string[]).includes(spec.kind);

/** What a template for these kinds can be shown on of this house, by name: each device with its tiles, and none that can have no template. */
export function examplesFor(kinds: readonly ForKind[], { store, t }: Pick<UiContext, 'store' | 't'>): TemplateExample[] {
  const { compare } = new Intl.Collator(t.locale, { numeric: true, sensitivity: 'base' });
  return store.getDevices().flatMap((device): TemplateExample[] => (
    tilesFor(device).filter((spec) => isDeviceTile(spec) && canTemplate(spec) && goesWith(kinds, spec) && mayBeFree(spec, device)).map((spec) => ({ spec, device, own: true }))))
    .sort((one, other) => compare(one.device!.name, other.device!.name));
}

/** One of the example house. */
function madeUp(kinds: readonly ForKind[], t: Translate): TemplateExample {
  return { ...sampleFor(kinds[0] ?? 'any', t), own: false };
}

/** What a template is shown on to begin with: this device when it can be, else one of the house that can be reached, a lamp first where any kind will do. */
export function exampleFor(kinds: readonly ForKind[], ctx: Pick<UiContext, 'store' | 't'>, deviceId?: string): TemplateExample {
  const all = examplesFor(kinds, ctx);
  const there = all.filter(({ device }) => device!.available);
  const wanted: readonly ForKind[] = kinds.includes('any') ? ['light'] : kinds;
  return all.find(({ device }) => device!.id === deviceId) ?? there.find(({ spec }) => goesWith(wanted, spec)) ?? there[0] ?? all[0] ?? madeUp(kinds, ctx.t);
}

/**
 * The devices for what a template asks for. As somebody chose them; nothing chosen yet (`given` null), or something it cannot do
 * without: the first in the house that fits, or one of the example house (`samples`). `ownId`: the device of the tile, that others go before.
 */
export function fillSlots(asked: readonly TemplateSlot[], given: Slots | null, ctx: Pick<UiContext, 'store' | 't'>, ownId?: string): { slots: Slots; samples: readonly Device[] } {
  const samples: Device[] = [];
  const slots: Record<string, Slots[string]> = {};
  const devices = [...ctx.store.getDevices()].sort((one, other) => Number(one.id === ownId) - Number(other.id === ownId));
  for (const slot of asked) {
    const { name, value, fits } = askedSlot(slot);
    if (given && Object.hasOwn(given, name)) { slots[name] = given[name]!; continue; }
    if (given && slot.optional) continue;
    let device = devices.find((one) => (fits?.(one) ?? true) && one.available);
    if (!device) {
      device = madeUp(slot.kinds, ctx.t).device;
      if (!device) continue;
      samples.push(device);
    }
    const picked = value === 'value' ? tilesFor(device).flatMap((spec) => ('capabilityId' in spec && spec.capabilityId !== null ? [spec.capabilityId] : []))[0] : undefined;
    slots[name] = { deviceId: device.id, ...(picked === undefined ? {} : { capabilityId: picked }) };
  }
  return { slots, samples };
}

/** That it is the plain tile, and why; null: it is not. */
export function sayPlain({ read: { template, problems } }: TemplateDraft, t: Translate): string | null {
  if (template) return null;
  const count = Math.max(1, problems.filter(({ level }) => level === 'error').length);
  return count === 1 ? t('template.plain.one') : t('template.plain.many', { count });
}

// ----- the look -----

const looks = new WeakMap<Style, Map<string, Record<string, string>>>();
/** The values of a look in one of its modes, worked out once. */
export function valuesOf({ style, seed }: Omit<TemplateLook, 'mode'>, mode: Mode, density: ShownDensity = 'comfortable'): Record<string, string> {
  const known = looks.get(style) ?? new Map<string, Record<string, string>>();
  looks.set(style, known);
  const key = `${seed} ${mode} ${density}`;
  const values = known.get(key) ?? computeLook(style, { seed, mode, density }, false);
  known.set(key, values);
  return values;
}
const PLAIN_LOOK: TemplateLook = { style: RUSTIG_STYLE, seed: '', mode: 'light' };

/** Where the pictures are that own CSS names, as a tile gets them. */
const picturesAt = (files: FilesContext | undefined): CssAssets => ({
  picture(name, size) {
    const file = files?.find(name, 'photo') ?? files?.find(name, 'icon');
    return !file || (size === 'small' && file.info.noTile) ? null : file.address(size);
  },
});

// ----- the house as such a tile sees it -----

/** The devices that are shown another way than they are, or that nobody has, over those of the house, and a flow beside its own; and nobody who does anything. */
function staged(real: Store, stand: ReadonlyMap<string, Device>, flow: Flow | undefined): Store {
  let known: { of: HomeySnapshot; made: HomeySnapshot } | null = null;
  return {
    load: () => {}, apply: () => {}, touch: () => {}, setPlaces: () => {}, control: async () => {},
    getRoute: () => 'local',
    getDevice: (id) => stand.get(id) ?? real.getDevice(id),
    getDevices: () => [...real.getDevices().filter(({ id }) => !stand.has(id)), ...stand.values()],
    getSnapshot() {
      const of = real.getSnapshot();
      if (!of) return null;
      if (known?.of !== of) known = { of, made: { ...of, devices: { ...of.devices, ...Object.fromEntries(stand) }, flows: flow ? [...of.flows, flow] : of.flows } };
      return known.made;
    },
    // of these the preview hears itself, and then there is another house
    subscribeDevice: (id, listener) => (stand.has(id) ? () => {} : real.subscribeDevice(id, listener)),
    subscribeStructure: (listener) => real.subscribeStructure(listener),
  };
}

/** The spec of a tile that is only looked at: nothing is done with it, and nothing hides or colours it. */
function trialSpec(spec: TileSpec, size: FaceSize, use: string, slots: Slots): TileSpec {
  const { tap: _tap, hold: _hold, double: _double, show: _show, screens: _screens, limits: _limits, photo: _photo, phoneSize: _phone, cols: _cols, rows: _rows, template: _template, ...own } = spec as DeviceTileSpec;
  const { wide, rows } = STANDS[size];
  // the button of a flow is only wide by its columns
  const how = spec.kind === 'flow' ? { size: 'single', ...(wide ? { cols: 2 } : {}) } : { size: wide ? 'wide' : 'single', ...(rows > 1 ? { rows } : {}) };
  return { ...own, id: `${spec.id}:${size}`, ...how, template: { use, slots } } as TileSpec;
}

/**
 * How a template looks that is being written, on real tiles: wide and small, and in the other sizes it has a face of its own
 * for. With a device of the house or of an example house, as if it were on, off or not reachable, in light or in dark. It is
 * all for looking: no tile in it has a gesture of its own, nothing done there reaches a device or a flow, and nothing it tells
 * gets out. What the template could not draw there is said under it. Reports `example` { example } for another device, and
 * `slots` { slots } for another one that the template asks for.
 */
export class MhTemplatePreview extends LitElement {
  static override properties = {
    ctx: { attribute: false }, draft: { attribute: false }, example: { attribute: false }, slots: { attribute: false }, samples: { attribute: false }, scope: { attribute: false },
    tiles: { type: Number }, list: { type: String }, house: { type: Boolean }, look: { attribute: false },
    state: { state: true }, mode: { state: true }, fell: { state: true },
  };

  declare ctx: UiContext;
  declare draft: TemplateDraft;
  declare example: TemplateExample;
  /** The devices for what it asks for, and those of them that are of the example house (`fillSlots`). */
  declare slots: Slots;
  declare samples: readonly Device[];
  /** What its texts know there, to say which name in a choice means nothing; null: nothing is said about that. */
  declare scope: ValueScope | null;
  /** How many tiles of the dashboard are drawn with it. */
  declare tiles: number;
  /** How much its CSS may do here (`templateCss`). */
  declare list: 'wide' | 'narrow';
  /** It is of the house itself, and not of somebody else. */
  declare house: boolean;
  declare look: TemplateLook | null;
  private declare state: PreviewState;
  private declare mode: Mode | null;
  /** The controls that could not be there, by the size of the tile. */
  private declare fell: ReadonlyMap<FaceSize, readonly FellControl[]>;

  private readonly prepare = createPreparer();
  private readonly sheets = createTemplateSheets();
  private readonly room = createTemplateRoom();
  private readonly shown = new Map<FaceSize, Tile>();
  /** The text that is shown now, under a number that no other text has. */
  private text: { id: string; rev: number; text: string } | null = null;
  private sheet: { key: string; css: string } | null = null;
  /** What each device was made into, for as long as it is that device. */
  private stood: { from: Device; spec: TileSpec; state: PreviewState; to: Device } | null = null;
  private trial: { of: readonly unknown[]; ctx: UiContext } | null = null;
  private version = 0;
  /** What the list offers, until the house or the kinds are others. */
  private offered: { kinds: string; examples: TemplateExample[] } | null = null;
  private followed: { store: Store; ids: string } | null = null;
  private stops: (() => void)[] = [];
  private closed: HTMLElement | null = null;
  private readonly worn = new WeakMap<HTMLElement, Record<string, string>>();

  constructor() {
    super();
    this.slots = {};
    this.samples = [];
    this.scope = null;
    this.tiles = 0;
    this.list = 'wide';
    this.house = true;
    this.look = null;
    this.state = 'on';
    this.mode = null;
    this.fell = new Map();
  }

  static override styles = [sharedStyles, fieldStyles, css`
    :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-12); padding: var(--space-16); border-radius: var(--sheet-row-radius); background: var(--c-surface-container-low); }
    .choices { display: flex; flex-wrap: wrap; align-items: end; gap: var(--space-12); }
    .choices > .field { flex: 1 1 calc(var(--target-min) * 2.8); min-width: 0; }
    .choices > .state { flex-basis: 100%; }
    .choices select { height: var(--choice-height); line-height: var(--choice-height); font-size: var(--type-label-m-size); }
    /* what a section is, in the mode that was chosen: a tile is never on anything else */
    .ground { display: flex; flex-wrap: wrap; align-items: start; gap: var(--space-12); padding: var(--space-12); border-radius: var(--shape-lg); background: var(--section-bg); color: var(--section-fg); font-family: var(--font-family); }
    figure { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-6); margin: 0; min-width: 0; flex: 1 1 calc(var(--target-min) * 3); max-width: calc(var(--target-min) * 4); }
    figure.wide { flex: 2 1 calc(var(--target-min) * 5.5); max-width: calc(var(--target-min) * 7); }
    figcaption { font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); }
    .place { position: relative; display: grid; grid-template-columns: minmax(0, 1fr); }
    .corner { position: absolute; top: 0; right: 0; z-index: var(--layer-box-controls); box-sizing: border-box; width: var(--target-min); height: var(--target-min); display: grid; place-items: center; pointer-events: none; --icon-size: var(--icon-m); }
    .corner, .mark { border: var(--add-slot-border-width) dashed var(--c-primary); border-radius: var(--shape-md); }
    .about { display: flex; align-items: center; gap: var(--space-8); margin: 0; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    .mark { flex: none; box-sizing: border-box; width: var(--icon-m); height: var(--icon-m); border-radius: var(--shape-sm); }
    .plain { display: grid; justify-items: start; gap: var(--space-8); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    .pill { display: flex; align-items: center; gap: var(--space-8); padding: var(--space-6) var(--space-12); border-radius: var(--shape-lg); background: var(--banner-bg); color: var(--banner-fg); font-weight: var(--weight-strong); --icon-size: var(--icon-s); }
    .warnings { display: grid; gap: var(--space-6); margin: 0; padding: 0; list-style: none; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); }
    .warnings li { display: flex; gap: var(--space-8); overflow-wrap: anywhere; --icon-size: var(--icon-s); }
    .warnings mh-icon { flex: none; color: var(--c-warn); }
  `];

  // ----- what it follows -----

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.leave();
  }

  private leave(): void {
    for (const stop of this.stops.splice(0)) stop();
    this.followed = null;
  }

  /** Hears the house from now on, unless it does so already: what there is to choose from, and the device that it is shown on. */
  private follow(): void {
    const { ctx: { store }, example } = this;
    const ids = example.own ? example.device?.id ?? '' : '';
    if (!this.isConnected || (this.followed?.store === store && this.followed.ids === ids)) return;
    this.leave();
    this.followed = { store, ids };
    this.stops = [store.subscribeStructure(() => { this.offered = null; this.requestUpdate(); }), ...(ids === '' ? [] : [store.subscribeDevice(ids, () => this.requestUpdate())])];
    this.offered = null;
  }

  // ----- the tiles -----

  protected override willUpdate(): void {
    const { ctx, draft, example } = this;
    if (!ctx || !draft || !example) return;
    this.follow();
    if (this.text?.text !== draft.text || this.text.id !== draft.id) this.text = { id: draft.id, rev: (this.text?.rev ?? 0) - 1, text: draft.text };
    const trial = this.stage();
    const sizes = this.sizes;
    for (const size of SIZES) {
      if (sizes.includes(size)) this.put(size, trial);
      else this.shown.delete(size);
    }
  }

  /** Those it has a face of its own for beside the two that every template is shown in; the button of a flow has one row. */
  private get sizes(): readonly FaceSize[] {
    const faces = this.example.spec.kind === 'flow' ? [] : this.draft.read.template?.faces ?? [];
    return SIZES.filter((size) => size === 'wide' || size === 'small' || faces.some((face) => face.sizes.includes(size)));
  }

  /** What the tiles get of the page: another one as soon as any of them can be drawn another way. */
  private stage(): UiContext {
    const { ctx, example, state, samples, house, list, text } = this;
    const stands = new Map(samples.map((device) => [device.id, device]));
    const real = example.own && example.device ? ctx.store.getDevice(example.device.id) ?? example.device : example.device;
    if (real && isDeviceTile(example.spec)) {
      const known = this.stood;
      if (known?.from !== real || known.spec !== example.spec || known.state !== state) this.stood = { from: real, spec: example.spec, state, to: inState(real, example.spec, state) };
      stands.set(real.id, this.stood!.to);
    }
    const of = [ctx, text, house, list, this.look, samples, this.stood?.to, example.flow, ctx.files?.version()];
    if (this.trial?.of.every((one, at) => one === of[at])) return this.trial.ctx;

    const store = staged(ctx.store, stands, example.flow);
    const entry = text!;
    const templates: TemplatesContext = {
      version: this.version += 1,
      choose: (spec, device) => chooseTemplate(spec, device, {
        doc: { revision: 0, items: [{ id: entry.id, text: entry.text, rev: 0, from: house ? 'house' : 'other' }], themes: {} },
        theme: null, prepare: this.prepare, getDevice: (id) => store.getDevice(id), writtenHere: () => true, safe: false, contrast: false, preview: entry,
      }),
      sheet: (prepared) => this.sheetOf(prepared),
      room: this.room,
    };
    const { widgets: _widgets, camera: _camera, box: _box, popups: _popups, plans: _plans, smart: _smart, ...rest } = ctx;
    this.trial = { of, ctx: {
      ...rest, store, templates, actions: NO_ACTIONS, busy: () => null,
      status: () => ({ ...ctx.status(), route: 'local', canControl: true, canStartFlows: true }),
    } };
    return this.trial.ctx;
  }

  private sheetOf({ id, rev, template }: PreparedTemplate): CSSStyleSheet | null {
    if (template.css.trim() === '') return null;
    const { ctx: { files, box }, list } = this;
    const look = this.look ?? PLAIN_LOOK;
    const calm = box?.calm ?? false;
    const both = [valuesOf(look, 'light'), valuesOf(look, 'dark')];
    const key = [id, rev, list, calm, look.seed, both[0]!['--c-surface'], files?.version()].join(' ');
    if (this.sheet?.key !== key) {
      const { css: written } = templateCss(template.css, partsOf(template), { list, prefix: id, looks: both, calm, pictures: picturesOf(files?.source.view().files ?? []), assets: picturesAt(files) });
      this.sheet = { key, css: written };
    }
    return this.sheets.of(key, this.sheet.css);
  }

  /** The tile of a size with what it is to show now; it stays the same one as long as it is of the same kind. */
  private put(size: FaceSize, ctx: UiContext): void {
    const { example: { spec }, slots, draft } = this;
    const { wide, density } = STANDS[size];
    let tile = this.shown.get(size);
    if (tile?.localName !== tileTag(spec.kind)) {
      tile = createTile(trialSpec(spec, size, draft.id, slots), ctx, density) as Tile;
      tile.addEventListener('template-fell', (event) => { this.fell = new Map(this.fell).set(size, (event as CustomEvent<{ fell: readonly FellControl[] }>).detail.fell); });
      this.shown.set(size, tile);
      this.fell = new Map(this.fell).set(size, NO_FELL);
    }
    const own = trialSpec(spec, size, draft.id, slots);
    if (JSON.stringify(tile.spec) !== JSON.stringify(own)) tile.spec = own as DeviceTileSpec;
    if (tile.ctx !== ctx) tile.ctx = ctx;
    tile.wide = wide;
  }

  // ----- what is there to choose -----

  private get examples(): readonly TemplateExample[] {
    // while there is a mistake in the kinds, those of before are still the ones
    const kinds = this.draft.read.draft?.kinds ?? [];
    const key = kinds.join(' ');
    if (key !== '' && this.offered?.kinds !== key) this.offered = { kinds: key, examples: examplesFor(kinds, this.ctx) };
    return this.offered?.examples ?? [];
  }

  /** Which of those it is shown on; a tile of the dashboard has another name than one that was made for the choice. */
  private get at(): number {
    const { examples, example: { own, spec, device } } = this;
    if (!own) return -1;
    const valueOf = (one: TileSpec): string | null | undefined => ('capabilityId' in one ? one.capabilityId : undefined);
    const same = examples.findIndex((one) => one.device?.id === device?.id && one.spec.kind === spec.kind && valueOf(one.spec) === valueOf(spec));
    return same === -1 ? examples.findIndex((one) => one.device?.id === device?.id) : same;
  }

  private pick(at: number): void {
    const example = this.examples[at] ?? madeUp(this.draft.read.draft?.kinds ?? [], this.ctx.t);
    this.dispatchEvent(new CustomEvent('example', { detail: { example }, bubbles: true, composed: true }));
  }

  /** What each is called; with the value it is about where the same device is there more than once. */
  private nameOf({ spec, device }: TemplateExample, all: readonly TemplateExample[]): string {
    const { t } = this.ctx;
    const name = device?.name.trim() || t('tile.unnamed');
    const id = 'capabilityId' in spec ? spec.capabilityId : null;
    const title = id === null ? undefined : device?.capabilities[id]?.title.trim() || id;
    return title !== undefined && all.filter((one) => one.device?.id === device?.id).length > 1 ? t('tile.join', { a: name, b: title }) : name;
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed);
    const { ctx, draft, example } = this;
    if (!ctx || !draft || !example) return;
    const select = this.shadowRoot!.querySelector('select')!;
    // only now it has its choices
    select.value = String(this.at);
    const ground = this.shadowRoot!.querySelector<HTMLElement>('.ground')!;
    this.close(ground);
    this.dress(ground, 'comfortable');
    this.dress(ground.querySelector<HTMLElement>('[data-size="small"] .place')!, 'phone');
  }

  /** Nothing that the tiles tell goes on from here. */
  private close(ground: HTMLElement): void {
    if (this.closed === ground) return;
    this.closed = ground;
    for (const type of TILE_EVENTS) ground.addEventListener(type, (event) => event.stopPropagation());
  }

  private dress(place: HTMLElement, density: ShownDensity): void {
    const look = this.look ?? PLAIN_LOOK;
    const values = valuesOf(look, this.mode ?? look.mode, density);
    if (this.worn.get(place) === values) return;
    this.worn.set(place, values);
    applyTokens(place, values);
  }

  // ----- what is said about it -----

  /** The controls that could not be there, and a name in a choice that means nothing: that choice is as if it were not so. */
  private get warnings(): string[] {
    const { draft: { text, read: { template, texts } }, scope, fell, ctx: { t }, sizes } = this;
    if (!template) return [];
    const inLine = (line: number, said: string): string => t('template.line', { line, text: said });
    const blockOf = (key: string): Block | undefined => {
      const [face, ...steps] = key.split('.').map(Number);
      let [block, among]: [Block | undefined, readonly Block[]] = [undefined, template.faces[face!]?.blocks ?? []];
      for (const step of steps) [block, among] = [among[step], among[step]?.children ?? []];
      return block;
    };
    const drawn = sizes.flatMap((size) => (fell.get(size) ?? NO_FELL).flatMap(({ key, why }) => {
      const block = blockOf(key);
      if (!block) return [];
      const problem = problemAt(text, why, block.at, { level: 'warning', with: { size, block: block.kind } });
      return [inLine(problem.line, sayProblem(problem, t))];
    }));
    const names = [...texts].flatMap(([block, { text: parsed }]) => {
      if (!scope || !parsed?.ok) return [];
      const needed = new Set(neededIn(parsed));
      const { line } = placeOf(text, block.at);
      return checkNames({ ...parsed, names: parsed.names.filter((name) => !needed.has(name)) }, scope, block.text ?? '', t).map((problem) => inLine(line, problem.text));
    });
    return [...new Set([...drawn, ...names])];
  }

  private renderPlain(): TemplateResult | typeof nothing {
    const { draft, tiles, ctx: { t } } = this;
    const plain = sayPlain(draft, t);
    if (plain === null) return nothing;
    return html`<div class="plain"><span class="pill"><mh-icon name="error" filled></mh-icon>${plain}</span>
      ${tiles === 0 ? nothing : html`<span>${tiles === 1 ? t('template.plainTiles.one') : t('template.plainTiles.many', { count: tiles })}</span>`}</div>`;
  }

  private renderChoices(): TemplateResult {
    const { ctx: { t }, examples, state } = this;
    const mode = this.mode ?? (this.look ?? PLAIN_LOOK).mode;
    return html`<div class="choices">
      <div class="field"><label for="with">${t('template.with')}</label><div class="select"><select id="with" @change=${(event: Event) => { event.stopPropagation(); this.pick(Number((event.target as HTMLSelectElement).value)); }}>
        ${examples.map((example, at) => html`<option value=${at}>${this.nameOf(example, examples)}</option>`)}<option value="-1">${t('template.withSample')}</option></select><mh-icon name="keyboard_arrow_down"></mh-icon></div></div>
      <div class="field"><span class="label" aria-hidden="true">${t('template.mode')}</span><mh-choice-group label=${t('template.mode')} .options=${(['light', 'dark'] as const).map((id) => ({ id, label: t(`theme.mode.${id}`) }))} .value=${mode}
        @change=${(event: CustomEvent<{ value: Mode }>) => { event.stopPropagation(); this.mode = event.detail.value; }}></mh-choice-group></div>
      <div class="field state"><span class="label" aria-hidden="true">${t('template.state')}</span><mh-choice-group label=${t('template.state')} .options=${STATES.map(({ id, label }) => ({ id, label: t(label) }))} .value=${state}
        @change=${(event: CustomEvent<{ value: PreviewState }>) => { event.stopPropagation(); this.state = event.detail.value; }}></mh-choice-group></div>
    </div>`;
  }

  private renderTile(size: FaceSize): TemplateResult {
    const { t } = this.ctx;
    return html`<figure class=${STANDS[size].wide ? 'wide' : ''} data-size=${size}><div class="place">${this.shown.get(size)}<span class="corner" aria-hidden="true"><mh-icon name="more_vert"></mh-icon></span></div>
      <figcaption>${size === 'wide' || size === 'small' ? t(`template.sizeHint.${size}`) : t(`template.size.${size}`)}</figcaption></figure>`;
  }

  override render() {
    const { ctx, draft, example, trial, slots, warnings } = this;
    if (!ctx || !draft || !example || !trial) return nothing;
    const { t } = ctx;
    const asked = draft.read.template?.slots ?? [];
    return html`${this.renderChoices()}
      <div class="ground">${this.sizes.map((size) => this.renderTile(size))}</div>
      ${this.renderPlain()}
      ${warnings.length === 0 ? nothing : html`<ul class="warnings">${warnings.map((said) => html`<li><mh-icon name="warning"></mh-icon><span>${said}</span></li>`)}</ul>`}
      <p class="about"><span class="mark" aria-hidden="true"></span><span>${t('template.corner')}</span></p>
      ${asked.length === 0 ? nothing : html`<mh-slot-list .ctx=${trial.ctx} .asked=${asked.map(askedSlot)} .slots=${slots}></mh-slot-list>`}`;
  }
}

if (!customElements.get('mh-template-preview')) customElements.define('mh-template-preview', MhTemplatePreview);

declare global {
  interface HTMLElementTagNameMap { 'mh-template-preview': MhTemplatePreview }
}
