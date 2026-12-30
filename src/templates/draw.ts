import { coverOf, coverState } from '../controls/cover';
import { climateOf } from '../controls/climate';
import { isGuarded } from '../controls/danger';
import { fanOf, fanState } from '../controls/fan';
import { number } from '../controls/find';
import { guardOf } from '../controls/guard';
import { mediaOf } from '../controls/media';
import { realStateOf, type RealState } from '../controls/real-state';
import { tilesFor } from '../dashboard/classify';
import { isDeviceTile } from '../dashboard/types';
import type { Capability, Device } from '../homey/types';
import { formatValue, joinValue, type Formatted } from '../i18n/format';
import type { Translate } from '../i18n/index';
import { coverNames, coverText } from '../ui/model/cover-view';
import { carLock, guardCommands } from '../ui/model/guard-view';
import { iconFor } from '../ui/model/icon-for';
import { mediaNames } from '../ui/model/media-view';
import { yesNoWords } from '../ui/model/real-state-view';
import { fractionOf } from '../ui/model/slider-math';
import { degrees } from '../ui/model/tile-view';
import { fillText, isTrue, truthOf, valueOf } from '../value-text/evaluate';
import { formatted, type ValueFormat } from '../value-text/format';
import type { Condition, Parsed, ValueNode } from '../value-text/parse';
import { slotMain, type ScopeValue, type ValueScope } from '../value-text/scope';
import { isControl } from './block-rules';
import { faceFor } from './faces';
import { createTemplateScope, type TemplateFacts } from './scope';
import type { BlockKind, BlockRole, BlockSize, FaceSize, Block, PreparedBlock, PreparedTemplate } from './types';
import {
  askedBy, capOf, controlledOf, endsOf, goesWith, isMain, isNumber, isOfTile, isOnlyDim, isPress, neededIn, numberOf, saysRealState, setRangeOf, spanOf, split,
  type ControlKind, type OwnTile, type SetRange,
} from './values';

// What stands on a tile that has a template, worked out without a screen. Everything that is left out, and what may be set,
// is settled here: whoever draws it draws what there is and has no rule of its own about it.

/** Something on a tile that sets a value of its device. What is not known now is absent. */
export interface DrawnControl {
  key: string; kind: ControlKind; deviceId: string; capabilityId: string;
  /** What a screen reader calls it, and what it says of its value. */
  label: string; valueText: string;
  /** Of a slider and a dial: how full it is, 0 to 1, and what its value goes between. */
  fraction?: number; range?: SetRange;
  /** Its value goes the other way round: at the full end it is the lowest. */
  turned?: true;
  /** Whether what it sets is on; a slider of what is off is drawn faded. */
  on?: boolean;
  /** Of a switch that works on a number: what it sends for on and for off. Any other sends a yes or a no. */
  sends?: { on: number; off: number };
  /** Of buttons: what can be chosen, and what it is now. An id is the value as a text, also of a yes or a no. */
  options?: readonly { id: string; label: string }[]; chosen?: string;
  /** Never with one tap: it is held, or asked first. */
  guarded: boolean;
  disabled: boolean; size: BlockSize;
}

/** A block as it is on this tile now. `parts`: its names for CSS; `own`: how its kind is drawn, as written. */
export interface DrawnBlock {
  key: string; kind: BlockKind; parts: readonly string[]; size?: BlockSize; align?: NonNullable<Block['align']>; role: BlockRole;
  own: Readonly<Record<string, string>>;
  /** What it says; of a value and a chart its unit stands apart. */
  text?: string; unit?: string;
  /** How full a bar or a ring is, 0 to 1; absent as long as that is not known. */
  fraction?: number;
  /** One of the dashboard. Beside an `asset` it is for when that file is not there. */
  icon?: string; asset?: string;
  /** The icon in `asset` is drawn in one colour, whatever colours it has. */
  oneColour?: true;
  /** The icon is about the device of the tile itself, and not about another one, which can have the same icon. */
  ofTile?: true;
  chart?: { deviceId: string; capabilityId: string; fill: boolean };
  /** What lies over the empty space of this block. */
  control?: DrawnControl;
  children: readonly DrawnBlock[];
}

