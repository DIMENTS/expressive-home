import { netSources } from '../../dashboard/hero';
import type { CapRef, HeroSpec } from '../../dashboard/types';
import type { Capability, Device } from '../../homey/types';
import { formatDuration, formatValue, joinValue, showsAsZero, type Formatted } from '../../i18n/format';
import type { MessageKey, Translate } from '../../i18n/index';
import { findCapability } from '../../recognition/recognize';
import type { ScopeFacts, ScopeValue } from '../../value-text/scope';
import type { IconName } from '../icons/icons';
import { iconForCapability } from './icon-for';
import { guardValueIcon } from './real-state-view';
import { GUARD_TEXT } from './tile-view';

/** What the hero shows: one large number, a line, the wave for a battery or an own percentage, and up to four stats. A `word` stands smaller. */
export interface HeroView {
  kind: HeroSpec['kind']; title: string; icon: IconName; number: Formatted & { word: boolean }; line: string;
  /** Its name without values in it, for everything that is named after the hero. */
  plainTitle: string;
  /** 0–100: a battery, or an own hero whose number is a percentage. */
  progress: number | null;
  primaryDeviceId: string;
  stats: { role: 'solar' | 'consumption' | 'shore' | 'net' | 'value'; icon: IconName; value: string; word: boolean; label: string; deviceId: string | null }[];
}

/** A label with a word of at least so many letters: too long for a quarter of a phone. */
export const hasLongWord = (label: string, letters = 10): boolean => label.split(/\s+/).some((word) => word.length >= letters);

/** The sources of shore power that mean no power from outside. */
const NO_SHORE = new Set(['none', 'inverting']);

/**
 * The source of shore power in a word. Without power from outside an app says "not connected" or "inverting (island)",
 * also when its inverter is off: then it is off-grid, and inverting only when a state of that device says it inverts.
 */
function shoreWord(cap: Capability, device: Device | undefined, word: string, t: Translate): string {
  if (typeof cap.value !== 'string' || !NO_SHORE.has(cap.value)) return word;
  const inverting = Object.values(device?.capabilities ?? {}).some((other) => other.id !== cap.id && other.type === 'enum' && other.value === 'inverting');
  return t(inverting ? 'hero.shoreInverting' : 'hero.offGrid');
}

/** A value that is a word, such as the source of the shore power. A number is not, however long. */
export const isWords =(value: string): boolean => value.length > 4 && !/\d/.test(value);

/** What a yes and a no of a lock and of a garage door are called on their tiles. */
const GUARD_WORDS: Record<string, readonly [yes: MessageKey, no: MessageKey]> = {
  locked: [GUARD_TEXT.locked, GUARD_TEXT.unlocked], garagedoor_closed: [GUARD_TEXT.closed, GUARD_TEXT.open],
};
const isGuard = (id: string): boolean => Object.hasOwn(GUARD_WORDS, id);

/** A value as a hero shows it: a lock or a garage door without words of its own says what its tile says, and not yes or no. */
function capAt(ref: CapRef, getDevice: (id: string) => Device | undefined, t: Translate): Capability | undefined {
  const cap = getDevice(ref.deviceId)?.capabilities[ref.capabilityId];
  if (!cap || !isGuard(cap.baseId)) return cap;
  const [yes, no] = GUARD_WORDS[cap.baseId]!;
  return { ...cap, titleTrue: cap.titleTrue?.trim() || t(yes), titleFalse: cap.titleFalse?.trim() || t(no) };
}

/** A lock or a garage door that cannot be reached: what it said last may be long over. Any other value stays the last one. */
const isAway = (cap: Capability, device: Device | undefined): boolean => isGuard(cap.baseId) && device?.available === false;

/** What a hero says of a value. That it cannot be reached is neither a yes nor a no to ask for. */
const saidOf = (cap: Capability, device: Device | undefined, t: Translate): Extract<ScopeValue, { kind: 'cap' | 'words' }> =>
  (isAway(cap, device) ? { kind: 'words', text: t('tile.unavailable'), is: null } : { kind: 'cap', cap });

/** The same, as it is written. */
function writtenOf(cap: Capability | undefined, device: Device | undefined, t: Translate): Formatted {
  const said = cap && saidOf(cap, device, t);
  return said?.kind === 'words' ? { text: said.text, unit: '' } : formatValue(cap, 'tile', t);
}

