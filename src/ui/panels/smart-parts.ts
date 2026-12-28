import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import type { CapRef, LimitRange, Limits, ShowRule, TapAction } from '../../dashboard/types';
import type { Capability, Flow, HomeySnapshot } from '../../homey/types';
import { formatValue, inPercent, joinValue } from '../../i18n/format';
import { t as dutch, type MessageKey, type Translate } from '../../i18n';
import type { BoardView } from '../../layout/board';
import { LIMITS, ROOMS_ID } from '../../layout/types';
import type { Level } from '../../smart/limits';
import { deviceList } from '../model/device-list';
import {
  draftOf, numberText, parseNumber, ruleKind, ruleOfDraft, setLimit, tapChoices, type Draft, type TapChoiceId,
} from '../model/smart-settings';
import { sharedStyles } from '../parts/shared-styles';
import { pickListStyles } from './device-list';
import { panelStyles } from './panel-styles';
import '../parts/button';
import '../parts/choice-group';
import '../parts/icon';
import '../parts/note';
import '../parts/radio-list';
import '../parts/text-field';
import './device-list';

/** The conditions with one added (index null) or changed. */
export function withRule(rules: readonly ShowRule[], index: number | null, rule: ShowRule): ShowRule[] {
  return index === null ? [...rules, rule] : rules.map((other, at) => (at === index ? rule : other));
}

const send = (from: EventTarget, type: string, detail: unknown): void => {
  from.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
};

const partStyles = css`
  .help { margin: var(--space-8) 0 0 var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
  .rule { display: flex; align-items: center; gap: var(--space-4); min-height: var(--target-min); border-radius: var(--shape-sm); background: var(--sheet-bg); }
  .rule .what {
    all: unset; box-sizing: border-box; cursor: pointer; flex: 1; min-width: 0; min-height: var(--target-min); display: flex; align-items: center;
    padding: var(--space-4) var(--space-12); border-radius: inherit; font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); overflow-wrap: anywhere;
  }
  .rule .what:hover { background: color-mix(in srgb, currentColor var(--state-hover), transparent); }
  .rule .what:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: calc(-1 * var(--focus-width)); }
  .rules { display: grid; gap: var(--space-4); }
  .chosen { display: flex; align-items: center; gap: var(--space-12); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); }
  .chosen .grow { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-8); }
  .checks { display: grid; }
  .check {
    all: unset; box-sizing: border-box; cursor: pointer; display: flex; align-items: center; gap: var(--space-12); min-height: var(--target-min);
    font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); border-radius: var(--shape-sm); --icon-size: var(--icon-l);
  }
  .check:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
  .check mh-icon { color: var(--c-outline); }
  .check[aria-checked="true"] mh-icon { color: var(--c-primary); }
  /* on a card: the fields take the colour of the sheet, as the rules do */
  .level { display: grid; gap: var(--space-8); --field-bg: var(--sheet-bg); }
  .level h4 { display: flex; align-items: center; gap: var(--space-4); margin: 0; font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong); --icon-size: var(--icon-s); }
`;

/**
 * "Tonen": always, or only when all of its conditions hold. Every change is reported as `set-show` { show } (null for
 * always); adding or changing a condition asks the panel for its second stand with `pick-rule` { index } (null: a new one).
 */
export class MhShowRules extends LitElement {
  static override properties = { rules: { attribute: false }, texts: { attribute: false }, section: { type: Boolean }, t: { attribute: false } };

  declare rules: readonly ShowRule[];
  /** Each condition in a few words, in the same order. */
  declare texts: readonly string[];
  /** Of a section: its help speaks of a section. */
  declare section: boolean;
  declare t: Translate;

  constructor() {
    super();
    this.rules = [];
    this.texts = [];
    this.section = false;
    this.t = dutch;
  }

  static override styles = [sharedStyles, panelStyles, partStyles];

  private choose(value: string): void {
    if (value === 'always') send(this, 'set-show', { show: null });
    else if (this.rules.length === 0) send(this, 'pick-rule', { index: null });
  }

  private drop(index: number): void {
    const left = this.rules.filter((_, at) => at !== index);
    send(this, 'set-show', { show: left.length > 0 ? left : null });
  }