/**
 * Why a block is not there: its condition does not hold, or its text comes to nothing; there is no such value; it is about a
 * device that was not given; the dashboard says it itself; its value cannot be set, or never this way. With `other-icon` it
 * is there, but not with the icon of somebody else.
 */
export type FellWhy = 'when' | 'missing' | 'slot' | 'real-state' | 'read-only' | 'guarded' | 'other-icon';

/** `controls`: also in their blocks, here in the order they are read; `said`: all its texts, for a screen reader. */
export interface DrawnFace {
  size: FaceSize; blocks: readonly DrawnBlock[]; controls: readonly DrawnControl[]; said: string;
  /** What was in a block that fell is not in it, and neither is one that has nothing left to hold. */
  fell: readonly { key: string; why: FellWhy }[];
}

/** `house`: the template is of the house itself; `canControl`: this device may set values; `editing`: the dashboard is being changed. */
export interface DrawFacts extends TemplateFacts { canControl: boolean; editing: boolean; house: boolean }

type Filled = Partial<Pick<DrawnBlock, 'text' | 'unit' | 'fraction' | 'icon' | 'asset' | 'oneColour' | 'ofTile' | 'chart' | 'control'>>;

/** What is said of a device that a template was given, besides its values. */
const OF_DEVICE: readonly string[] = ['name', 'room', 'state'];
/** The blocks that are about a device as a whole, whichever value of it is named. */
const OF_WHOLE: readonly BlockKind[] = ['name', 'state', 'icon'];
const HOLDERS: readonly BlockKind[] = ['stack', 'row', 'grid', 'layer'];

/** Every name in a condition. */
const namesIn = (condition: Condition): string[] => {
  switch (condition.op) {
    case 'and': case 'or': return condition.of.flatMap(namesIn);
    case 'not': return namesIn(condition.of);
    default: return [condition.name];
  }
};

class FaceDrawer {
  private readonly facts: DrawFacts;
  private readonly scope: ValueScope;
  private readonly t: Translate;
  /** The tile with its device; null for a flow button and for a device that is gone. */
  private readonly own: OwnTile | null;
  private readonly real: RealState | null;
  /** The names of the devices the template asks for. */
  private readonly asks: ReadonlySet<string>;
  private readonly reached: boolean;
  private known: ReadonlySet<string> | null = null;
  private readonly said: string[] = [];
  private readonly controls: DrawnControl[] = [];
  private readonly fell: { key: string; why: FellWhy }[] = [];

  constructor({ template }: PreparedTemplate, facts: DrawFacts) {
    const { spec, device, slots, view } = facts;
    this.facts = facts;
    this.t = facts.t;
    this.scope = createTemplateScope(facts);
    this.own = isDeviceTile(spec) && device ? { spec, device, slots } : null;
    this.real = this.own && realStateOf(this.own.spec, this.own.device);
    this.asks = new Set(template.slots.map(({ name }) => name));
    this.reached = view.state !== 'unavailable';
  }

  draw(size: FaceSize, prepared: readonly PreparedBlock[]): DrawnFace {
    const blocks = this.blocks(prepared);
    return { size, blocks, controls: this.controls, said: this.said.join(', '), fell: this.fell };
  }

  private blocks(prepared: readonly PreparedBlock[]): DrawnBlock[] {
    return prepared.flatMap((one) => this.block(one) ?? []);
  }

  private block(prepared: PreparedBlock): DrawnBlock | null {
    const { block, key } = prepared;
    const { kind, size, align, colour, part, own } = block;
    const filled = this.leavesToDashboard(prepared) ? 'real-state' : this.holds(prepared) ? this.fill(prepared) : 'when';
    if (typeof filled === 'string') {
      this.fell.push({ key, why: filled });
      return null;
    }
    const children = this.blocks(prepared.children);
    // a space alone is nothing to look at
    if (HOLDERS.includes(kind) && children.length < prepared.children.length && children.every((child) => child.kind === 'spacer')) return null;
    return {
      key, kind, parts: ['block', `block-${kind}`, ...(part ? [part] : [])], ...(size ? { size } : {}), ...(align ? { align } : {}), role: colour ?? 'auto', own, ...filled, children,
    };
  }