/** Whether a value stands there as a word. What the tile calls a lock or a garage door is one, however short: a door that opens does not grow. */
const standsAsWord = (cap: Capability | undefined, written: string, t: Translate): boolean =>
  isWords(written) || (cap !== undefined && isGuard(cap.baseId) && GUARD_WORDS[cap.baseId]!.some((key) => t(key) === written));

/** A lock or a garage door looks open or shut as it is; anything else has the icon of what it is about. */
const iconOf = (cap: Capability, device: Device | undefined): IconName =>
  (isAway(cap, device) ? 'link_off' : isGuard(cap.baseId) ? guardValueIcon(cap) : iconForCapability(cap, device));

const MINUS = '−';

const TITLES = { battery: 'hero.battery', solar: 'hero.solar', consumption: 'hero.consumption' } as const;
const ICONS = { battery: 'battery_5_bar', solar: 'solar_power', consumption: 'bolt' } as const;

const finite = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** Minutes from the hub's unit: minutes by default, hours and seconds converted. */
function minutesOf(cap: Capability | undefined): number | null {
  const value = finite(cap?.value);
  if (value === null || !cap) return null;
  if (cap.units === 'h') return value * 60;
  if (cap.units === 's') return value / 60;
  return value;
}

/**
 * The hero of the dashboard as text, without a screen. Never throws: a missing device or value is left out. `texts` are
 * its title and line with their values filled in, which take the place of the usual ones.
 */
export function heroView(hero: HeroSpec, getDevice: (id: string) => Device | undefined, t: Translate, texts: { title?: string; line?: string } = {}): HeroView {
  const capOf = (ref: CapRef): Capability | undefined => capAt(ref, getDevice, t);
  const primary = capOf(hero.primary);
  const primaryDevice = getDevice(hero.primary.deviceId);
  const written = writtenOf(primary, primaryDevice, t);
  const number = { ...written, word: standsAsWord(primary, written.text, t) };

  const stats: HeroView['stats'] = [];
  const boxes = hero.stats.flatMap((stat) => (stat.role === 'value' ? [stat.ref.deviceId] : []));
  /**
   * A box is named after its device; a value of the device of the big number, or one of more of a device, after itself.
   * But not the lock or the garage door of a device: the hub calls that value "Locked" or "Closed", which would stand
   * under "Unlocked" or "Open". One besides it, such as the lock of the boot, keeps the name that tells it apart.
   */
  const boxLabel = (cap: Capability, device: Device | undefined): string =>
    (!isGuard(cap.id) && (device?.id === hero.primary.deviceId || boxes.filter((id) => id === device?.id).length > 1) ? cap.title : device?.name.trim()) || t('tile.unnamed');
  for (const stat of hero.stats) {
    if (stat.role === 'net') {
      const net = netStat(hero.kind === 'own' ? hero.net ?? null : netSources(hero), capOf, t);
      if (net) stats.push(net);
      continue;
    }
    const cap = capOf(stat.ref);
    if (!cap) continue;
    const device = getDevice(stat.ref.deviceId);
    const value = joinValue(writtenOf(cap, device, t));
    if (stat.role === 'value') {
      stats.push({ role: 'value', icon: iconOf(cap, device), value, word: standsAsWord(cap, value, t), label: boxLabel(cap, device), deviceId: stat.ref.deviceId });
      continue;
    }
    if (cap.value === null && hero.kind !== 'own') continue;
    const icon: IconName = stat.role === 'solar' ? 'solar_power' : stat.role === 'consumption' ? 'bolt' : 'power';
    const label = t(stat.role === 'solar' ? 'hero.solar' : stat.role === 'consumption' ? 'hero.consumption' : 'hero.shore');
    const said = stat.role === 'shore' ? shoreWord(cap, device, value, t) : value;
    stats.push({ role: stat.role, icon, value: said, word: standsAsWord(cap, said, t), label, deviceId: stat.ref.deviceId });
  }

  const own = hero.kind === 'own';
  const wave = hero.kind === 'battery' || (own && number.unit === '%');
  const plainTitle = hero.kind === 'own' ? hero.name ?? (primaryDevice?.name.trim() || t('tile.unnamed')) : t(TITLES[hero.kind]);
  return {
    kind: hero.kind,
    title: texts.title ?? plainTitle,
    plainTitle,
    icon: hero.kind === 'own' ? (primary ? iconOf(primary, primaryDevice) : 'category') : ICONS[hero.kind],
    number,
    line: texts.line ?? lineText(lineOf(hero, getDevice, t), t),
    progress: wave ? percentOf(primary, own) : null,
    primaryDeviceId: hero.primary.deviceId,
    stats,
  };
}

