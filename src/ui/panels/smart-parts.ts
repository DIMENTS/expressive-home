import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { isCar } from '../../controls/car';
import { isGuarded } from '../../controls/danger';
import { guardOf } from '../../controls/guard';
import { houseKind } from '../../dashboard/classify';
import type { CapRef, GestureAction, LimitRange, Limits, ShowRule, TapAction } from '../../dashboard/types';
import type { Capability, Device, Flow, HomeySnapshot } from '../../homey/types';
import { formatValue, inPercent, joinValue } from '../../i18n/format';
import { t as dutch, type MessageKey, type Translate } from '../../i18n';
import type { BoardView } from '../../layout/board';
import { SCREEN_KINDS, screensOf } from '../../layout/smart';
import { LIMITS, ROOMS_ID } from '../../layout/types';
import { carriedOut, gestureHelp, type Gesture, type Gestures } from '../../smart/gestures';
import type { Level } from '../../smart/limits';
import type { ScreenKind } from '../../smart/screens';
import { guardedDevice } from '../../smart/tap';
import type { IconName } from '../icons/icons';
import { deviceList } from '../model/device-list';
import { popupKey, type PopupChoice, type PopupGroup } from '../model/popup-view';
import {
  draftOf, gestureChoices, hasList, numberText, parseNumber, ruleKind, ruleOfDraft, setLimit, type Draft, type GestureChoice, type TapChoiceId, type TapList,
} from '../model/smart-settings';
import type { MhRadioList } from '../parts/radio-list';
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
  /* brought into sight, it shows with the end of its card */
  .chosen { scroll-margin-bottom: var(--space-16); display: flex; align-items: center; gap: var(--space-12); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); }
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

/** The drawing of each kind of screen; the two that are tablets share theirs. */
const SCREEN_ICONS: Readonly<Record<ScreenKind, IconName>> = { phone: 'mobile', tablet: 'tablet', wall: 'tablet', laptop: 'laptop_windows' };

/**
 * "Tonen op": the kinds of screen that a tile or a section is on, a button for each. Every change is reported at once as
 * `set-screens` { screens } (null: on all of them, which is nothing chosen). One always stays on.
 */
export class MhScreensPart extends LitElement {
  static override properties = { screens: { attribute: false }, now: { type: String }, section: { type: Boolean }, t: { attribute: false } };

  /** What was chosen; undefined is every screen. */
  declare screens: readonly ScreenKind[] | undefined;
  /** What this device is. */
  declare now: ScreenKind;
  /** Of a section: its help speaks of a section. */
  declare section: boolean;
  declare t: Translate;

  constructor() {
    super();
    this.screens = undefined;
    this.now = 'laptop';
    this.section = false;
    this.t = dutch;
  }

  static override styles = [sharedStyles, panelStyles, partStyles, css`
    .screens { display: flex; flex-wrap: wrap; gap: var(--space-8); }
    /* off it is a little darker than its card, so it is seen to be a button */
    .screen {
      all: unset; box-sizing: border-box; cursor: pointer; display: inline-flex; align-items: center; gap: var(--space-8); min-height: var(--target-min); padding: 0 var(--space-16);
      border-radius: var(--choice-radius-on); background: color-mix(in srgb, currentColor var(--state-hover), var(--sheet-row-bg)); color: var(--choice-fg); --icon-size: var(--icon-s);
      font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong);
      transition: background-color var(--motion-effects), color var(--motion-effects);
    }
    .screen:hover { background: color-mix(in srgb, currentColor var(--state-dragged), var(--sheet-row-bg)); }
    .screen[aria-checked="true"] { background: var(--choice-on-bg); color: var(--choice-on-fg); }
    .screen[aria-checked="true"]:hover { background: color-mix(in srgb, currentColor var(--state-hover), var(--choice-on-bg)); }
    .screen[aria-disabled="true"], .screen[aria-disabled="true"]:hover { cursor: default; background: var(--choice-on-bg); }
    .screen:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
  `];

  private get on(): readonly ScreenKind[] {
    return screensOf(this.screens) ?? SCREEN_KINDS;
  }

  private toggle(kind: ScreenKind): void {
    const { on } = this;
    const next = on.includes(kind) ? on.filter((other) => other !== kind) : [...on, kind];
    // the last one that is on stays on; why is said under it
    if (next.length > 0) send(this, 'set-screens', { screens: screensOf(next) ?? null });
  }