  /** What is not known does not hold. */
  private holds({ block, when }: PreparedBlock): boolean {
    return block.when === undefined || (when !== null && truthOf(when, this.scope) === true);
  }

  private saysReal(name: string): boolean {
    return this.own !== null && this.real !== null && saysRealState(name, this.real, this.own);
  }

  /** Whether a name is of a device that was asked for. */
  private isGiven(name: string): boolean {
    return !isOfTile(name, this.own?.device) && this.asks.has(split(name).base);
  }

  /** The name of the device that was asked for, when a block is about that as a whole; null when it is about the one of the tile. */
  private wholeOf(of: string | undefined): string | null {
    const base = of === undefined ? null : split(of).base;
    return base !== null && this.asks.has(base) ? base : null;
  }

  /** The device under a name; undefined when none was chosen, or when it is gone. */
  private given(base: string): Device | undefined {
    const { slots, getDevice } = this.facts;
    return Object.hasOwn(slots, base) ? getDevice(slots[base]!.deviceId) : undefined;
  }

  /** Whether a block would say how the device of the tile really is, where the dashboard does that itself. */
  private leavesToDashboard({ block: { kind, of }, when, text }: PreparedBlock): boolean {
    if (!this.real || !this.own) return false;
    switch (kind) {
      case 'text': case 'chip': return [...(text?.ok ? text.names.map(({ name }) => name) : []), ...(when ? namesIn(when) : [])].some((name) => this.saysReal(name));
      case 'state': { const base = this.wholeOf(of); return base === null || this.saysReal(`${base}.state`); }
      case 'value': return this.saysReal(of ?? 'value');
      case 'bar': case 'ring': case 'chart': {
        if (of !== undefined && this.isGiven(of)) return this.saysReal(of);
        return this.saysReal((isMain(of) ? numberOf(this.own.spec, this.own.device) : capOf(this.own.device, of))?.id ?? of ?? 'value');
      }
      default: return false;
    }
  }

  /** Why nothing is there under a name; null when there is, whether or not it is known now. */
  private lacks(name: string): 'slot' | 'missing' | null {
    if (this.isGiven(name)) {
      const { base, of } = split(name);
      const device = this.given(base);
      if (!device) return 'slot';
      const value = of ?? this.facts.slots[base]!.capabilityId;
      return value === undefined || (of !== null && OF_DEVICE.includes(of)) || capOf(device, value) ? null : 'missing';
    }
    if (this.own && capOf(this.own.device, name)) return null;
    this.known ??= new Set(this.scope.names().map((one) => one.name));
    return this.known.has(name) ? null : 'missing';
  }

  /** What there is in a block of its kind, or why it is not there. */
  private fill(prepared: PreparedBlock): Filled | FellWhy {
    const { block: { kind, of, own }, key } = prepared;
    if (isControl(kind)) return this.control(prepared, kind as ControlKind);
    const whole = OF_WHOLE.includes(kind) ? this.wholeOf(of) : null;
    const lacks = of === undefined ? null : this.lacks(of);
    if (lacks) return lacks;
    if (whole !== null && !this.given(whole)) return 'slot';
    switch (kind) {
      case 'stack': case 'row': case 'grid': case 'layer': case 'spacer': return {};
      case 'icon': return this.icon(own, whole, key);
      case 'image': return { asset: own.src ?? '', icon: this.facts.view.icon };
      case 'name': case 'state': {
        const { text } = this.shown(this.scope.read(whole === null ? kind : `${whole}.${kind}`));
        return text.trim() === '' ? 'missing' : { text };
      }
      case 'value': return this.value(own, of);
      case 'text': case 'chip': return this.text(prepared);
      case 'chart': return this.chart(own, of);
      case 'bar': case 'ring': return this.bar(own, of);
      default: return {};
    }
  }