  override render() {
    const { t, rules } = this;
    const title = t('smart.show.title');
    const full = rules.length >= LIMITS.rules;
    return html`<section><h3>${title}</h3><div class="row stack">
      <mh-choice-group label=${title} .value=${rules.length > 0 ? 'only' : 'always'} .options=${[{ id: 'always', label: t('smart.show.always') }, { id: 'only', label: t('smart.show.only') }]}
        @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.choose(e.detail.value); }}></mh-choice-group>
      ${rules.length > 0 ? html`<div class="rules">${rules.map((_, index) => {
        const text = this.texts[index] ?? '';
        return html`<div class="rule"><button class="what" aria-label=${t('smart.show.change', { text })} @click=${() => send(this, 'pick-rule', { index })}>${text}</button>
          <mh-button variant="icon" label=${t('smart.show.remove', { text })} @click=${() => this.drop(index)}><mh-icon name="close"></mh-icon></mh-button></div>`;
      })}</div>
      <mh-button variant="tonal" ?disabled=${full} @click=${() => send(this, 'pick-rule', { index: null })}><mh-icon name="add"></mh-icon>${t('smart.show.add')}</mh-button>` : nothing}
    </div><p class="help">${t(this.section ? 'smart.show.helpSection' : 'smart.show.help')}${full ? ` ${t('smart.show.full')}` : ''}</p></section>`;
  }
}

/** The tile itself, for the quick choices: which there are, and its device for its own values. */
export interface OwnTile { deviceId: string; choices: readonly ('active' | 'alarm')[] }

/**
 * The second stand of "Voorwaarde toevoegen": first what to look at (the tile itself, its device, or another device by
 * search), then the limit, the state or the choices. Reports the whole condition as `rule` { rule }.
 */
export class MhRulePicker extends LitElement {
  static override properties = {
    snapshot: { attribute: false }, board: { attribute: false }, own: { attribute: false }, rule: { attribute: false }, t: { attribute: false },
    query: { state: true }, draft: { state: true },
  };

  declare snapshot: HomeySnapshot | null;
  declare board: BoardView | null;
  declare own: OwnTile | null;
  /** The condition being changed, or null for a new one. */
  declare rule: ShowRule | null;
  declare t: Translate;
  declare query: string;
  /** The value chosen and its limit, while the second step is shown. */
  declare draft: Draft | null;

  constructor() {
    super();
    this.snapshot = null;
    this.board = null;
    this.own = null;
    this.rule = null;
    this.t = dutch;
    this.query = '';
    this.draft = null;
  }

