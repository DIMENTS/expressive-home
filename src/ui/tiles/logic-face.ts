import { css, html, LitElement, nothing, type PropertyValues, type ReactiveController, type ReactiveControllerHost, type TemplateResult } from 'lit';
import type { WidgetTileSpec } from '../../dashboard/types';
import type { ReadState } from '../../widgets/live-reads';
import { shownVariables, variableChange, variableName, variableText, type Variable } from '../../widgets/logic';
import { widgetName } from '../../widgets/catalog';
import type { UiContext } from '../app/context';
import { pulseStyles, sharedStyles } from '../parts/shared-styles';
import '../parts/icon';
import { drawnHead, drawnPart } from '../parts/drawn-head';
import { readSay, sameSaid, sayFace, tellFault, wentWrong, type Said } from './read-say';
import '../parts/switch';

/** How many variables a narrow widget shows one under the other, and a wide one side by side. */
export const LOGIC_NARROW = 2;
export const LOGIC_WIDE = 3;

/**
 * What was just changed of the variables of a tile or of its window: shown at once, and until the hub has read it back;
 * as it was again when the hub would not take it.
 */
export class VariableSetting implements ReactiveController {
  private readonly host: ReactiveControllerHost & { ctx: UiContext };
  /** Per variable what was changed here, and when the hub took it; null while it has not yet. */
  private readonly sent = new Map<string, { value: boolean | number; taken: number | null }>();

  constructor(host: ReactiveControllerHost & { ctx: UiContext }) {
    this.host = host;
    host.addController(this);
  }

  /** The variables as the page shows them now: as the hub said, with what was just changed. */
  apply(variables: readonly Variable[]): Variable[] {
    return variables.map((variable) => (this.sent.has(variable.id) ? { ...variable, value: this.sent.get(variable.id)!.value } : variable));
  }

  /**
   * The hub said again what its variables are: what it took, it now says itself, unless that was asked before it took
   * it and says otherwise.
   */
  heard(state: ReadState<readonly Variable[]>): void {
    for (const [id, sent] of this.sent) {
      if (sent.taken === null) continue;
      const said = state.value?.find((variable) => variable.id === id);
      const before = state.asked !== undefined && state.asked < sent.taken;
      if (!before || said?.value === sent.value) this.sent.delete(id);
    }
  }

  /** Changes a variable to a value of its own kind. */
  set(variable: Variable, value: boolean | number): void {
    const allowed = variableChange(variable, value);
    const setting = allowed === null ? undefined : this.host.ctx.widgets?.setVariable?.(variable, allowed);
    if (allowed === null || !setting) return;
    const sent: { value: boolean | number; taken: number | null } = { value: allowed, taken: null };
    this.sent.set(variable.id, sent);
    this.host.requestUpdate();
    void setting.then((taken) => {
      if (this.sent.get(variable.id) !== sent) return;
      if (taken) sent.taken = Date.now();
      else this.sent.delete(variable.id);
      this.host.requestUpdate();
    });
  }

  /** Asks for a new number in the window for it; only a number that comes back is sent. */
  ask(variable: Variable): void {
    void this.host.ctx.widgets?.askNumber?.(variable).then((value) => { if (value !== null) this.set(variable, value); });
  }

  hostDisconnected(): void {
    this.sent.clear();
  }
}

/** How a variable is shown, or changed: a switch for yes/no, a pencil beside a number, text only to read. */
export function variableControl(ctx: UiContext, variable: Variable, how: { adjust: boolean; setting: VariableSetting }): TemplateResult {
  const { t } = ctx;
  const name = variableName(variable, t);
  const text = html`<span class="value">${variableText(variable, t)}</span>`;
  if (!how.adjust || variable.type === 'string') return text;
  const may = !(ctx.status().missingWidgets ?? []).includes('changeLogic');
  if (variable.type === 'boolean') {
    return html`<mh-switch class="toggle" label=${name} .checked=${variable.value === true} ?disabled=${!may}
      @change=${(event: CustomEvent<{ checked: boolean }>) => { event.stopPropagation(); how.setting.set(variable, event.detail.checked); }}></mh-switch>`;
  }
  return html`${text}<button type="button" class="edit hit" aria-label=${t('logicWidget.edit', { name })} ?disabled=${!may || variable.value === null}
    @click=${(event: Event) => { event.stopPropagation(); how.setting.ask(variable); }}><mh-icon name="edit"></mh-icon></button>`;
}

export const variableStyles = css`
  .value { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: var(--weight-strong); font-variant-numeric: tabular-nums; }
  /* without weight: the touch area of \`.hit\` keeps its place on the button */
  :where(.edit) { all: unset; }
  .edit {
    box-sizing: border-box; flex: none; display: grid; place-items: center; width: var(--edit-size, var(--control-height)); height: var(--edit-size, var(--control-height));
    border-radius: var(--shape-full); background: var(--_control, var(--control-bg)); box-shadow: inset 0 0 0 var(--photo-edge-width) var(--photo-control-edge); cursor: pointer; --icon-size: var(--icon-s);
  }
  .edit:hover:not(:disabled) { background: color-mix(in srgb, currentColor var(--control-hover), var(--_control, var(--control-bg))); }
  .edit:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
  .edit:disabled { cursor: default; opacity: var(--state-disabled-content); }
`;