  /** A value with its unit apart; what is off or shut says so in words. */
  private shown(value: ScopeValue, places?: string): Formatted {
    if (value.kind === 'number' && value.said !== undefined) return { text: value.said, unit: '' };
    if (value.kind === 'cap') return formatValue(value.cap, 'tile', this.t, places === undefined ? undefined : Number(places));
    if (value.kind === 'number' && places === undefined) return value.shown;
    const precision = places === undefined ? [] : [places as ValueFormat];
    const written = (part: ValueFormat): string => formatted(value, [...precision, part], this.t, this.scope.now);
    return { text: written('number'), unit: written('unit') };
  }

  private say(text: string): void {
    // a dash is not worth telling
    if (text.trim() !== '' && text !== this.t('value.none')) this.said.push(text.trim());
  }

  private value(own: Block['own'], of = 'value'): Filled | FellWhy {
    const lacks = this.lacks(of);
    if (lacks) return lacks;
    const shown = this.shown(this.scope.read(of), own.places);
    const { text, unit } = own.unit === 'none' ? { ...shown, unit: '' } : shown;
    if (text === '') return 'missing';
    this.say(joinValue({ text, unit }));
    return { text, ...(unit ? { unit } : {}) };
  }

  private text({ block, text: parsed }: PreparedBlock): Filled | FellWhy {
    if (!parsed?.ok) return 'missing';
    const asked = new Set(askedBy(parsed.nodes));
    for (const { name } of neededIn(parsed)) {
      const lacks = this.lacks(name);
      // a text that asks whether a device was given at all has something to say without it
      if (lacks && !(lacks === 'slot' && asked.has(split(name).base))) return lacks;
    }
    const text = this.written(parsed);
    const icon = block.own.icon ? { icon: block.own.icon } : {};
    // a pill can be an icon alone, but not one that waits for its words
    if (text.trim() === '' && !(block.kind === 'chip' && block.text?.trim() === '')) return 'when';
    this.say(text);
    return { text, ...icon };
  }

  /** A text with its values. Which of its words hold nobody knows of a device that cannot be reached: it is not said to be off. */
  private written(parsed: Parsed & { ok: true }): string {
    const text = fillText(parsed, this.scope);
    return !this.reached && text.trim() !== '' && this.guesses(parsed.nodes) ? this.t('value.none') : text;
  }

  /** Whether a text says something because nobody knows better: it passed a condition about the device of the tile. */
  private guesses(nodes: readonly ValueNode[]): boolean {
    return nodes.some((node) => {
      if (node.type !== 'choice') return false;
      for (const { when, then } of node.branches) {
        const holds = when === null || truthOf(when, this.scope);
        if (holds) return this.guesses(then);
        if (holds === null && namesIn(when!).some((name) => !this.isGiven(name))) return true;
      }
      return false;
    });
  }

  private icon(own: Block['own'], whole: string | null, key: string): Filled {
    const { view, house, device } = this.facts;
    const given = whole === null ? undefined : this.given(whole);
    const about: Filled = !given || given.id === device?.id ? { ofTile: true } : {};
    if (own.name) return { icon: own.name, ...about };
    if (own.src) {
      if (!this.real) return { icon: view.icon, asset: own.src };
      if (house) return { icon: view.icon, asset: own.src, oneColour: true };
      this.fell.push({ key, why: 'other-icon' });
      return { icon: view.icon };
    }
    return { icon: given ? iconFor(tilesFor(given)[0]!, given) : view.icon, ...about };
  }

  /**
   * What a chart, a bar or a ring is about: a value with its device, or how far the device it was given says it is. It is
   * told as if that can be reached, so that nothing comes or goes at the moment that it cannot. Null when there is none.
   */
  private about(of: string | undefined): { said: ScopeValue; device: Device; reached: boolean } | null {
    if (of !== undefined && this.isGiven(of)) {
      const { base, of: value } = split(of);
      const device = this.given(base);
      if (!device) return null;
      const reached = device.available && this.facts.away !== base;
      const id = value ?? this.facts.slots[base]!.capabilityId;
      if (id === undefined) return { said: slotMain({ ...device, available: true }, undefined, this.t), device, reached };
      const cap = capOf(device, id);
      return cap && { said: { kind: 'cap', cap }, device, reached };
    }
    if (!this.own) return null;
    const { spec, device } = this.own;
    const cap = isMain(of) ? numberOf(spec, device) : capOf(device, of);
    return cap && { said: { kind: 'cap', cap }, device, reached: this.reached };
  }