  override render() {
    const { t, on } = this;
    const title = t('screens.title');
    const last = on.length === 1;
    const everywhere = on.length === SCREEN_KINDS.length;
    const here = t(`screens.now.${this.now}`);
    return html`<section><h3>${title}</h3><div class="row stack"><div class="screens" role="group" aria-label=${title}>${SCREEN_KINDS.map((kind) => {
      const chosen = on.includes(kind);
      const stays = chosen && last;
      return html`<button class="screen" role="checkbox" aria-checked=${chosen ? 'true' : 'false'} aria-disabled=${stays ? 'true' : nothing} aria-describedby=${stays ? 'last' : nothing}
        @click=${() => this.toggle(kind)}><mh-icon name=${chosen ? 'check' : SCREEN_ICONS[kind]}></mh-icon><span>${t(`screens.${kind}`)}</span></button>`;
    })}</div></div><p class="help">${everywhere ? `${t('screens.all')} ${here}` : `${here} ${t(this.section ? 'screens.helpSection' : 'screens.help')}`}
      <span id="last" role="status">${last ? t('screens.last') : ''}</span></p></section>`;
  }
}

/**
 * What a guarded device is, for the words that go with it. A `child` lock is there against children: the rest of that
 * device switches as it does without one.
 */
export type GuardKind = 'lock' | 'door' | 'alarm' | 'other' | 'child';

/**
 * What a device is that is guarded; null for one that is not. A lock is only what the dashboard shows as one: of a car or
 * a washing machine the lock is not what the device is.
 */
export function guardKind(device: Device | undefined): GuardKind | null {
  if (!device || !guardedDevice(device)) return null;
  if (isCar(device)) return 'other';
  const { deviceClass, capabilities } = device;
  const found = guardOf(device);
  if (found && (found.kind !== 'lock' || houseKind(device) === 'guard')) return found.kind;
  const guarded = Object.keys(capabilities).filter((id) => isGuarded(device, id)).map((id) => capabilities[id]!.baseId);
  if (deviceClass === 'garagedoor') return 'door';
  if (deviceClass === 'lock' || guarded.includes('lock_mode')) return 'lock';
  return guarded.every((baseId) => baseId === 'locked') ? 'child' : 'other';
}

/** What is stored for each gesture; absent is as now. */
export interface GestureActions { tap?: TapAction | undefined; hold?: GestureAction | undefined; double?: GestureAction | undefined }
/** A choice for one gesture, null for as now; a tap never has `self`, which is what it does without a choice. */
export type SetGesture = { gesture: 'tap'; action: TapAction | null } | { gesture: 'hold' | 'double'; action: GestureAction | null };

const GESTURES: readonly Gesture[] = ['tap', 'hold', 'double'];
const NO_GESTURES: Gestures = { tap: { do: 'default' }, hold: { do: 'default' }, double: { do: 'nothing' }, own: false, self: 'open', dims: false };

/**
 * "Wat de tegel doet": for a tap, holding and a double tap what the tile does, and what it leads to. The gesture that is
 * shown is of whoever shows this: another one is asked for with `show-gesture` { gesture }. A choice that needs a flow, a
 * place or a pop-up asks for its list with `pick-gesture` { gesture, what }; the rest is reported as `set-gesture`
 * { gesture, action } (null: as now).
 */
export class MhGesturePart extends LitElement {
  static override properties = {
    gestures: { attribute: false }, actions: { attribute: false }, gesture: { type: String }, tapOnly: { type: Boolean }, canFlows: { type: Boolean }, flowsNote: { type: String },
    guard: { type: String }, flowName: { attribute: false }, placeName: { attribute: false }, popupName: { attribute: false }, t: { attribute: false },
  };

  /** What the gestures lead to now, without the alarm of the moment: on a red tile they all open the window. */
  declare gestures: Gestures;
  declare actions: GestureActions;
  /** The gesture that is shown. */
  declare gesture: Gesture;
  /** Only the tap can be chosen: there is no choice of a gesture. */
  declare tapOnly: boolean;
  /** Whether there is a flow that can be started from here. */
  declare canFlows: boolean;
  /** Why no flow can be chosen, shown when none can. */
  declare flowsNote: string;
  /** What the device is, when it is guarded: then a flow asks first, and holding and a double tap never switch it. */
  declare guard: GuardKind | null;
  /** The name of the flow chosen for this gesture, null when it is gone. */
  declare flowName: string | null;
  /** The name of the dashboard or room chosen for this gesture, null when it is gone. */
  declare placeName: string | null;
  /** The name of the pop-up chosen for this gesture, null when it is gone. */
  declare popupName: string | null;
  declare t: Translate;

  constructor() {
    super();
    this.gestures = NO_GESTURES;
    this.actions = {};
    this.gesture = 'tap';
    this.tapOnly = false;
    this.canFlows = true;
    this.flowsNote = '';
    this.guard = null;
    this.flowName = null;
    this.placeName = null;
    this.popupName = null;
    this.t = dutch;
  }

  static override styles = [sharedStyles, panelStyles, partStyles];

  private get shown(): Gesture {
    return this.tapOnly ? 'tap' : this.gesture;
  }