  static override styles = [sharedStyles, panelStyles, pickListStyles, partStyles];

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('rule')) {
      this.query = '';
      const value = this.rule && 'value' in this.rule ? this.rule.value : null;
      this.draft = value ? draftOf(this.rule, this.capOf(value), this.t) : null;
    }
  }

  /** Back from the limit to the list, when that was where it came from; false when the panel has to go back itself. */
  back(): boolean {
    if (this.draft === null || (this.rule !== null && 'value' in this.rule)) return false;
    this.draft = null;
    return true;
  }

  private capOf(ref: CapRef): Capability | undefined {
    const device = this.snapshot?.devices[ref.deviceId];
    return device && Object.hasOwn(device.capabilities, ref.capabilityId) ? device.capabilities[ref.capabilityId] : undefined;
  }

  private pick(ref: CapRef): void {
    this.draft = draftOf(null, this.capOf(ref), this.t, ref);
  }

  private done(rule: ShowRule): void {
    send(this, 'rule', { rule });
  }

  private nowText(cap: Capability | undefined): string {
    return cap ? joinValue(formatValue(cap, 'tile', this.t)) : '';
  }

  private renderOwn(own: OwnTile) {
    const { t } = this;
    const device = this.snapshot?.devices[own.deviceId];
    const values = device ? device.capabilityOrder.map((id) => device.capabilities[id]).filter((cap): cap is Capability => cap !== undefined && ruleKind(cap) !== null && cap.baseId !== 'button') : [];
    if (own.choices.length === 0 && values.length === 0) return nothing;
    const row = (label: string, act: () => void, data: string) => html`<div class="row" data-pick=${data}><span class="label">${label}</span>
      <mh-button variant="tonal" small @click=${act}>${t('picker.choose')}</mh-button></div>`;
    return html`<h3>${t('smart.pick.own')}</h3><div class="list">
      ${own.choices.map((self) => row(t(self === 'active' ? 'smart.pick.active' : 'smart.pick.alarm'), () => this.done({ self }), `self:${self}`))}
      ${values.map((cap) => row(t('tile.join', { a: cap.title, b: this.nowText(cap) }), () => this.pick({ deviceId: own.deviceId, capabilityId: cap.id }), cap.id))}
    </div>`;
  }

  private renderChoose() {
    const { t, snapshot, board } = this;
    if (!snapshot || !board) return nothing;
    return html`${this.own ? this.renderOwn(this.own) : nothing}
      <h3>${t('smart.pick.other')}</h3>
      <mh-text-field label=${t('add.search')} placeholder=${t('add.search')} icon="search" type="search" quiet .value=${this.query}
        @input=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.query = e.detail.value; }}></mh-text-field>
      <mh-device-list mode="choose" rulesOnly .t=${t} .groups=${deviceList(snapshot, board, this.query, t)}
        @expand=${(e: Event) => e.stopPropagation()}
        @choose=${(e: CustomEvent<CapRef>) => { e.stopPropagation(); this.pick({ deviceId: e.detail.deviceId, capabilityId: e.detail.capabilityId }); }}></mh-device-list>`;
  }

  private renderNumber(draft: Extract<Draft, { kind: 'number' }>, cap: Capability | undefined) {
    const { t } = this;
    const field = (which: 'from' | 'to', label: MessageKey) => {
      const text = draft[which];
      const wrong = parseNumber(text) === null;
      return html`<mh-text-field label=${t(label)} .value=${text} state=${wrong ? 'error' : nothing} help=${wrong ? t('smart.pick.invalid') : nothing}
        @input=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.draft = { ...draft, [which]: e.detail.value }; }}></mh-text-field>`;
    };
    const unit = cap && inPercent(cap) ? '%' : cap?.units ?? '';
    const backwards = draft.how === 'between' && ruleOfDraft(draft) === null && parseNumber(draft.from) != null && parseNumber(draft.to) != null;
    return html`<mh-choice-group label=${t('smart.pick.how')} .value=${draft.how} .options=${[
      { id: 'above', label: t('smart.pick.above') }, { id: 'below', label: t('smart.pick.below') }, { id: 'between', label: t('smart.pick.between') },
    ]} @change=${(e: CustomEvent<{ value: 'above' | 'below' | 'between' }>) => {
      e.stopPropagation();
      const how = e.detail.value;
      // the number typed stays, on the side it now belongs to
      const typed = draft.from || draft.to;
      this.draft = { ...draft, how, from: how === 'below' ? '' : typed, to: how === 'below' ? typed : how === 'between' ? draft.to : '' };
    }}></mh-choice-group>
      ${draft.how === 'between' ? html`<div class="fields">${field('from', 'smart.pick.from')}${field('to', 'smart.pick.to')}</div>`
        : draft.how === 'above' ? field('from', 'smart.pick.above') : field('to', 'smart.pick.below')}
      <p class="help">${[unit ? t('smart.pick.inUnit', { unit }) : '', cap ? t('smart.pick.now', { value: this.nowText(cap) }) : ''].filter(Boolean).join(' ')}${backwards ? ` ${t('smart.pick.backwards')}` : ''}</p>`;
  }

  private renderBoolean(draft: Extract<Draft, { kind: 'boolean' }>, cap: Capability | undefined) {
    const { t } = this;
    const word = (value: boolean) => (cap ? joinValue(formatValue({ ...cap, value }, 'full', t)) : t(value ? 'value.yes' : 'value.no'));
    return html`<mh-radio-list label=${t('smart.pick.state')} .value=${String(draft.is)} .options=${[{ id: 'true', label: word(true) }, { id: 'false', label: word(false) }]}
      @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.draft = { ...draft, is: e.detail.value === 'true' }; }}></mh-radio-list>`;
  }

  private renderEnum(draft: Extract<Draft, { kind: 'enum' }>, cap: Capability | undefined) {
    const { t } = this;
    const toggle = (id: string) => { this.draft = { ...draft, oneOf: draft.oneOf.includes(id) ? draft.oneOf.filter((other) => other !== id) : [...draft.oneOf, id] }; };
    return html`<div class="checks" role="group" aria-label=${t('smart.pick.choose')}>${(cap?.options ?? []).slice(0, LIMITS.oneOf).map((option) => {
      const on = draft.oneOf.includes(option.id);
      return html`<button class="check" role="checkbox" aria-checked=${on ? 'true' : 'false'} @click=${() => toggle(option.id)}>
        <mh-icon name=${on ? 'check_box' : 'check_box_outline_blank'} ?filled=${on}></mh-icon><span>${option.title}</span></button>`;
    })}</div><p class="help">${t('smart.pick.choose')}</p>`;
  }

  private renderLimit(draft: Draft) {
    const { t } = this;
    const cap = this.capOf(draft.ref);
    const device = this.snapshot?.devices[draft.ref.deviceId];
    const rule = ruleOfDraft(draft);
    const editing = this.rule !== null;
    return html`<div class="row stack">
      <span class="label">${cap?.title ?? draft.ref.capabilityId}<small>${device?.name ?? ''}</small></span>
      ${draft.kind === 'number' ? this.renderNumber(draft, cap) : draft.kind === 'boolean' ? this.renderBoolean(draft, cap) : this.renderEnum(draft, cap)}
      <mh-button ?disabled=${rule === null} @click=${() => { if (rule) this.done(rule); }}>${t(editing ? 'smart.pick.save' : 'smart.pick.add')}</mh-button>
    </div>`;
  }

  override render() {
    return this.draft ? this.renderLimit(this.draft) : this.renderChoose();
  }
}