  private chart(own: Block['own'], of: string | undefined): Filled | FellWhy {
    const { said, device, reached } = this.about(of) ?? {};
    if (said?.kind !== 'cap' || !isNumber(said.cap)) return 'missing';
    const { text, unit } = this.shown(reached ? { kind: 'cap', cap: said.cap } : { kind: 'unknown' });
    return { chart: { deviceId: device!.id, capabilityId: said.cap.id, fill: own.fill === 'true' }, text, ...(unit ? { unit } : {}) };
  }

  /** What a bar shows and how far it goes: the level of the tile, or a number of a device. A value of null is not known now. */
  private amount(of: string | undefined): { value: number | null; span: { min: number; max: number } | null } | null {
    const whole = { min: 0, max: 100 };
    // of a tile that cannot be reached it is how far it was
    const level = isMain(of) ? this.facts.view.level : null;
    if (level !== null) {
      const read = this.scope.read(of ?? 'value');
      return { value: !this.reached ? null : read.kind === 'number' ? valueOf(read) as number | null : level, span: whole };
    }
    const { said, reached } = this.about(of) ?? {};
    if (said?.kind === 'number') return { value: reached ? said.value : null, span: whole };
    if (said?.kind !== 'cap' || !isNumber(said.cap)) return null;
    const value = valueOf({ kind: 'cap', cap: said.cap });
    return typeof value === 'number' ? { value: reached ? value : null, span: spanOf(said.cap) } : null;
  }

  private bar(own: Block['own'], of: string | undefined): Filled | FellWhy {
    const amount = this.amount(of);
    if (!amount) return 'missing';
    const ends = endsOf(own, amount.span);
    if (!ends) return 'missing';
    return amount.value === null ? {} : { fraction: fractionOf(amount.value, { ...ends, step: null }) };
  }

  private control({ block: { of, size }, key }: PreparedBlock, kind: ControlKind): Filled | FellWhy {
    if (!this.own) return 'missing';
    const { spec, device } = this.own;
    const { canControl, editing } = this.facts;
    const cap = isMain(of) ? controlledOf(kind, spec, device) : capOf(device, of);
    if (!cap) return 'missing';
    const guarded = isGuarded(device, cap.id);
    if (guarded && kind !== 'buttons') return 'guarded';
    if (!cap.setable) return 'read-only';
    if (!goesWith(kind, cap, spec)) return 'missing';
    const said = kind === 'toggle' ? this.toggle(cap) : kind === 'buttons' ? this.buttons(device, cap) : this.slider(device, cap);
    if (!said) return 'missing';
    const control: DrawnControl = { key, kind, deviceId: device.id, capabilityId: cap.id, ...said, guarded, disabled: !canControl || editing || !this.reached, size: size ?? 'm' };
    this.controls.push(control);
    return { control };
  }

  /** What a value of the tile is called, with the name of the tile. */
  private called(cap: Capability): string {
    const { name } = this.facts.view;
    return cap.baseId === 'onoff' && cap.id === 'onoff' ? this.t('fan.label.power', { name }) : this.t('tile.join', { a: name, b: cap.title.trim() || cap.id });
  }

  private yesNo(cap: Capability, is: boolean): string {
    return cap.baseId === 'onoff' ? this.t(is ? 'tile.on' : 'tile.off') : yesNoWords(cap, is, this.t);
  }

