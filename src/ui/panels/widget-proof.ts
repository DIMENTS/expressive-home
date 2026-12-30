import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { guard } from 'lit/directives/guard.js';
import { keyed } from 'lit/directives/keyed.js';
import { live } from 'lit/directives/live.js';
import type { WidgetSettingValue, WidgetTileSpec } from '../../dashboard/types';
import '../../i18n/english';
import { createTranslate, t as dutch, type Language, type MessageKey, type Translate } from '../../i18n';
import type { TileLayout } from '../../layout/types';
import { applyTokens } from '../../theme/engine';
import { computeLook, type Style } from '../../theme/styles';
import type { Mode, ShownDensity } from '../../theme/types';
import { chosenOf } from '../../widgets/chosen';
import { withLine, type PointAsk, type ProofLine } from '../../widgets/host';
import { describePermissions, permissionsOf } from '../../widgets/permissions';
import { ownSettings } from '../../widgets/settings';
import { TEMPLATE_KINDS, type TemplateKind } from '../../templates/types';
import { STORE_MAX } from '../../widgets/stores';
import type { WidgetFrom } from '../../widgets/widget-library';
import { drawsKinds, firstSize, type WidgetFile } from '../../widgets/widget-file';
import type { FrameFault } from '../../widgets/workbench/problems';
import { alarmOn, createProofContext, createTileStage, guessSettings, proofSizes, proofTile, type Proof, type ProofHouse, type ProofSize, type ProofTile, type TileStage } from '../../widgets/workbench/proof';
import { readCode } from '../../widgets/workbench/read-code';
import { whereIs, type PieceAt, type PointedPiece } from '../../widgets/workbench/where';
import type { UiContext } from '../app/context';
import { insetsOf, sameInsets, type FullAlarm, type WidgetInsets } from '../model/full-view';
import { phoneWide } from '../model/phone-tiles';
import { roomPicks } from '../model/widget-picks';
import '../parts/button';
import '../parts/choice-group';
import type { MhChoiceGroup } from '../parts/choice-group';
import '../parts/corner-button';
import type { MhCornerButton } from '../parts/corner-button';
import '../parts/fold-row';
import '../parts/full-alarm';
import '../parts/icon';
import '../parts/note';
import '../parts/point-at';
import type { MhPointAt } from '../parts/point-at';
import { keptLetters, sharedStyles } from '../parts/shared-styles';
import '../parts/switch';
import { pixels } from '../pixels';
import '../tiles/index';
import { starting, type MhOwnWidget, type OwnTrial } from '../tiles/own-widget';
import { createTile } from '../tiles/registry';
import type { TileElement } from '../tiles/tile-base';
import type { MhTileWidget } from '../tiles/tile-widget';
import '../tiles/widget-tile';
import type { MhWidgetTile } from '../tiles/widget-tile';
import type { PickFileDetail } from './pick-file';
import { WidgetFields, type PickOption, type WidgetPicks } from './widget-fields';

/** The look of the dashboard as it is now; a trial begins light or dark as that is. */
export interface ProofLook { style: Style; seed: string; mode: Mode; density: ShownDensity }

/** So long after the last change a trial starts: not at every letter. */
const REST_MS = 800;
/** The tile of a trial has a name that no tile of a dashboard has: whether it hung the page is kept under it. */
const markOf = (id: string): string => `proof:${id}`;
const KILO = 1024;

/**
 * What the tile of a trial, what is drawn over it and the fields for its settings say. A dashboard would do something with it,
 * and this one is none: all of it ends at the edge of the trial.
 */
export const PROOF_RIM = [
  'ask', 'change', 'chart-read', 'choose', 'close', 'commit', 'confirm-danger', 'corner-go', 'cover-tap', 'dim', 'face-fault', 'go', 'hold-hint', 'input', 'list-count', 'move', 'open-device', 'photo-failed',
  'photo-shown', 'point', 'remove', 'select', 'set-store', 'set-store-title', 'set-tile', 'slide', 'step', 'stop', 'strip-height', 'submit', 'template-fell', 'tile-flow', 'tile-menu', 'tile-resize', 'tile-resize-measure', 'tile-shape', 'tile-size', 'tile-widget-ready', 'toggle', 'told', 'widget-anew', 'widget-height', 'widget-leave',
] as const;

type Settings = Record<string, WidgetSettingValue>;
type Lit = PropertyValues<MhWidgetProof>;
/** A line of the log, with what the widget had then: after another start that can be something else. */
type Heard = ProofLine & { rooms?: number; devices?: number };

/** A widget with who made it: also when it still runs while other work is open. */
interface Made { widget: WidgetFile; from: WidgetFrom }
/** One start of a widget: its house, what it keeps and its frame are new, and go with it. */
interface Run extends Made { key: string; house: ProofHouse; proof: Proof; ctx: UiContext; ears: Omit<OwnTrial, 'mode'>; tile: Drawn | null }
/** The tile that it draws, for a widget that draws tiles. `given`: from what the tile has what it has now. */
interface Drawn { of: ProofTile; stage: TileStage; element: TileElement<ProofTile['spec']>; given: readonly unknown[] }

/** What came of a question, in words. */
const ANSWERS: Readonly<Record<string, MessageKey>> = {
  ok: 'workbench.log.done', done: 'workbench.log.done', declined: 'workbench.log.declined', refused: 'workbench.log.refused', 'refused-example': 'workbench.log.refusedExample',
  'not-allowed': 'workbench.log.notAllowed', 'too-often': 'workbench.log.tooOften', 'too-big': 'workbench.log.tooBig', none: 'workbench.log.notFound', bad: 'workbench.log.bad',
  unavailable: 'workbench.log.unavailable', conflict: 'workbench.log.conflict', full: 'workbench.log.full', gone: 'workbench.log.gone',
};

/** What a question is called for whoever writes a widget, where the frame asks it by a shorter name. */
const CALLS: Readonly<Record<string, string>> = {
  setCapabilityValue: 'devices.setCapabilityValue', startFlow: 'flows.start', history: 'history.get', weather: 'weather.get', energy: 'energy.get', asset: 'assets.get',
};
const callName = (method: string, what: string): string => (method === 'zones' ? what === '' ? 'zones.list' : 'zones.get' : CALLS[method] ?? method);