/** Where the wave ends, 0–100: the value itself or, for a range of 0 to 1 that is shown as a percentage, a hundred times it. */
function percentOf(cap: Capability | undefined, own: boolean): number | null {
  const value = finite(cap?.value);
  if (value === null || !cap) return null;
  const percent = own && cap.min === 0 && cap.max === 1 ? value * 100 : value;
  return Math.round(Math.min(100, Math.max(0, percent)));
}

/** "Nog ongeveer …" for a remaining time; nothing when it is unknown. */
function timeLeft(cap: Capability | undefined, t: Translate): string {
  const minutes = minutesOf(cap);
  return minutes !== null && minutes >= 0 ? t('hero.timeLeft', { duration: formatDuration(minutes, t) }) : '';
}

/** What the line under the number says by itself. */
type Line = Extract<ScopeValue, { kind: 'cap' | 'words' | 'empty' }>;
const lineWords = (text: string, cap?: Capability): Line => (text === '' ? { kind: 'empty' } : { kind: 'words', text, ...(cap ? { since: cap.lastUpdated } : {}) });
const lineText = (line: Line, t: Translate): string => (line.kind === 'cap' ? joinValue(formatValue(line.cap, 'tile', t)) : line.kind === 'words' ? line.text : '');

function lineOf(hero: HeroSpec, getDevice: (id: string) => Device | undefined, t: Translate): Line {
  switch (hero.kind) {
    case 'solar': return lineWords(t('hero.solarNow'));
    case 'consumption': return lineWords(t('hero.consumptionNow'));
    case 'battery': {
      const cap = hero.timeToGo ? getDevice(hero.timeToGo.deviceId)?.capabilities[hero.timeToGo.capabilityId] : undefined;
      return lineWords(timeLeft(cap, t), cap);
    }
    case 'own': {
      const device = hero.line ? getDevice(hero.line.deviceId) : undefined;
      const cap = hero.line ? capAt(hero.line, getDevice, t) : undefined;
      if (!device || !cap || (cap.value === null && !isAway(cap, device))) return { kind: 'empty' };
      return findCapability(device, 'battery.timeToGo')?.id === cap.id ? lineWords(timeLeft(cap, t), cap) : saidOf(cap, device, t);
    }
  }
}

/**
 * What a text of the hero knows besides its devices: the big number, and the line that stands under it by itself. They are
 * what the hero shows, also while their device cannot be reached: a text beside the big number never says another one.
 */
export function heroFacts(hero: HeroSpec, getDevice: (id: string) => Device | undefined, t: Translate): Required<Pick<ScopeFacts, 'value' | 'line'>> {
  const cap = capAt(hero.primary, getDevice, t);
  return { value: cap ? saidOf(cap, getDevice(hero.primary.deviceId), t) : { kind: 'unknown' }, line: lineOf(hero, getDevice, t) };
}

/**
 * Solar minus consumption: the number in W and how it is written, with a sign. What is shown as nothing is nothing, so
 * 0.2 W either way is 0 W without a sign. Null when one of the two is not known.
 */
export function netOf(refs: { solar: CapRef; consumption: CapRef } | null, capOf: (ref: CapRef) => Capability | undefined, t: Translate): { value: number; shown: Formatted } | null {
  const solar = refs ? finite(capOf(refs.solar)?.value) : null;
  const consumption = refs ? finite(capOf(refs.consumption)?.value) : null;
  if (solar === null || consumption === null) return null;
  const amountCap: Capability = { id: 'net', baseId: 'net', title: '', type: 'number', getable: true, setable: false, units: 'W', min: null, max: null, step: null, decimals: null, options: [], titleTrue: null, titleFalse: null, value: Math.abs(solar - consumption), lastUpdated: null };
  const value = showsAsZero(amountCap, Math.abs(solar - consumption), 'tile') ? 0 : solar - consumption;
  const { text, unit } = formatValue(amountCap, 'tile', t);
  return { value, shown: { text: `${value > 0 ? '+' : value < 0 ? MINUS : ''}${text}`, unit } };
}

function netStat(refs: { solar: CapRef; consumption: CapRef } | null, capOf: (ref: CapRef) => Capability | undefined, t: Translate): HeroView['stats'][number] | null {
  const net = netOf(refs, capOf, t);
  return net && {
    role: 'net', icon: net.value >= 0 ? 'trending_up' : 'trending_down', value: joinValue(net.shown), word: false,
    label: t(net.value >= 0 ? 'hero.netCharging' : 'hero.netDischarging'), deviceId: null,
  };
}