  private toggle(cap: Capability): Pick<DrawnControl, 'label' | 'valueText' | 'on' | 'sends'> {
    if (this.own && isOnlyDim(this.own.spec, cap)) {
      const { name } = this.facts.view;
      const level = this.reached ? this.facts.view.level : null;
      return {
        label: this.t('fan.label.power', { name }), valueText: this.t(level === null ? 'value.none' : level > 0 ? 'tile.on' : 'tile.off'), ...(level === null ? {} : { on: level > 0 }),
        sends: { on: cap.max ?? 1, off: cap.min ?? 0 },
      };
    }
    const is = this.reached && typeof cap.value === 'boolean' ? cap.value : null;
    return { label: this.called(cap), valueText: is === null ? this.t('value.none') : this.yesNo(cap, is), ...(is === null ? {} : { on: is }) };
  }

  private buttons(device: Device, cap: Capability): Pick<DrawnControl, 'label' | 'valueText' | 'options' | 'chosen'> | null {
    const { t } = this;
    const guard = [guardOf(device), carLock(device)].find((one) => one?.cap.id === cap.id);
    const options = guard ? guardCommands(device, t, guard).map(({ value, short, text }) => ({ id: String(value), label: short || text }))
      : isPress(cap) ? [{ id: 'true', label: cap.title.trim() || cap.id }]
        : cap.type === 'boolean' ? [true, false].map((is) => ({ id: String(is), label: this.yesNo(cap, is) }))
          : cap.options.map(({ id, title }) => ({ id, label: title }));
    if (options.length === 0) return null;
    const chosen = !this.reached || cap.value === null || isPress(cap) ? null : String(cap.value);
    const valueText = chosen === null ? t('value.none') : options.find(({ id }) => id === chosen)?.label ?? (typeof cap.value === 'boolean' ? this.yesNo(cap, cap.value) : joinValue(formatValue(cap, 'tile', t)));
    return { label: this.called(cap), valueText, options, ...(chosen === null ? {} : { chosen }) };
  }

  /** What a slider says of its value, as the one on the tile of its device does. */
  private slider(device: Device, cap: Capability): Pick<DrawnControl, 'label' | 'valueText' | 'fraction' | 'range' | 'turned' | 'on'> | null {
    const { t, facts: { view, spec } } = this;
    const range = setRangeOf(device, cap);
    if (!range) return null;
    const value = number(cap);
    const name = { name: view.name };
    const [cover, media, fan] = [coverOf(device), mediaOf(device), fanOf(device)];
    const is = isTrue(this.scope.read('active'));
    let said: { label: string; valueText: string; on: boolean; turned?: true };
    if (cover?.set?.id === cap.id) {
      const { part } = coverState(cover);
      said = { label: coverNames(device, cover, t).position, valueText: coverText(part, cover.awning, t), on: (part ?? 0) > 0, ...(cover.awning ? { turned: true } : {}) };
    } else if (media?.volume?.id === cap.id) {
      const { volume, volumeText } = mediaNames(device, media, t);
      said = { label: volume, valueText: volumeText, on: is === true };
    } else if (fan?.speed?.id === cap.id) {
      const { speed } = fanState(fan);
      said = { label: t('fan.label.speed', name), valueText: speed === null ? '' : `${Math.round(speed * 100)}%`, on: is !== false };
    } else if (climateOf(device)?.target.id === cap.id) said = { label: t('climate.slider', name), valueText: value === null ? '' : degrees(value, t), on: is !== false };
    else {
      const bright = spec.kind === 'light' && spec.dimCapabilityId === cap.id;
      said = { label: bright ? t('tile.brightness', name) : this.called(cap), valueText: joinValue(formatValue(cap, 'tile', t)), on: is !== false };
    }
    if (!this.reached) return { label: said.label, valueText: t('value.none'), range, ...(said.turned ? { turned: true } : {}) };
    const at = value === null ? null : fractionOf(value, range);
    return { ...said, range, ...(at === null ? {} : { fraction: said.turned ? 1 - at : at }) };
  }
}

/**
 * What stands on a tile of a size, as it is now: every block with what is in it, what can be set, and what was left out.
 * Null when the template has nothing for that size. Never writes anything and never asks the hub.
 */
export function drawFace(prepared: PreparedTemplate, size: FaceSize, facts: DrawFacts): DrawnFace | null {
  const face = faceFor(prepared.template, size);
  return face && new FaceDrawer(prepared, facts).draw(size, prepared.faces.get(face) ?? []);
}