const secondText = (at: number, t: Translate): string =>
  new Intl.DateTimeFormat(t.locale, { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(new Date(at));
const kiloText = (bytes: number, t: Translate): string =>
  new Intl.NumberFormat(t.locale, { maximumFractionDigits: 1 }).format(bytes === 0 ? 0 : Math.max(0.1, bytes / KILO));

/** Something in the code of a widget is open or closed that should not be: that can be told before it starts. */
const isBroken = ({ js, css: style }: WidgetFile): boolean => readCode(js, 'js').faults.length > 0 || readCode(style, 'css').faults.length > 0;

/** The first place where a piece stands: in what it does before in what it is, as most is made there. */
function firstOf({ js, html: markup, css: style }: PieceAt): { part: 'js' | 'html' | 'css'; line: number }[] {
  return ([['js', js[0]], ['html', markup ?? undefined], ['css', style[0]]] as const).flatMap(([part, line]) => (line === undefined ? [] : [{ part, line }]));
}

/** What there is to choose from in the house of a trial, as in the window with the settings of a widget. */
function picksOf({ store, widgets, t }: UiContext, widget: WidgetFile): WidgetPicks {
  const house = store.getSnapshot();
  const sorted = (all: readonly { id: string; name: string }[], none: string): PickOption[] =>
    all.map(({ id, name }) => ({ id, title: name.trim() || none })).sort((a, b) => a.title.localeCompare(b.title, t.locale));
  return {
    boards: widgets?.boards() ?? [], switchable: [],
    devices: sorted(Object.values(house?.devices ?? {}), t('tile.unnamed')),
    capabilities: (deviceId) => Object.values(store.getDevice(deviceId)?.capabilities ?? {}).map(({ id, title }) => ({ id, title })),
    flows: sorted(house?.flows ?? [], t('flows.unnamed')),
    ...(widget.version === 2 && house ? { rooms: roomPicks(house, t.locale), house } : {}),
  };
}

/** The fields of the window with the settings of a widget, without that window and without what belongs to a tile on a dashboard. */
class MhProofFields extends WidgetFields {
  override render() {
    const { spec } = this;
    return html`<div class="fields">${spec ? this.renderSettings(spec) : nothing}</div>`;
  }
}

/**
 * The trial of a widget where it is made: the real tile with the real sandbox, in the example house or in the own house where it
 * controls nothing, in every size, light and dark, with what it says and what it wants. It starts anew by itself when the
 * widget was not changed for a while. Reports of the widget as it is now `fault` { fault }, and `ready` { ready }, null when it
 * starts: what was told of faults before is over then. What ran before and came back, as the browser cannot read the code of
 * now, tells nothing. Reports `go` { part, line } for a piece that was pointed at; nothing else of it comes out.
 */
export class MhWidgetProof extends LitElement {
  static override properties = {
    widget: { attribute: false },
    from: { type: String },
    real: { attribute: false },
    look: { attribute: false },
    language: { type: String },
    paused: { type: Boolean },
    house: { state: true },
    size: { state: true },
    mode: { state: true },
    alarm: { state: true },
    kind: { state: true },
    run: { state: true },
    chosen: { state: true },
    shown: { state: true },
    log: { state: true },
    broken: { state: true },
    hung: { state: true },
    pointing: { state: true },
    piece: { state: true },
    insets: { state: true },
    strip: { state: true },
  };

  /** The widget as it is now; null while its file cannot be read. */
  declare widget: WidgetFile | null;
  /** Who made it: one of somebody else is only tried in the example house. */
  declare from: WidgetFrom;
  /** The app around it, with the own house. */
  declare real: UiContext;
  declare look: ProofLook | null;
  declare language: Language;
  /** There is an error in the work that the widget itself does not show: nothing starts until it is gone. */
  declare paused: boolean;
  private declare house: ProofHouse;
  /** The size that was asked for, also when the file does not have it now. */
  private declare size: string | null;
  /** Light or dark, once that was chosen here. */
  private declare mode: Mode | null;
  private declare alarm: boolean;
  /** Which of the tiles it draws was asked for. */
  private declare kind: TemplateKind | null;
  private declare run: Run | null;
  /** What its settings hold: as they stand in the fields, and as the widget has them, which waits for who is typing. */
  private declare chosen: Settings;
  private declare shown: Settings;
  private declare log: Heard[];
  private declare broken: boolean;
  /** It was starting when the page went: only somebody starts it again. */
  private declare hung: boolean;
  private declare pointing: boolean;
  private declare piece: PointedPiece | null;
  private declare insets: WidgetInsets | null;
  /** How far the bar of the alarm reaches down, in pixels of the screen that is drawn. */
  private declare strip: number;

  private t: Translate = dutch;
  /** What somebody chose for each widget in each of the houses, by setting. It is gone with the trial. */
  private readonly kept = new Map<string, Settings>();
  /** The widget as it was when its file could be read last. */
  private last: WidgetFile | null = null;
  /** What ran before this one: that comes back when the browser cannot read the code of this one. */
  private earlier: Made | null = null;
  /** The code in which the browser found an error: it does not start again, and what was told of it still holds. */
  private unread: string | null = null;
  private asked = '';
  private resting: ReturnType<typeof setTimeout> | undefined;
  private typing: ReturnType<typeof setTimeout> | undefined;
  private starts = 0;
  private ready: boolean | null = null;
  private spec: WidgetTileSpec | null = null;
  private trial: OwnTrial | null = null;
  private tokens: Record<string, string> = {};
  private scale = 1;
  private followsLog = true;
  private sizes: ResizeObserver | null = null;
  private stopHouse: (() => void) | null = null;
  private readonly onSize = (): void => {
    this.measure();
    if (this.pointing) this.requestUpdate();
  };

  constructor() {
    super();
    this.widget = null;
    this.from = 'house';
    this.look = null;
    this.language = 'nl';
    this.paused = false;
    this.house = 'example';
    this.size = null;
    this.mode = null;
    this.alarm = false;
    this.kind = null;
    this.run = null;
    [this.chosen, this.shown] = [{}, {}];
    this.log = [];
    this.broken = false;
    this.hung = false;
    this.pointing = false;
    this.piece = null;
    this.insets = null;
    this.strip = 0;
  }

  static override styles = [sharedStyles, css`
    :host { display: block; box-sizing: border-box; height: 100%; overflow: auto; overscroll-behavior: contain; border-radius: var(--section-radius); ${keptLetters} }
    .all { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-16); }
    .card { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-12); padding: var(--space-16); border-radius: var(--section-radius); background: var(--section-bg); color: var(--section-fg); }
    h3 { margin: 0; font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong); color: var(--c-on-surface-variant); }
    .help { margin: calc(-1 * var(--space-4)) var(--space-4) 0; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); overflow-wrap: anywhere; }
    .bar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-8) var(--space-12); }
    .bar > mh-choice-group { flex: 1 1 calc(var(--field-list-width) / 2); }
    .bar mh-button { --icon-size: var(--icon-m); }
    /* its rows stand on a row themselves */
    mh-proof-fields { --sheet-row-bg: var(--section-bg); }
    .switch { display: flex; align-items: center; gap: var(--space-12); min-height: var(--target-min); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); }

    /* a dashboard of its own: with its own colours, and with the letter of the theme and not that of what is pressed here */
    .stage { overflow: hidden; border-radius: var(--section-radius); }
    .stage.whole { border-radius: var(--shape-sm); }
    .holder { position: relative; }
    .screen { box-sizing: border-box; padding: var(--space-16); background: var(--page-bg); color: var(--page-fg); font-family: var(--font-family); color-scheme: light; }
    .screen[data-mode="dark"] { color-scheme: dark; }
    .ground { box-sizing: border-box; padding: var(--space-16); min-height: calc(var(--tile-height) + 2 * var(--space-16)); border-radius: var(--section-radius); background: var(--section-bg); color: var(--section-fg); }
    .cell {
      --_gap: var(--tile-gap); display: grid; gap: var(--_gap); margin-inline: auto; grid-template-columns: repeat(var(--_cols), minmax(0, 1fr));
      width: calc((100% - (var(--_of) - 1) * var(--_gap)) / var(--_of) * var(--_cols) + (var(--_cols) - 1) * var(--_gap)); --_of: 4;
    }
    .cell[data-of="2"] { --_of: 2; }
    .cell[data-cols="1"] { --_cols: 1; }
    .cell[data-cols="2"] { --_cols: 2; }
    .cell[data-cols="3"] { --_cols: 3; }
    .cell[data-cols="4"] { --_cols: 4; }
    .cell[data-tall] { grid-auto-rows: minmax(var(--tile-height), auto); }
    .cell > * { grid-column: 1 / -1; min-width: 0; }
    .cell > [data-rows="2"] { grid-row: span 2; }
    .cell > [data-rows="3"] { grid-row: span 3; }

    /* as large as the window, and shown smaller: what is fixed to the window is fixed to this instead */
    .whole .holder { width: calc(var(--_w) * var(--_scale)); height: calc(var(--_h) * var(--_scale)); margin-inline: auto; }
    .whole .screen { position: absolute; top: 0; left: 0; width: var(--_w); height: var(--_h); padding: 0; overflow: hidden; transform: scale(var(--_scale)); transform-origin: 0 0; }
    .whole .ground { position: absolute; inset: 0; min-height: 0; padding: var(--page-pad); border-radius: 0; background: none; color: inherit; }
    .whole .ground.full { padding: 0; }
    .whole .ground.full.ringed { inset: var(--full-alarm-ring-width); }
    .whole .cell { display: flex; flex-direction: column; width: 100%; height: 100%; }
    .whole .cell > * { flex: 1; min-height: 0; }

    .log { list-style: none; margin: 0; padding: 0; max-height: calc(var(--target-min) * 5); overflow: auto; overscroll-behavior: contain; border-radius: var(--shape-sm); font-size: var(--type-body-s-size); line-height: var(--type-body-l-line); }
    .log:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: calc(-1 * var(--focus-width)); }
    .log li { display: flex; gap: var(--space-12); padding: var(--space-4); overflow-wrap: anywhere; }
    .log li + li { border-top: var(--section-menu-divider) solid var(--c-outline-variant); }
    .log time { flex: none; color: var(--c-on-surface-variant); font-variant-numeric: tabular-nums; }
    .log span { min-width: 0; }

    .badges { display: flex; flex-wrap: wrap; gap: var(--space-6); }
    .badge { padding: var(--space-2) var(--space-10); border-radius: var(--shape-full); background: var(--c-secondary-container); color: var(--c-on-secondary-container); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); }
    .badge.marked { background: var(--tile-warn-bg); color: var(--tile-warn-fg); }
    .wants { display: grid; gap: var(--space-4); list-style: none; margin: 0; padding: 0; }
    .wants li { display: flex; align-items: flex-start; gap: var(--space-12); padding: var(--space-6) var(--space-8); border-radius: var(--sheet-cell-radius); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); --icon-size: var(--icon-m); }
    .wants mh-icon { flex: none; color: var(--c-primary); }
    .wants b { display: block; font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong); }
    .wants small { display: block; font-size: inherit; line-height: inherit; color: var(--c-on-surface-variant); }
    .wants .no mh-icon { color: var(--c-on-surface-variant); }
    .wants .marked { background: var(--tile-warn-bg); color: var(--tile-warn-fg); }
    .wants .marked :is(mh-icon, small) { color: inherit; }
  `];

  // ----- coming and going -----

  protected override createRenderRoot(): HTMLElement | DocumentFragment {
    const root = super.createRenderRoot();
    for (const name of PROOF_RIM) root.addEventListener(name, (event) => event.stopPropagation());
    return root;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener('resize', this.onSize);
    if (typeof ResizeObserver === 'function') this.sizes = new ResizeObserver(this.onSize);
    if (!this.hasUpdated) return;
    this.watch();
    this.plan();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener('resize', this.onSize);
    this.sizes?.disconnect();
    this.sizes = null;
    this.stopHouse?.();
    this.stopHouse = null;
    clearTimeout(this.resting);
    this.asked = '';
    this.end();
  }

  /** The own house can come, and go, while this is open. */
  private watch(): void {
    this.stopHouse?.();
    this.stopHouse = this.real?.store.subscribeStructure(() => this.requestUpdate()) ?? null;
    const stage = this.renderRoot.querySelector('.stage');
    if (stage) this.sizes?.observe(stage);
  }

  protected override willUpdate(changed: Lit): void {
    if (changed.has('language')) this.t = createTranslate(this.language);
    const { widget, last } = this;
    const other = widget !== null && last !== null && widget.id !== last.id;
    // that it hung the page was before this, and the same code would do it again under any name
    if (widget && widget.id !== last?.id) this.hung = (this.hung && widget.js === last?.js) || (this.run?.widget.id !== widget.id && starting.left(markOf(widget.id)));
    if (widget) this.last = widget;
    // other work begins where nothing can be reached, and what somebody else made stays there
    if (other || this.from === 'other') {
      this.house = 'example';
      if (this.run?.house === 'mine') this.end();
    }
    const list = this.renderRoot.querySelector('.log');
    this.followsLog = !list || list.scrollHeight - list.scrollTop - list.clientHeight < 2;
    if (this.run) this.dress(this.run);
  }

  protected override updated(changed: Lit): void {
    this.paint();
    this.measure();
    this.leaveRoom();
    if (changed.has('real')) this.watch();
    if (['widget', 'from', 'real', 'language', 'paused'].some((name) => changed.has(name as keyof MhWidgetProof))) this.plan();
    const list = this.renderRoot.querySelector('.log');
    if (list && this.followsLog) list.scrollTop = list.scrollHeight;
  }

  // ----- the trial itself -----

  private get off(): boolean {
    return this.real.widgets?.safe?.() ?? false;
  }

  /** The own house can be had: there is one, and the widget is no one else’s. */
  private mayMine(from = this.from): boolean {
    return from === 'house' && this.real.status().route !== null && this.real.store.getSnapshot() !== null;
  }

  /** The kind of tile that is shown: the one that was asked for, as long as the widget draws it; null for one that is a tile itself. */
  private kindOf(widget: WidgetFile | null): TemplateKind | null {
    const kinds = widget ? drawsKinds(widget) : [];
    return kinds.find((kind) => kind === this.kind) ?? kinds[0] ?? null;
  }

  /** The own house has what this widget is tried out on. */
  private hasTile(widget: WidgetFile | null): boolean {
    const [kind, house] = [this.kindOf(widget), this.real.store.getSnapshot()];
    return kind === null || (house !== null && proofTile(kind, 'mine', house, this.t) !== null);
  }

  private get next(): string {
    return JSON.stringify([this.widget, this.from, this.language]);
  }

  /** Waits until nobody changed anything for a while; what is the same in another object is no change. */
  private plan(): void {
    // it can still draw itself once after it was closed; it is planned again when it is opened
    if (!this.isConnected) return;
    const asked = `${this.paused} ${this.next}`;
    if (asked === this.asked) return;
    this.asked = asked;
    clearTimeout(this.resting);
    this.resting = setTimeout(() => this.rested(), REST_MS);
  }

  /** The widget as it is now, unless there is an error in it. */
  private get sound(): Made | null {
    const { widget, from } = this;
    return widget && !this.paused && widget.js !== this.unread && !isBroken(widget) ? { widget, from } : null;
  }

  private rested(): void {
    const made = this.sound;
    this.broken = made === null;
    if (made && !this.hung && !this.off && this.run?.key !== this.next) this.start(made);
  }

  /** What starts when somebody asks for it: the widget as it is now, or the one before while there is an error in it. */
  private get startable(): Made | null {
    return this.sound ?? this.run;
  }

  private startNow(): void {
    const made = this.startable;
    if (!made || this.off || !this.isConnected) return;
    this.broken = this.sound === null;
    if (!this.broken) clearTimeout(this.resting);
    this.start(made);
  }

  /** The browser cannot read this code, which it only says once that started: what ran before comes back. */
  private giveBack(js: string): void {
    const { earlier } = this;
    this.unread = js;
    this.broken = true;
    // the one before can say the same of itself
    if (earlier && earlier.widget.js !== js) this.start(earlier);
    else this.end();
  }

  private start({ widget, from }: Made): void {
    const earlier = this.run && this.run.widget.js !== this.unread ? this.run : this.earlier;
    this.end();
    this.earlier = earlier;
    const { real, language } = this;
    const isNow = widget === this.widget && from === this.from;
    const house = this.mayMine(from) && this.hasTile(widget) ? this.house : 'example';
    const proof = createProofContext({ house, from, real, page: real.widgets ?? {}, widget, language });
    const mine = (): boolean => this.run === run;
    const ears: Run['ears'] = {
      fault: (fault) => {
        if (!mine()) return;
        if (isNow) this.say('fault', { fault });
        if (fault.kind === 'syntax') this.giveBack(widget.js);
      },
      pointed: (piece) => { if (mine() && this.pointing) this.piece = piece; },
      log: (line) => { if (mine()) this.log = withLine(this.log, this.heard(line, run)); },
      state: (state) => {
        if (!mine() || !isNow) return;
        if (state === 'loading') this.tell(null);
        else if (state === 'ready') this.tell(true);
        else if (this.ready === null && ['stuck', 'left', 'took'].includes(state)) this.tell(false);
      },
    };
    const run: Run = { key: isNow ? this.next : '', widget, from, house, proof, ctx: proof.ctx, ears, tile: this.tileFor(widget, from, house, proof) };
    this.house = house;
    this.run = run;
    this.starts += 1;
    this.choose();
    this.shown = this.chosen;
    if (!isNow) return;
    this.unread = null;
    this.ready = null;
    this.say('ready', { ready: null });
  }

  private tileFor(widget: WidgetFile, from: WidgetFrom, house: ProofHouse, { ctx }: Proof): Drawn | null {
    const kind = this.kindOf(widget);
    const there = ctx.store.getSnapshot();
    const of = kind && there ? proofTile(kind, house, there, ctx.t) : null;
    if (!of) return null;
    return { of, stage: createTileStage(widget, markOf(widget.id), () => from === 'other' && (ctx.widgets?.held?.() ?? false)), element: createTile(of.spec, ctx, 'comfortable') as TileElement<ProofTile['spec']>, given: [] };
  }

  private heard(line: ProofLine, { widget, house, ctx, tile }: Run): Heard {
    // in the own house nothing may be controlled; in the example house it is about what was asked
    if (line.kind === 'call') return house === 'example' && line.answer === 'refused' ? { ...line, answer: 'refused-example' } : line;
    if (line.kind !== 'ready' || !this.spec) return line;
    if (tile) return { ...line, devices: tile.of.device ? 1 : 0 };
    const there = ctx.store.getSnapshot();
    const { devices } = chosenOf(widget, this.spec, there);
    const rooms = permissionsOf(widget).has('zones') ? new Set(devices.flatMap((id) => there?.devices[id]?.zoneId ?? [])).size : 0;
    return { ...line, rooms, devices: devices.length };
  }

  /** The house that was made up stops, and its frame goes with the tile. */
  private end(): void {
    clearTimeout(this.typing);
    this.stopPointing();
    this.run?.proof.stop();
    this.run = null;
    this.earlier = null;
    [this.spec, this.trial] = [null, null];
  }

  private say(type: 'fault' | 'ready' | 'go', detail: { fault: FrameFault } | { ready: boolean | null } | { part: string; line: number }): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  private tell(ready: boolean | null): void {
    if (this.ready === ready) return;
    this.ready = ready;
    this.say('ready', { ready });
  }

  // ----- what is chosen in its settings -----

  private keptFor({ widget: { id }, house }: Run): Settings {
    const name = `${house} ${id}`;
    const kept = this.kept.get(name) ?? {};
    this.kept.set(name, kept);
    return kept;
  }

  private choose(): void {
    const { run } = this;
    const house = run?.ctx.store.getSnapshot();
    if (!run || !house) return;
    const { widgets, files } = run.ctx;
    this.chosen = guessSettings(run.widget, house, this.keptFor(run), { boards: widgets?.boards() ?? [], files: files?.source.view().files ?? [] });
  }

  /** Only what was changed is kept: the rest is guessed anew, also when that hangs on what was changed. */
  private onSet(event: CustomEvent<{ patch: { spec?: WidgetTileSpec }; typing?: boolean }>): void {
    event.stopPropagation();
    const { detail: { patch, typing } } = event;
    if (!this.run || !patch.spec) return;
    const kept = this.keptFor(this.run);
    const { settings } = patch.spec;
    for (const [id, value] of Object.entries(settings)) if (value !== this.chosen[id]) kept[id] = value;
    for (const id of Object.keys(kept)) if (!Object.hasOwn(settings, id)) delete kept[id];
    this.choose();
    clearTimeout(this.typing);
    if (typing) this.typing = setTimeout(() => { this.shown = this.chosen; }, REST_MS);
    else this.shown = this.chosen;
  }

  /** The example house has one file of a kind, so there is nothing to choose; the window of the app has those of the own house. */
  private onPick(event: CustomEvent<PickFileDetail>): void {
    if (!this.run || this.run.house === 'mine') return;
    event.preventDefault();
    event.stopPropagation();
    const { kind, done } = event.detail;
    const file = this.run.ctx.files?.source.view().files.find((one) => (kind === 'picture' ? one.kind !== 'font' : one.kind === kind));
    done(file ? `asset:${file.name}` : null);
  }

  // ----- how it looks -----

  /** The size that is shown: the one that was asked for, as long as the file has it. */
  private sizeOf(widget: WidgetFile): ProofSize {
    const sizes = proofSizes(widget).filter(({ fits }) => fits);
    const { size, cols = size === 'wide' ? 2 : 1, rows = 1 } = firstSize(widget);
    return sizes.find(({ id }) => id === this.size) ?? sizes.find(({ id }) => id === `${cols}x${rows}`) ?? sizes[0] ?? { id: `${cols}x${rows}`, cols, rows, panel: false, full: false, fits: true };
  }

  private get shownMode(): Mode {
    return this.mode ?? this.look?.mode ?? 'light';
  }

  /** What the tile gets. It is the same object until something of it is another: another one makes the tile draw itself again. */
  private dress(run: Run): void {
    const { cols, rows } = this.sizeOf(run.widget);
    const { spec, trial, shownMode: mode } = this;
    if (spec?.cols !== cols || spec.rows !== rows || spec.settings !== this.shown) {
      this.spec = { kind: 'widget', id: markOf(run.widget.id), size: cols > 1 ? 'wide' : 'single', cols, rows, widget: `own:${run.widget.id}`, settings: this.shown };
    }
    if (trial?.mode !== mode || this.changedLook()) this.trial = { ...run.ears, mode };
    // the shapes and icons of the theme are none of the house
    const { style } = this.real;
    if (run.ctx.style !== style) run.ctx = { ...run.proof.ctx, ...(style ? { style } : {}) };
    if (run.tile) this.dressTile(run, run.tile, { cols, rows });
  }

  /** The tile with the alarm, or null when there is none on it now. */
  private alarmedTile({ ctx, tile }: Run): ProofTile | null {
    if (!tile?.of.device) return null;
    const { spec, device } = tile.of;
    return alarmOn({ spec, device: ctx.store.getDevice(device.id) ?? device }, ctx.t);
  }

  private dressTile(run: Run, tile: Drawn, { cols, rows }: Pick<ProofSize, 'cols' | 'rows'>): void {
    const { alarm, trial, look } = this;
    const { element, stage } = tile;
    const density = look?.density ?? 'comfortable';
    const given = [run.ctx, alarm, trial, cols, rows, density];
    if (given.every((one, at) => one === tile.given[at])) return;
    tile.given = given;
    const alarmed = alarm ? this.alarmedTile(run) : null;
    const of = alarmed ?? tile.of;
    element.spec = stage.spec({ cols, rows }, of);
    element.ctx = stage.ctx(run.ctx, of, trial!, alarmed !== null);
    element.density = density;
    element.wide = cols > 1;
  }

  private drawnLook: ProofLook | null = null;
  private changedLook(): boolean {
    const { look, drawnLook } = this;
    return look?.style !== drawnLook?.style || look?.seed !== drawnLook?.seed || look?.density !== drawnLook?.density;
  }

  /** Gives the plane the values of the theme, light or dark by the trial: before the tile draws itself on it. */
  private paint(): void {
    const plane = this.renderRoot.querySelector<HTMLElement>('.screen');
    const { look, shownMode: mode } = this;
    if (!plane || !look || (!this.changedLook() && plane.dataset['mode'] === mode)) return;
    this.drawnLook = look;
    plane.dataset['mode'] = mode;
    const tokens = computeLook(look.style, { seed: look.seed, density: look.density, mode }, false);
    for (const name of Object.keys(this.tokens)) if (!Object.hasOwn(tokens, name)) plane.style.removeProperty(name);
    this.tokens = tokens;
    applyTokens(plane, tokens);
  }

  /** How large the window is, and how much smaller that has to be drawn to fit. */
  private measure(): void {
    const stage = this.renderRoot.querySelector<HTMLElement>('.stage');
    if (!stage) return;
    const { innerWidth, innerHeight } = window;
    this.scale = stage.classList.contains('whole') && stage.clientWidth > 0 ? Math.min(1, stage.clientWidth / innerWidth) : 1;
    stage.style.setProperty('--_w', pixels(innerWidth));
    stage.style.setProperty('--_h', pixels(innerHeight));
    stage.style.setProperty('--_scale', String(this.scale));
  }

  /** The room a widget over the whole screen has to leave for the button in the corner and the bar of an alarm. */
  private leaveRoom(): void {
    const corner = this.renderRoot.querySelector<MhCornerButton>('mh-corner-button');
    const ring = corner && this.alarm ? Number.parseFloat(getComputedStyle(corner).getPropertyValue('--full-alarm-ring-width')) || 0 : 0;
    const insets = corner ? insetsOf({ ring, safe: { top: 0, right: 0, bottom: 0, left: 0 }, strip: this.alarm ? this.strip : 0, corner: { at: 'br', ...corner.box() } }) : null;
    if (!sameInsets(insets, this.insets)) this.insets = insets;
  }

  /** The bar tells where it ends in the window, above it when this is scrolled away, and 0 for no bar; here that is in the screen that is drawn. */
  private onStrip({ detail: { px } }: CustomEvent<{ px: number }>): void {
    const top = this.renderRoot.querySelector('.screen')!.getBoundingClientRect().top;
    this.strip = px === 0 ? 0 : (px - top) / this.scale;
  }

  // ----- pointing at a piece -----

  private get own(): MhOwnWidget | MhTileWidget | null {
    return this.renderRoot.querySelector('.cell > *')?.shadowRoot?.querySelector<MhOwnWidget | MhTileWidget>('mh-own-widget, mh-tile-widget') ?? null;
  }

  /** Where the frame begins on the plane that is pointed at. */
  private corner(): { x: number; y: number } | null {
    const [frame, holder] = [this.own?.shadowRoot?.querySelector('iframe'), this.renderRoot.querySelector('.holder')].map((one) => one?.getBoundingClientRect());
    return frame && holder ? { x: frame.left - holder.left, y: frame.top - holder.top } : null;
  }

  private ask(ask: PointAsk): void {
    this.own?.point(ask);
  }

  private onPoint({ detail: { x, y } }: CustomEvent<{ x: number; y: number }>): void {
    const corner = this.corner();
    if (corner) this.ask({ x: (x - corner.x) / this.scale, y: (y - corner.y) / this.scale });
  }

  private rectOf({ rect: { x, y, width, height } }: PointedPiece): MhPointAt['rect'] {
    const corner = this.corner();
    return corner ? { x: corner.x + x * this.scale, y: corner.y + y * this.scale, width: width * this.scale, height: height * this.scale } : null;
  }

  private stopPointing(): void {
    if (!this.pointing) return;
    this.pointing = false;
    this.piece = null;
    this.ask({ off: true });
  }

  /** Whoever stops was on the plane, and that goes. */
  private async endPointing(): Promise<void> {
    this.stopPointing();
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>('.point')?.focus();
  }

  // ----- drawing -----

  /** What is chosen is said by the trial: a choice that is not to be had goes back to what it was. */
  private group(label: string, options: MhChoiceGroup['options'], value: string, many: boolean, chosen: (id: string) => void): TemplateResult {
    return html`<mh-choice-group label=${label} .options=${options} .value=${live(value)} ?wrap=${many} ?fit=${many}
      @change=${(event: CustomEvent<{ value: string }>) => { event.stopPropagation(); chosen(event.detail.value); }}></mh-choice-group>`;
  }

  private renderHouse(): TemplateResult {
    const { t, house } = this;
    const [can, hasTile] = [this.mayMine(), this.hasTile(this.widget)];
    const mayMine = can && hasTile;
    const why = mayMine ? null : t(this.from === 'other' ? 'workbench.proof.mineOther' : can ? 'workbench.proof.mineNoTile' : 'workbench.proof.mineNot');
    return html`<div class="bar">${this.group(t('workbench.proof'), [{ id: 'example', label: t('workbench.proof.example') }, { id: 'mine', label: t('workbench.proof.mine'), ...(mayMine ? {} : { disabled: true }) }], house, false, (id) => {
      this.house = id as ProofHouse;
      if (!this.hung) this.startNow();
    })}${this.group(t('workbench.proof.look'), [{ id: 'light', label: t('theme.mode.light'), icon: 'light_mode' }, { id: 'dark', label: t('theme.mode.dark'), icon: 'dark_mode' }], this.shownMode, false, (id) => { this.mode = id as Mode; })}</div>
      <p class="help">${t(house === 'mine' || this.kindOf(this.widget) !== null ? 'workbench.proof.safe' : 'workbench.proof.safeExample')}${why ? html` <span>${why}</span>` : nothing}</p>`;
  }

  private nameOf({ cols, rows, panel, full }: ProofSize): string {
    return full ? this.t('workbench.proof.full') : panel ? this.t('workbench.proof.panel') : this.t('workbench.proof.sizeName', { cols, rows });
  }

  private renderSizes(widget: WidgetFile, now: ProofSize): TemplateResult {
    const { t } = this;
    const sizes = proofSizes(widget);
    const off = sizes.filter(({ fits }) => !fits).map((size) => this.nameOf(size));
    return html`${this.group(t('workbench.proof.size'), sizes.map((size) => ({ id: size.id, label: this.nameOf(size), ...(size.fits ? {} : { disabled: true }) })), now.id, true, (id) => { this.stopPointing(); this.size = id; })}
      ${off.length > 0 ? html`<p class="help">${off.length === 1 ? `${off[0]}: ${t('workbench.proof.sizeNot')}` : t('workbench.proof.sizesNot', { sizes: off.join(', ') })}</p>` : nothing}
      ${now.full ? this.renderAlarm(t('workbench.proof.alarm')) : this.run?.tile && this.alarmedTile(this.run) ? this.renderAlarm(t('workbench.alarm')) : nothing}`;
  }

  private renderAlarm(label: string): TemplateResult {
    return html`<div class="switch"><mh-switch label=${label} ?checked=${this.alarm} @change=${(event: CustomEvent<{ checked: boolean }>) => { event.stopPropagation(); this.alarm = event.detail.checked; }}></mh-switch>
        <span aria-hidden="true">${label}</span></div>`;
  }

  /** Which tile it is tried out on, for a widget that draws more than one kind. */
  private renderKinds(widget: WidgetFile): TemplateResult | typeof nothing {
    const { t } = this;
    const kinds = TEMPLATE_KINDS.filter((kind) => drawsKinds(widget).includes(kind));
    return kinds.length < 2 ? nothing : this.group(t('workbench.draws'), kinds.map((id) => ({ id, label: t(`css.kind.${id}`) })), this.kindOf(widget)!, true, (id) => {
      this.kind = id as TemplateKind;
      if (!this.hung) this.startNow();
    });
  }

  private renderTile(run: Run, { cols, rows, panel, full }: ProofSize): TemplateResult {
    const { spec, trial, look } = this;
    const [phone, whole] = [look?.density === 'phone', panel || full];
    if (run.tile) run.tile.element.dataset['rows'] = String(rows);
    const across = phone ? (rows > 1 || phoneWide(spec!, false) ? 2 : 1) : cols;
    return html`<div class="cell" data-cols=${across} data-of=${phone ? 2 : 4} ?data-tall=${rows > 1 && !whole}>${run.tile ? run.tile.element : keyed(this.starts, html`<mh-widget-tile
      .spec=${spec!} .ctx=${run.ctx} .density=${look?.density ?? 'comfortable'} .panel=${whole} .alone=${whole} .full=${full} .insets=${this.insets} .proof=${trial}></mh-widget-tile>`)}</div>`;
  }

  /** The button in the corner and the bar of an alarm as they are over a dashboard, for the room they take: they do nothing. */
  private renderOver(): TemplateResult {
    const { t } = this;
    const alarm: FullAlarm = { id: 'proof', deviceId: 'proof', device: t('workbench.proof.example'), alarm: t('real.smoke'), room: null, since: null };
    return html`<div inert @strip-height=${(event: CustomEvent<{ px: number }>) => this.onStrip(event)}>
      ${this.alarm ? html`<mh-full-alarm .t=${t} .alarms=${[alarm]} corner="br"></mh-full-alarm>` : nothing}<mh-corner-button .t=${t} corner="br" ?alarm=${this.alarm}></mh-corner-button></div>`;
  }

  private renderPointer(widget: WidgetFile): TemplateResult {
    const { t, piece, last } = this;
    // the lines are those of the code of now: it can be changed since this one started, and other work has none of it
    const isSame = last?.id === widget.id;
    const at = piece ? whereIs(piece, isSame ? last : widget) : null;
    const places = at && isSame ? firstOf(at) : [];
    const names = places.map(({ part, line }) => `${part.toUpperCase()} ${line}`);
    const where = names.length > 1 ? t('pointAt.and', { first: names.slice(0, -1).join(', '), last: names.at(-1)! }) : names[0];
    return html`<mh-point-at .t=${t} .rect=${piece ? this.rectOf(piece) : null}
      .label=${at ? (at.within === null ? at.label : t('pointAt.in', { piece: at.label, around: at.within })) : ''}
      .detail=${at ? (where === undefined ? t('pointAt.nowhere') : t('pointAt.lines', { where })) : ''}
      @point=${(event: CustomEvent<{ x: number; y: number }>) => this.onPoint(event)} @move=${(event: CustomEvent<{ to: 'next' | 'previous' }>) => this.ask({ move: event.detail.to })}
      @choose=${() => { if (places[0]) this.say('go', places[0]); }} @stop=${() => void this.endPointing()}></mh-point-at>`;
  }

  private renderButtons(): TemplateResult {
    const { t, run, pointing } = this;
    return html`<div class="bar">
      <mh-button class="point" variant="tonal" ?disabled=${!run} @click=${() => { if (pointing) void this.endPointing(); else this.pointing = true; }}><mh-icon name=${pointing ? 'close' : 'ads_click'}></mh-icon>${t(pointing ? 'pointAt.stop' : 'pointAt.start')}</mh-button>
      <mh-button variant=${this.hung ? 'filled' : 'tonal'} ?disabled=${!this.startable} @click=${() => {
        if (this.last) starting.remove(markOf(this.last.id));
        this.hung = false;
        this.startNow();
      }}><mh-icon name=${run ? 'restart_alt' : 'play_arrow'}></mh-icon>${t(run ? 'workbench.proof.restart' : 'workbench.proof.start')}</mh-button>
    </div>`;
  }

  private renderProof(): TemplateResult {
    const { t, run } = this;
    if (this.off) return html`<section class="card"><h3>${t('workbench.proof')}</h3><mh-note icon="shield">${t('workbench.proof.off')}</mh-note></section>`;
    const widget = this.widget ?? run?.widget ?? null;
    const size = widget ? this.sizeOf(widget) : null;
    const drawn = run ? this.sizeOf(run.widget) : null;
    const whole = drawn !== null && (drawn.panel || drawn.full);
    return html`<section class="card"><h3>${t('workbench.proof')}</h3>
      ${this.renderHouse()}${widget && size ? html`${this.renderKinds(widget)}${this.renderSizes(widget, size)}` : nothing}${this.renderButtons()}
      <div role="status">${this.hung ? html`<mh-note icon="error" tone="error">${t('workbench.proof.stopped')}</mh-note>` : this.broken ? html`<mh-note icon="hourglass_top">${t('workbench.proof.waits')}</mh-note>` : nothing}</div>
      <div class="stage ${whole ? 'whole' : ''}"><div class="holder"><div class="screen"><div class="ground ${drawn?.full ? `full${this.alarm ? ' ringed' : ''}` : ''}">${run && drawn ? this.renderTile(run, drawn) : nothing}</div>
        ${drawn?.full ? this.renderOver() : nothing}</div>${this.pointing && run ? this.renderPointer(run.widget) : nothing}</div></div>
    </section>`;
  }

  private renderChoices(): TemplateResult | typeof nothing {
    const { t, run, spec } = this;
    // what a widget keeps has one place in a trial
    const defs = run ? ownSettings(run.widget, this.language).filter(({ type }) => type !== 'store' && type !== 'storeAway') : [];
    if (!run || !spec || defs.length === 0) return nothing;
    const own = { ...spec, settings: this.chosen };
    const tile: TileLayout = { id: spec.id, spec: own, size: spec.size, label: null, icon: null, source: 'device' };
    return html`<mh-fold-row named icon="tune" heading=${t('workbench.proof.choices')}><mh-proof-fields open .t=${t} .tile=${tile} .settings=${defs} .picks=${picksOf(run.ctx, run.widget)} .ctx=${run.ctx}
      @set-tile=${(event: CustomEvent<{ patch: { spec?: WidgetTileSpec }; typing?: boolean }>) => this.onSet(event)} @pick-file=${(event: CustomEvent<PickFileDetail>) => this.onPick(event)}></mh-proof-fields></mh-fold-row>`;
  }

  private lineOf(line: Heard): string {
    const { t } = this;
    if (line.kind === 'store') return t('workbench.log.store', { bytes: kiloText(line.bytes, t), keys: t(line.keys === 1 ? 'workbench.log.keys.one' : 'workbench.log.keys.other', { n: line.keys }) });
    if (line.kind === 'seen') return t(line.seen ? 'workbench.log.seen' : 'workbench.log.unseen');
    if (line.kind === 'call') {
      const word = ANSWERS[line.answer];
      return t('workbench.log.call', { call: `${callName(line.method, line.what)}(${line.what})`, answer: line.points !== undefined ? t(line.points === 1 ? 'workbench.log.points.one' : 'workbench.log.points.other', { n: line.points }) : word ? t(word) : line.answer });
    }
    const { ms, rooms = 0, devices = 0 } = line;
    return t('workbench.log.ready', { ms: Math.round(ms), rooms: t(rooms === 1 ? 'workbench.log.rooms.one' : 'workbench.log.rooms.other', { n: rooms }), devices: t(devices === 1 ? 'workbench.log.devices.one' : 'workbench.log.devices.other', { n: devices }) });
  }

  /** The button goes with the lines, so whoever pressed it goes to the heading. */
  private clearLog(): void {
    this.log = [];
    this.renderRoot.querySelector<HTMLElement>('.log-title')?.focus();
  }

  private renderLog(): TemplateResult {
    const { t, log } = this;
    return html`<section class="card"><div class="bar"><h3 class="log-title" tabindex="-1">${t('workbench.log')}</h3></div>
      ${log.length === 0 ? html`<p class="help">${t('workbench.log.none')}</p>` : html`<ol class="log" tabindex="0" aria-label=${t('workbench.log')}>${log.map((line) => html`<li><time>${secondText(line.at, t)}</time> <span>${this.lineOf(line)}</span></li>`)}</ol>
        <div class="bar"><mh-button variant="text" small @click=${() => this.clearLog()}>${t('workbench.log.clear')}</mh-button></div>`}</section>`;
  }

  private renderWants(): TemplateResult {
    const { t, widget } = this;
    if (!widget) return html`<section class="card wants-card"><h3>${t('workbench.wants')}</h3><p class="help">${t('workbench.wantsNot')}</p></section>`;
    const { wants, never, badges } = describePermissions(widget, t);
    return html`<section class="card wants-card"><h3>${t('workbench.wants')}</h3>
      <div class="badges">${badges.map(({ text, marked }) => html`<span class="badge ${marked ? 'marked' : ''}">${text}</span>`)}</div>
      <ul class="wants">${wants.map(({ icon, text, help, marked }) => html`<li class=${marked ? 'marked' : nothing}><mh-icon name=${marked ? 'warning' : icon} ?filled=${marked ?? false}></mh-icon><span><b>${text}</b>${help ? html`<small>${help}</small>` : nothing}</span></li>`)}
        ${never.map((line) => html`<li class="no"><mh-icon name="block"></mh-icon><span><span class="unseen">${t('ownWidgets.wants.no')} </span>${line}</span></li>`)}</ul>
      <p class="help">${t('workbench.wantsHelp')}</p></section>`;
  }

  override render() {
    const { t, run, spec, chosen, widget } = this;
    // a widget can fill the log many times in a second: the long lists are only drawn when something of them is another
    return html`<div class="all">${this.renderProof()}${this.off ? nothing : html`${guard([t, run?.ctx, spec, chosen, run?.ctx.store.getSnapshot()], () => this.renderChoices())}${this.renderLog()}`}
      ${guard([t, widget], () => this.renderWants())}</div>`;
  }
}

if (!customElements.get('mh-proof-fields')) customElements.define('mh-proof-fields', MhProofFields);
if (!customElements.get('mh-widget-proof')) customElements.define('mh-widget-proof', MhWidgetProof);

declare global {
  interface HTMLElementTagNameMap { 'mh-proof-fields': MhProofFields; 'mh-widget-proof': MhWidgetProof }
}