/**
 * "Wat een tik doet": as now, the window, a flow, a dashboard or room, or nothing. A choice that needs a flow or a
 * place asks the panel for its list with `pick-tap` { what }; the rest is reported as `set-tap` { tap } (null: as now).
 */
export class MhTapPart extends LitElement {
  static override properties = {
    tap: { attribute: false }, now: { type: String }, canFlows: { type: Boolean }, flowsNote: { type: String }, guarded: { type: Boolean },
    flowName: { attribute: false }, placeName: { attribute: false }, t: { attribute: false },
  };

  declare tap: TapAction | undefined;
  /** What a tap does of itself. */
  declare now: 'toggle' | 'press' | 'open';
  /** Whether there is a flow that can be started from here. */
  declare canFlows: boolean;
  /** Why no flow can be chosen, shown when none can. */
  declare flowsNote: string;
  /** A lock, a garage door or an alarm: a flow asks first. */
  declare guarded: boolean;
  /** The name of the chosen flow, null when it is gone. */
  declare flowName: string | null;
  /** The name of the chosen dashboard or room, null when it is gone. */
  declare placeName: string | null;
  declare t: Translate;

  constructor() {
    super();
    this.tap = undefined;
    this.now = 'open';
    this.canFlows = true;
    this.flowsNote = '';
    this.guarded = false;
    this.flowName = null;
    this.placeName = null;
    this.t = dutch;
  }

  static override styles = [sharedStyles, panelStyles, partStyles];

  private chosen(): TapChoiceId {
    const tap = this.tap;
    if (!tap) return 'default';
    return tap.do === 'board' || tap.do === 'rooms' || tap.do === 'room' ? 'place' : tap.do;
  }

  private choose(id: TapChoiceId): void {
    if (id === this.chosen() && id !== 'flow' && id !== 'place') return;
    if (id === 'flow' || id === 'place') { send(this, 'pick-tap', { what: id }); return; }
    send(this, 'set-tap', { tap: id === 'default' ? null : { do: id } });
  }

  private renderChosen(id: TapChoiceId) {
    const { t } = this;
    if (id !== 'flow' && id !== 'place') return nothing;
    const name = id === 'flow' ? this.flowName : this.placeName;
    const gone = id === 'flow' ? 'smart.tap.flowGone' : this.tap?.do === 'room' ? 'smart.tap.roomGone' : 'smart.tap.boardGone';
    return html`<div class="chosen"><mh-icon name=${id === 'flow' ? 'play_circle' : 'dashboard'}></mh-icon><span class="grow">${name ?? t(gone)}</span>
      <mh-button variant="tonal" small @click=${() => send(this, 'pick-tap', { what: id })}>${t('tileSettings.change')}</mh-button></div>`;
  }