  /** What can be chosen for the gesture that is shown. */
  private choices(): GestureChoice[] {
    const { gestures: { self, dims, tap }, canFlows, guard, t } = this;
    const flow = tap.do === 'flow' ? tap.name.trim() || t('flows.unnamed') : null;
    return gestureChoices(this.shown, { now: self, dims, guarded: guard !== null, canFlows, flow }, t);
  }

  /** The line of what is stored. What cannot be chosen here is shown as what it does: the window, or as now. */
  private chosen(choices: readonly GestureChoice[]): TapChoiceId {
    const action = this.actions[this.shown];
    if (!action) return 'default';
    const id: TapChoiceId = action.do === 'board' || action.do === 'rooms' || action.do === 'room' ? 'place' : action.do;
    const there = (other: TapChoiceId): boolean => choices.some((choice) => choice.id === other);
    if (there(id)) return id;
    return id === 'self' && there('open') ? 'open' : 'default';
  }

  private choose(id: TapChoiceId): void {
    const gesture = this.shown;
    if (hasList(id)) { send(this, 'pick-gesture', { gesture, what: id }); return; }
    if (id !== this.chosen(this.choices())) send(this, 'set-gesture', { gesture, action: id === 'default' ? null : { do: id } });
  }

  /** Puts the focus on a choice, for whoever comes back from its list: the arrow keys go on from there. It scrolls nothing. */
  async focusOn(id: TapChoiceId): Promise<void> {
    await this.updateComplete;
    await this.shadowRoot?.querySelector<MhRadioList>('mh-radio-list')?.updateComplete;
    this.optionOf(id)?.focus({ preventScroll: true });
  }

  /** Brings a choice into sight, and what was chosen in its list; no further than needed. */
  show(id: TapChoiceId): void {
    for (const part of [this.optionOf(id), this.shadowRoot?.querySelector('.chosen')]) part?.scrollIntoView({ block: 'nearest' });
  }

  private optionOf(id: TapChoiceId): HTMLElement | null {
    return this.shadowRoot?.querySelector('mh-radio-list')?.shadowRoot?.querySelector<HTMLElement>(`[data-id="${id}"]`) ?? null;
  }

  private renderChosen(id: TapChoiceId) {
    const { t } = this;
    if (!hasList(id)) return nothing;
    const { icon, name, gone } = ({
      flow: { icon: 'play_circle', name: this.flowName, gone: 'smart.tap.flowGone' },
      place: { icon: 'dashboard', name: this.placeName, gone: this.actions[this.shown]?.do === 'room' ? 'smart.tap.roomGone' : 'smart.tap.boardGone' },
      popup: { icon: 'bottom_sheets', name: this.popupName, gone: 'popup.gone' },
    } satisfies Record<TapList, { icon: IconName; name: string | null; gone: MessageKey }>)[id];
    return html`<div class="chosen"><mh-icon name=${icon}></mh-icon><span class="grow">${name ?? t(gone)}</span>
      <mh-button variant="tonal" small @click=${() => send(this, 'pick-gesture', { gesture: this.shown, what: id })}>${t('tileSettings.change')}</mh-button></div>`;
  }

  /** Whether holding starts the flow of the gesture that is shown: not when that is gone, or holding does something else. */
  private holdStarts(): boolean {
    const { gestures } = this;
    const flow = gestures[this.shown];
    const held = carriedOut('hold', 'press', gestures);
    return flow.do === 'flow' && held.do === 'go' && held.what.do === 'flow' && held.what.flowId === flow.flowId;
  }

  /** What goes with the choice: how a flow starts, what the other gestures do, and what this one takes away. */
  private help(chosen: GestureChoice | undefined): string {
    const { t, gestures, shown } = this;
    const guardedFlow = this.guard !== null && chosen?.id === 'flow';
    const held = guardedFlow && this.holdStarts();
    const flow = guardedFlow ? t(held ? 'smart.tap.guardedHelp' : 'smart.tap.asksHelp') : chosen?.id === 'flow' ? t(shown === 'tap' ? 'smart.tap.flowHelp' : 'gesture.flowHelp') : chosen?.note;
    // where holding starts the flow, it does not open the window
    if (this.tapOnly) return [flow, held ? '' : t('gesture.sentence', { gesture: t('gesture.hold'), what: t('gesture.what.window') })].filter(Boolean).join(' ');
    return [
      flow, gestureHelp(gestures, t, shown),
      shown === 'hold' && gestures.dims && gestures.hold.do !== 'default' ? t('gesture.noDim') : '',
      shown === 'double' && gestures.double.do !== 'nothing' ? t('gesture.waits') : '',
    ].filter(Boolean).join(' ');
  }

