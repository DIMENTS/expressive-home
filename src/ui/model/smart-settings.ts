import { isDeviceTile, TANK_LEVEL, type CapRef, type DeviceTileSpec, type LimitRange, type Limits, type PopupTarget, type ShowRule, type TileSpec } from '../../dashboard/types';
import type { Capability, Device } from '../../homey/types';
import { inPercent } from '../../i18n/format';
import type { Translate } from '../../i18n';
import { limitKeys } from '../../layout/smart';
import type { Gesture } from '../../smart/gestures';
import { shownValue } from '../../smart/rules';
import type { Level } from '../../smart/limits';
import { popupKey, type PopupGroup } from './popup-view';

/** What kind of condition a value allows: a yes or no, a number, or one of a list. */
export type RuleKind = 'boolean' | 'number' | 'enum';

/** A value that can be read and is a yes or no, a number or a choice; null for the rest, which a condition cannot use. */
export function ruleKind(cap: Capability | undefined): RuleKind | null {
  if (!cap || !cap.getable) return null;
  if (cap.type === 'boolean') return 'boolean';
  if (cap.type === 'number') return 'number';
  return cap.type === 'enum' && cap.options.length > 0 ? 'enum' : null;
}

/** Tiles that show a number and no state of their own. */
const NUMBER_KINDS: readonly TileSpec['kind'][] = ['sensor', 'tank', 'multi'];

/** The quick choices of the tile itself: a tile with a state is active or in alarm; one with limits can be in alarm. */
export function selfChoices(spec: TileSpec): ('active' | 'alarm')[] {
  if (!isDeviceTile(spec)) return [];
  if (!NUMBER_KINDS.includes(spec.kind)) return ['active', 'alarm'];
  return spec.limits ? ['alarm'] : [];
}

const MINUS = '−';

/**
 * A number as somebody types it: a comma or a point for the decimals, a thousand written as 1.000 or 1,000. Undefined
 * when it is empty, null when it is no number.
 */
export function parseNumber(text: string): number | null | undefined {
  const plain = text.trim().replace(MINUS, '-');
  if (plain === '') return undefined;
  const thousands = /^-?\d{1,3}[.,]\d{3}$/.test(plain) && !/^-?0[.,]/.test(plain);
  const written = thousands ? plain.replace(/[.,]/, '') : plain.replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(written) ? Number(written) : null;
}

/** A number for a field to change: in the way of the language, without thousands, with a real minus. */
export function numberText(value: number | undefined, t: Translate): string {
  if (value === undefined) return '';
  return new Intl.NumberFormat(t.locale, { useGrouping: false, maximumFractionDigits: 3 }).format(value).replace('-', MINUS);
}

/** A condition being made: the fields as typed, so a half number stays as it is. */
export type Draft =
  | { kind: 'number'; ref: CapRef; how: 'above' | 'below' | 'between'; from: string; to: string }
  | { kind: 'boolean'; ref: CapRef; is: boolean }
  | { kind: 'enum'; ref: CapRef; oneOf: string[] };

/** A condition as a draft to change; a new one starts from the value of now. Null for a value no condition can use. */
export function draftOf(rule: ShowRule | null, cap: Capability | undefined, t: Translate, ref?: CapRef): Draft | null {
  if (rule && 'value' in rule) {
    if ('is' in rule) return { kind: 'boolean', ref: rule.value, is: rule.is };
    if ('oneOf' in rule) return { kind: 'enum', ref: rule.value, oneOf: [...rule.oneOf] };
    const how = rule.above !== undefined && rule.below !== undefined ? 'between' : rule.above !== undefined ? 'above' : 'below';
    return { kind: 'number', ref: rule.value, how, from: numberText(rule.above, t), to: numberText(rule.below, t) };
  }
  if (!ref) return null;
  switch (ruleKind(cap)) {
    case 'number': {
      const now = shownValue(cap);
      return { kind: 'number', ref, how: 'above', from: now === null ? '' : numberText(Math.round(now * 100) / 100, t), to: '' };
    }
    case 'boolean': return { kind: 'boolean', ref, is: true };
    case 'enum': return { kind: 'enum', ref, oneOf: typeof cap?.value === 'string' ? [cap.value] : [] };
    default: return null;
  }
}

/** The condition of a whole draft; null while a number is missing or wrong, a range runs backwards, or nothing is ticked. */
export function ruleOfDraft(draft: Draft): ShowRule | null {
  switch (draft.kind) {
    case 'boolean': return { value: draft.ref, is: draft.is };
    case 'enum': return draft.oneOf.length > 0 ? { value: draft.ref, oneOf: [...draft.oneOf] } : null;
    case 'number': {
      const above = draft.how === 'below' ? undefined : parseNumber(draft.from);
      const below = draft.how === 'above' ? undefined : parseNumber(draft.to);
      if ((draft.how !== 'below' && typeof above !== 'number') || (draft.how !== 'above' && typeof below !== 'number')) return null;
      if (above !== undefined && above !== null && below !== undefined && below !== null && above > below) return null;
      return { value: draft.ref, ...(typeof above === 'number' ? { above } : {}), ...(typeof below === 'number' ? { below } : {}) };
    }
  }
}