  override render() {
    const { t } = this;
    const title = t('smart.tap.title');
    const id = this.chosen();
    // on a guarded device holding starts the flow: then it does not open the window
    const guardedFlow = id === 'flow' && this.guarded;
    const help = [id === 'flow' ? t(this.guarded ? 'smart.tap.guardedHelp' : 'smart.tap.flowHelp') : '', guardedFlow ? '' : t('smart.tap.holdHelp')].filter(Boolean).join(' ');
    return html`<section><h3>${title}</h3><div class="row stack">
      <mh-radio-list label=${title} .value=${id} .options=${tapChoices(this.now, this.canFlows, t)}
        @change=${(e: CustomEvent<{ value: TapChoiceId }>) => { e.stopPropagation(); this.choose(e.detail.value); }}></mh-radio-list>
      ${this.renderChosen(id)}
    </div>${!this.canFlows && this.flowsNote ? html`<p class="help">${this.flowsNote}</p>` : nothing}<p class="help">${help}</p></section>`;
  }
}

/** The flows to start with a tap, with search; reports `choose-tap` { tap }. */
export class MhFlowPicker extends LitElement {
  static override properties = { flows: { attribute: false }, t: { attribute: false }, query: { state: true } };

  /** The flows that can be started from here. */
  declare flows: readonly Flow[];
  declare t: Translate;
  declare query: string;

  constructor() {
    super();
    this.flows = [];
    this.t = dutch;
    this.query = '';
  }

  static override styles = [sharedStyles, pickListStyles];

  override render() {
    const { t } = this;
    const words = this.query.trim().toLocaleLowerCase(t.locale);
    const flows = this.flows.filter((flow) => flow.name.toLocaleLowerCase(t.locale).includes(words))
      .sort((a, b) => a.name.localeCompare(b.name, t.locale));
    return html`<mh-text-field label=${t('add.search')} placeholder=${t('add.search')} icon="search" type="search" quiet .value=${this.query}
        @input=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.query = e.detail.value; }}></mh-text-field>
      ${flows.length === 0 ? html`<p class="none" role="status">${t('add.noMatch')}</p>` : html`<div class="list">${flows.map((flow) => html`<div class="row" data-flow=${flow.id}>
        <button class="row-main" @click=${() => send(this, 'choose-tap', { tap: { do: 'flow', flowId: flow.id, flowKind: flow.kind } })}>
          <span class="icon"><mh-icon name="play_arrow"></mh-icon></span><span class="text">${flow.name.trim() || t('flows.unnamed')}</span></button></div>`)}</div>`}`;
  }
}

/** The dashboards, the screen with the rooms and each room, to open with a tap; reports `choose-tap` { tap }. */
export class MhPlacePicker extends LitElement {
  static override properties = { boards: { attribute: false }, rooms: { attribute: false }, t: { attribute: false } };

  /** The dashboards and, when it is shown, the screen with the rooms. */
  declare boards: readonly { id: string; name: string }[];
  /** The rooms, by zone. */
  declare rooms: readonly { id: string; name: string }[];
  declare t: Translate;

  constructor() {
    super();
    this.boards = [];
    this.rooms = [];
    this.t = dutch;
  }

  static override styles = [sharedStyles, pickListStyles];

  private row(id: string, name: string, icon: string, tap: TapAction) {
    return html`<div class="row" data-place=${id}><button class="row-main" @click=${() => send(this, 'choose-tap', { tap })}>
      <span class="icon"><mh-icon name=${icon}></mh-icon></span><span class="text">${name}</span></button></div>`;
  }

  override render() {
    const { t } = this;
    const roomsShown = this.boards.some((board) => board.id === ROOMS_ID);
    return html`<h3>${t('smart.tap.boards')}</h3><div class="list">${this.boards.map((board) => (board.id === ROOMS_ID
      ? this.row(board.id, board.name, 'meeting_room', { do: 'rooms' })
      : this.row(board.id, board.name, 'dashboard', { do: 'board', boardId: board.id })))}</div>
      ${roomsShown && this.rooms.length > 0 ? html`<h3>${t('smart.tap.roomList')}</h3><div class="list">${this.rooms.map((room) => this.row(`room:${room.id}`, room.name, 'meeting_room', { do: 'room', zoneId: room.id }))}</div>` : nothing}`;
  }
}