  /**
   * Why no gesture switches the device; not where the rest of the device is not guarded. Of a lock and a door it is said
   * that they do not open, which is also true where a tap switches something else; of the others that nothing switches.
   */
  private renderGuard() {
    const { guard, tapOnly, gestures } = this;
    const switches = gestures.self !== 'open' && (guard === 'alarm' || guard === 'other');
    if (tapOnly || guard === null || guard === 'child' || switches) return nothing;
    return html`<mh-note icon="lock">${this.t(`gesture.guarded.${guard}`)}</mh-note>`;
  }

  override render() {
    const { t, shown } = this;
    const title = t('smart.tap.title');
    const choices = this.choices();
    const id = this.chosen(choices);
    return html`<section><h3>${title}</h3><div class="row stack">
      ${this.tapOnly ? nothing : html`<mh-choice-group label=${t('gesture.which')} .value=${shown} .options=${GESTURES.map((gesture) => ({ id: gesture, label: t(`gesture.${gesture}`) }))}
        @change=${(e: CustomEvent<{ value: Gesture }>) => { e.stopPropagation(); send(this, 'show-gesture', { gesture: e.detail.value }); }}></mh-choice-group>`}
      <mh-radio-list label=${this.tapOnly ? title : t(`gesture.${shown}`)} .value=${id} .options=${choices}
        @change=${(e: CustomEvent<{ value: TapChoiceId }>) => { e.stopPropagation(); this.choose(e.detail.value); }}></mh-radio-list>
      ${this.renderChosen(id)}
      ${this.renderGuard()}
    </div>${!this.canFlows && this.flowsNote ? html`<p class="help">${this.flowsNote}</p>` : nothing}<p class="help">${this.help(choices.find((choice) => choice.id === id))}</p></section>`;
  }
}

/** The flows a gesture can start, with search; reports `choose-tap` { tap }. */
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

/** The dashboards, the screen with the rooms and each room, to open with a gesture; reports `choose-tap` { tap }. */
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
 * The dashboards with their sections, and the rooms, to open as a pop-up with a gesture; reports `choose-tap` { tap }. One
 * that would be too many on top of each other says under it why it cannot be chosen.
 */
export class MhPopupPicker extends LitElement {
  static override properties = { groups: { attribute: false }, t: { attribute: false } };

  declare groups: readonly PopupGroup[];
  declare t: Translate;

  constructor() {
    super();
    this.groups = [];
    this.t = dutch;
  }

  static override styles = [sharedStyles, pickListStyles, css`
    /* only what cannot be chosen is faint: the reason under it is there to be read */
    .row-main[aria-disabled="true"] { cursor: default; }
    .row-main[aria-disabled="true"]:hover { background: none; }
    .row-main[aria-disabled="true"] .icon, .row-main[aria-disabled="true"] .name { opacity: var(--state-disabled-content); }
  `];

  private row({ target, name, icon, tooDeep }: PopupChoice, at: string) {
    const reason = tooDeep ? `reason-${at}` : null;
    return html`<div class="row" data-popup=${popupKey(target)}><button class="row-main" aria-disabled=${reason ? 'true' : nothing} aria-label=${reason ? name : nothing} aria-describedby=${reason ?? nothing}
      @click=${() => { if (!tooDeep) send(this, 'choose-tap', { tap: { do: 'popup', ...target } }); }}>
      <span class="icon"><mh-icon name=${icon}></mh-icon></span><span class="text"><span class="name">${name}</span>${reason ? html`<small id=${reason}>${this.t('smart.tap.popupDeep')}</small>` : nothing}</span></button></div>`;
  }

  override render() {
    // every dashboard has a row for the whole of it: a screen reader hears of which one it is from the group
    return this.groups.map((group, index) => html`<h3>${group.name}</h3>
      <div class="list" role="group" aria-label=${group.name}>${group.choices.map((choice, at) => this.row(choice, `${index}-${at}`))}</div>`);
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
  ['mh-show-rules', MhShowRules], ['mh-rule-picker', MhRulePicker], ['mh-screens-part', MhScreensPart], ['mh-gesture-part', MhGesturePart],
  ['mh-flow-picker', MhFlowPicker], ['mh-place-picker', MhPlacePicker], ['mh-popup-picker', MhPopupPicker], ['mh-limit-part', MhLimitPart],
] as const) if (!customElements.get(tag)) customElements.define(tag, element);

declare global {
  interface HTMLElementTagNameMap {
    'mh-show-rules': MhShowRules; 'mh-rule-picker': MhRulePicker; 'mh-screens-part': MhScreensPart; 'mh-gesture-part': MhGesturePart;
    'mh-flow-picker': MhFlowPicker; 'mh-place-picker': MhPlacePicker; 'mh-popup-picker': MhPopupPicker; 'mh-limit-part': MhLimitPart;
  }
}