/**
 * The variables of Logic chosen for a widget: narrow one large or two under each other, wide up to three in cells; more
 * than fit, and the last place is "More +N", which opens the window with all of them. With changing on the dashboard
 * a yes/no is a switch and a number has a pencil. It reads the variables while it is on the page.
 */
export class MhLogicFace extends LitElement {
  static override properties = {
    ctx: { attribute: false }, spec: { attribute: false }, ownStates: { attribute: false },
    wide: { type: Boolean, reflect: true }, compact: { type: Boolean, reflect: true }, editing: { type: Boolean, reflect: true },
    read: { state: true },
  };
  declare ctx: UiContext;
  declare spec: WidgetTileSpec;
  declare wide: boolean;
  declare compact: boolean;
  /** With which states own CSS draws its head, after the name of each part; empty when it does not. */
  declare ownStates: string;
  declare editing: boolean;
  declare read: ReadState<Variable[]> | null;

  private stops: (() => void)[] = [];
  private readonly setting = new VariableSetting(this);

  static override styles = [sharedStyles, pulseStyles, variableStyles, css`
    /* on a tile the pencil is as high as the switch, its touch area 48 all the same: so the variables fit a tile */
    :host { display: flex; flex-direction: column; gap: var(--space-8); flex: 1; min-width: 0; height: 100%; --edit-size: var(--switch-height); }
    .head { display: flex; align-items: center; gap: var(--space-8); min-width: 0; --icon-size: var(--icon-m); }
    .head mh-icon { flex: none; }
    .head .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: var(--weight-strong); }
    .say { margin: 0; color: var(--tile-state-fg); font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); }
    .note { margin: 0; color: var(--tile-state-fg); font-size: var(--type-label-s-size); line-height: var(--type-label-s-line); }
    .loading { height: var(--switch-height); border-radius: var(--tile-cell-radius); background: var(--chart-area); animation: pulse var(--motion-pulse) var(--easing-pulse) infinite; }
    .stale { opacity: var(--state-disabled-content); }
    /* one, as a sensor */
    .one { display: grid; gap: var(--space-2); min-width: 0; margin-top: auto; }
    .one .line { display: flex; align-items: center; gap: var(--space-8); min-width: 0; }
    .one .value { font-size: var(--type-value-size); line-height: var(--type-value-line); letter-spacing: var(--tracking-display); }
    .one .what { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--tile-state-fg); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); }
    /* compact: a line each, and cells as words side by side, as the tile with three values does */
    :host([compact]) .rows:not(.adjust) { gap: 0; }
    :host([compact]) .row { font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); }
    :host([compact]) .cells { display: flex; gap: var(--space-16); }
    :host([compact]) .cell { flex: 1 1 0; gap: 0; padding: 0; background: none; }
    :host([compact]) .cell .value { font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); }
    /* two, one under the other */
    .rows { display: grid; gap: var(--space-2); margin-top: auto; }
    .row { display: flex; align-items: center; gap: var(--space-8); min-width: 0; font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); }
    .row .what { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    /* with switches and pencils, room between them for their touch areas; "More" as high as they are */
    .rows.adjust { gap: var(--space-16); }
    .rows.adjust .row { min-height: var(--switch-height); }
    .row .value { text-align: end; }
    /* up to three, side by side */
    .cells { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-8); margin-top: auto; }
    .cell {
      display: grid; align-content: start; gap: var(--space-2); min-width: 0; padding: var(--space-8) var(--space-12);
      border-radius: var(--tile-cell-radius); background: var(--tile-cell-bg);
    }
    .cell .what { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--tile-state-fg); font-size: var(--type-label-s-size); line-height: var(--type-label-s-line); }
    .cell .line { display: flex; align-items: center; justify-content: space-between; gap: var(--space-4); min-width: 0; }
    .cell .value { font-size: var(--tile-value-small); line-height: var(--type-value-line); }
    /* the place for more: a button that looks like the row or cell it stands among */
    :where(button.more) { all: unset; box-sizing: border-box; cursor: pointer; }
    button.more:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
    button.more:hover { background: color-mix(in srgb, currentColor var(--state-hover), var(--tile-cell-bg)); }
    .row.more { border-radius: var(--tile-cell-radius); padding: 0 var(--space-8); margin: 0 calc(-1 * var(--space-8)); }
    .row.more:hover { background: color-mix(in srgb, currentColor var(--state-hover), transparent); }
    .cell.more .value { font-variant-numeric: tabular-nums; }
  `];

  constructor() {
    super();
    this.ctx = undefined as unknown as UiContext;
    this.spec = undefined as unknown as WidgetTileSpec;
    this.wide = false;
    this.compact = false;
    this.ownStates = '';
    this.editing = false;
    this.read = null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.listen();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    for (const stop of this.stops) stop();
    this.stops = [];
  }