/**
 * "Kleur bij een grens": per value, attention and alarm, each above and below. Every number that reads is reported
 * at once as `set-limits` { limits, field } (limits null: none left); a field that does not read is marked when it is left.
 */
export class MhLimitPart extends LitElement {
  static override properties = {
    rows: { attribute: false }, limits: { attribute: false }, t: { attribute: false }, key: { state: true }, typed: { state: true }, wrong: { state: true },
  };

  declare rows: readonly { key: string; title: string; unit: string }[];
  declare limits: Limits | undefined;
  declare t: Translate;
  /** The value whose limits are shown, of a tile with three. */
  declare key: string | null;
  /** What is typed in a field that does not read as a number yet. */
  declare typed: Record<string, string>;
  /** The fields left with no number in them. */
  declare wrong: ReadonlySet<string>;

  constructor() {
    super();
    this.rows = [];
    this.limits = undefined;
    this.t = dutch;
    this.key = null;
    this.typed = {};
    this.wrong = new Set();
  }

  static override styles = [sharedStyles, panelStyles, partStyles];

  private field(key: string, level: Level, side: keyof LimitRange) {
    const { t } = this;
    const id = `${key}/${level}/${side}`;
    const stored = this.limits?.[key]?.[level]?.[side];
    const side_ = t(side === 'above' ? 'smart.pick.above' : 'smart.pick.below');
    const wrong = this.wrong.has(id);
    return html`<mh-text-field data-limit=${id} label=${side_} .value=${this.typed[id] ?? numberText(stored, t)} state=${wrong ? 'error' : nothing}
      help=${wrong ? t('smart.pick.invalid') : nothing}
      @input=${(e: CustomEvent<{ value: string }>) => {
        e.stopPropagation();
        const value = parseNumber(e.detail.value);
        this.typed = { ...this.typed, [id]: e.detail.value };
        if (value !== null) send(this, 'set-limits', { limits: setLimit(this.limits, key, level, side, value), field: id });
      }}
      @focusout=${() => {
        const text = this.typed[id];
        const wrongNow = new Set(this.wrong);
        if (text !== undefined && parseNumber(text) === null) wrongNow.add(id);
        else wrongNow.delete(id);
        this.wrong = wrongNow;
        if (!wrongNow.has(id)) { const { [id]: _, ...rest } = this.typed; this.typed = rest; }
      }}></mh-text-field>`;
  }

  override render() {
    const { t, rows } = this;
    const key = rows.some((row) => row.key === this.key) ? this.key! : rows[0]?.key;
    const row = rows.find((item) => item.key === key);
    if (!row) return nothing;
    const title = t('smart.limit.title');
    return html`<section><h3>${title}</h3><div class="row stack">
      ${rows.length > 1 ? html`<mh-choice-group label=${t('smart.limit.cell')} .value=${row.key} .options=${rows.map((item) => ({ id: item.key, label: item.title }))}
        @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.key = e.detail.value; }}></mh-choice-group>` : nothing}
      ${(['warn', 'alarm'] as const).map((level) => html`<div class="level" data-level=${level}>
        <h4><mh-icon name=${level === 'alarm' ? 'error' : 'warning'} ?filled=${level === 'alarm'}></mh-icon>${t(level === 'alarm' ? 'smart.limit.alarm' : 'smart.limit.warn')}</h4>
        <div class="fields">${this.field(row.key, level, 'above')}${this.field(row.key, level, 'below')}</div></div>`)}
    </div><p class="help">${row.unit ? t('smart.limit.help', { unit: row.unit }) : t('smart.limit.helpPlain')}</p></section>`;
  }
}

for (const [tag, element] of [
  ['mh-show-rules', MhShowRules], ['mh-rule-picker', MhRulePicker], ['mh-tap-part', MhTapPart],
  ['mh-flow-picker', MhFlowPicker], ['mh-place-picker', MhPlacePicker], ['mh-limit-part', MhLimitPart],
] as const) if (!customElements.get(tag)) customElements.define(tag, element);

declare global {
  interface HTMLElementTagNameMap {
    'mh-show-rules': MhShowRules; 'mh-rule-picker': MhRulePicker; 'mh-tap-part': MhTapPart;
    'mh-flow-picker': MhFlowPicker; 'mh-place-picker': MhPlacePicker; 'mh-limit-part': MhLimitPart;
  }
}