export type TapChoiceId = 'default' | 'open' | 'self' | 'flow' | 'place' | 'popup' | 'nothing';
/** The choices that are not whole without something from a list of their own. */
export type TapList = Extract<TapChoiceId, 'flow' | 'place' | 'popup'>;
export const hasList = (id: string): id is TapList => id === 'flow' || id === 'place' || id === 'popup';

/** One thing a gesture can do; `note` is a line to go with it. */
export interface GestureChoice { id: TapChoiceId; label: string; disabled?: boolean; note?: string }

export interface GestureChoiceInput {
  /** What a tap does of itself now. */
  now: 'toggle' | 'press' | 'open';
  /** Whether holding dims the lamp of this tile on a phone. */
  dims: boolean;
  /** Whether it is of a device that never switches with a gesture. */
  guarded: boolean;
  canFlows: boolean;
  /** The name of the flow under the tap: on a guarded device holding starts that, as long as holding has no choice of its own. */
  flow?: string | null;
}

/**
 * What a gesture can do, first what it does without a choice; the window not twice; a flow not without the right. What
 * the tile does of itself is there for holding and a double tap, but never on a guarded device.
 */
export function gestureChoices(gesture: Gesture, { now, dims, guarded, canFlows, flow }: GestureChoiceInput, t: Translate): GestureChoice[] {
  const window: GestureChoice = { id: 'open', label: t('smart.tap.window') };
  const start: GestureChoice = { id: 'flow', label: t('smart.tap.startFlow'), ...(canFlows ? {} : { disabled: true }) };
  const place: GestureChoice = { id: 'place', label: t('smart.tap.goTo') };
  const popup: GestureChoice = { id: 'popup', label: t('smart.tap.openPopup') };
  const nothing: GestureChoice = { id: 'nothing', label: t('smart.tap.none') };
  const itself = now === 'open' ? window.label : t(now === 'toggle' ? 'smart.tap.toggle' : 'smart.tap.press');
  const self: GestureChoice[] = now === 'open' || guarded ? [] : [{ id: 'self', label: itself }];
  if (gesture === 'tap') return [{ id: 'default', label: t('smart.tap.asNow', { what: itself }) }, ...(now === 'open' ? [] : [window]), start, place, popup, nothing];
  if (gesture === 'double') return [{ id: 'default', label: t('gesture.double.asNow') }, window, ...self, popup, start, place];
  const first: GestureChoice[] = guarded && flow
    ? [{ id: 'default', label: t('gesture.hold.asNowFlow', { name: flow }), note: t('smart.tap.guardedHelp') }, window]
    : dims ? [{ id: 'default', label: t('gesture.hold.asNowDim') }, { ...window, label: t('gesture.hold.window') }]
      : [{ id: 'default', label: t('gesture.hold.asNow') }];
  return [...first, ...self, popup, start, place, nothing];
}

/** Where the pop-up of a tap is from and what it is, as in the list it was chosen from: "Overzicht · Verlichting"; null when it is gone. */
export function popupLabel(target: PopupTarget, groups: readonly PopupGroup[], zones: Readonly<Record<string, { name: string }>>, t: Translate): string | null {
  // a room nothing is in now is not in the list, but it still opens
  if ('zoneId' in target) {
    const zone = Object.hasOwn(zones, target.zoneId) ? zones[target.zoneId] : undefined;
    return zone ? t('tile.join', { a: t('nav.rooms'), b: zone.name.trim() || t('rooms.unnamed') }) : null;
  }
  const key = popupKey(target);
  for (const group of groups) {
    const choice = group.choices.find((one) => popupKey(one.target) === key);
    if (choice) return t('tile.join', { a: group.name, b: choice.name });
  }
  return null;
}

/** The values of a tile that can have limits, with their name and unit: a value of 0 to 1 counts in percent. */
export function limitRows(spec: DeviceTileSpec, device: Device | undefined, t: Translate): { key: string; title: string; unit: string }[] {
  return limitKeys(spec).map((key) => {
    if (spec.kind === 'tank' && key === TANK_LEVEL) return { key, title: t('smart.limit.level'), unit: '%' };
    const cap = device && Object.hasOwn(device.capabilities, key) ? device.capabilities[key] : undefined;
    return { key, title: cap?.title ?? key, unit: cap && inPercent(cap) ? '%' : cap?.units ?? '' };
  });
}

/** One limit set or cleared; null when the tile has no limits left. */
export function setLimit(limits: Limits | null | undefined, key: string, level: Level, side: keyof LimitRange, value: number | undefined): Limits | null {
  const next: Limits = structuredClone(limits ?? {});
  const range: LimitRange = { ...next[key]?.[level] };
  if (value === undefined) delete range[side];
  else range[side] = value;
  const entry = { ...next[key] };
  if (Object.keys(range).length > 0) entry[level] = range;
  else delete entry[level];
  if (Object.keys(entry).length > 0) next[key] = entry;
  else delete next[key];
  return Object.keys(next).length > 0 ? next : null;
}