  private listen(): void {
    if (!this.ctx || this.stops.length > 0) return;
    const source = this.ctx.widgets?.variables;
    if (source) this.stops = [source.listen((state) => { this.setting.heard(state); this.read = state; })];
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('ctx') && this.isConnected) this.listen();
  }

  protected override updated(): void {
    // a read that has not come yet says neither
    if (this.read && (this.read.value !== null || this.read.error !== null)) tellFault(this, wentWrong(this.read));
  }

  /** What the widget says instead of its variables, or null when it shows them (or reads). */
  private message(shown: readonly Variable[]): Said | null {
    const { t } = this.ctx;
    const read = this.read;
    if (!read || (read.at === null && read.error === null)) return null;
    if (read.value === null) return readSay(read.error, 'logicWidget', t, this.ctx.status().served ?? false) ?? sameSaid(t('chip.offline'));
    if (read.value.length === 0) return sameSaid(t('logicWidget.none'));
    return shown.length === 0 ? sameSaid(t('logicWidget.choose')) : null;
  }

  private more(count: number, total: number, kind: 'row' | 'cell'): TemplateResult {
    const { t } = this.ctx;
    const open = (event: Event): void => { event.stopPropagation(); this.ctx.widgets?.openLogic?.(this.spec); };
    const label = t('logicWidget.all', { n: total });
    // while editing the tile is the one button: the count stays, to read only
    if (this.editing) {
      return kind === 'row'
        ? html`<div class="row more"><span class="what">${t('logicWidget.more')}</span><span class="value">+${count}</span></div>`
        : html`<div class="cell more"><span class="what">${t('logicWidget.more')}</span><span class="line"><span class="value">+${count}</span></span></div>`;
    }
    return kind === 'row'
      ? html`<button type="button" class="row more hit" aria-label=${label} @click=${open}><span class="what">${t('logicWidget.more')}</span><span class="value">+${count}</span></button>`
      : html`<button type="button" class="cell more hit" aria-label=${label} @click=${open}><span class="what">${t('logicWidget.more')}</span><span class="line"><span class="value">+${count}</span></span></button>`;
  }

  override render() {
    if (!this.ctx || !this.spec) return nothing;
    const { t } = this.ctx;
    const all = this.read?.value ? this.setting.apply(shownVariables(this.read.value, this.spec.settings)) : [];
    const adjust = this.spec.settings['adjust'] === true && !this.editing;
    const control = (variable: Variable) => variableControl(this.ctx, variable, { adjust, setting: this.setting });
    const words = (drawn: string) => html`<mh-icon part=${drawnPart('tile-icon', drawn)} name="tune"></mh-icon><span class="name" part=${drawnPart('tile-name', drawn)}>${this.spec.label ?? widgetName(this.spec, t)}</span>`;
    const head = this.compact ? nothing : html`<div class="head">${words('')}${drawnHead(this.ownStates, 'head', words(this.ownStates))}</div>`;
    const message = this.message(all);
    if (message !== null) return html`${head}${sayFace(message)}`;
    if (all.length === 0) return html`${head}<div class="loading"></div>`;
    const stale = this.read?.error ? ' stale' : '';
    const most = this.wide ? LOGIC_WIDE : LOGIC_NARROW;
    const shown = all.length > most ? all.slice(0, most - 1) : all;
    const rest = all.length - shown.length;
    const name = (variable: Variable) => html`<span class="what">${variableName(variable, t)}</span>`;
    let body: TemplateResult;
    if (this.wide) {
      body = html`<div class="cells${stale}">${shown.map((variable) => html`<div class="cell" part="variable">${name(variable)}<span class="line">${control(variable)}</span></div>`)}${rest > 0 ? this.more(rest, all.length, 'cell') : nothing}</div>`;
    } else if (all.length === 1 && !this.compact) {
      const [variable] = all as [Variable];
      body = html`<div class="one${stale}" part="variable"><span class="line">${control(variable)}</span>${name(variable)}</div>`;
    } else {
      const controls = adjust && shown.some((variable) => variable.type !== 'string') ? ' adjust' : '';
      body = html`<div class="rows${controls}${stale}">${shown.map((variable) => html`<div class="row" part="variable">${name(variable)}${control(variable)}</div>`)}${rest > 0 ? this.more(rest, all.length, 'row') : nothing}</div>`;
    }
    const mayNot = this.spec.settings['adjust'] === true && (this.ctx.status().missingWidgets ?? []).includes('changeLogic');
    return html`${head}${body}${mayNot ? html`<p class="note">${t('logicWidget.noChangeRight')}</p>` : nothing}`;
  }
}

if (!customElements.get('mh-logic-face')) customElements.define('mh-logic-face', MhLogicFace);

declare global {
  interface HTMLElementTagNameMap { 'mh-logic-face': MhLogicFace }
}
