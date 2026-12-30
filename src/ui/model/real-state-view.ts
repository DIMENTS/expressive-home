import { fridgeOf } from '../../controls/fridge';
import { guardOf, guardState, type Guard, type GuardState } from '../../controls/guard';
import { realStateOf, type RealState } from '../../controls/real-state';
import type { DeviceTileSpec } from '../../dashboard/types';
import type { Capability, Device } from '../../homey/types';
import { formatValue, joinValue } from '../../i18n/format';
import type { MessageKey, Translate } from '../../i18n/index';
import { isDangerAlarm } from '../../recognition/recognize';
import type { IconName } from '../icons/icons';
import { iconFor, iconForCapability } from './icon-for';
import { busyText, GUARD_TEXT, guardText, type Busy, type TileView } from './tile-view';

/** `text`: the state in a few words, never empty; `besides`: what the tile says besides it, such as a power or a charge. */
export interface RealStateView { icon: IconName; text: string; besides: string }

/** What a yes and a no are called. */
const WORDS: Record<string, readonly [yes: MessageKey, no: MessageKey]> = {
  windowcoverings_closed: ['cover.closed', 'cover.open'], evcharger_charging: ['charger.plugged_in_charging', 'charger.idle'],
  // of a fridge this is its door
  alarm_door_fault: ['cover.open', 'cover.closed'],
  alarm_contact: ['cover.open', 'cover.closed'], alarm_motion: ['camera.motion', 'real.noMotion'], alarm_vibration: ['real.vibration', 'real.noVibration'],
  alarm_occupancy: ['real.someone', 'real.nobody'], alarm_presence: ['real.someone', 'real.nobody'], presence: ['real.present', 'real.away'],
  alarm_smoke: ['real.smoke', 'real.noSmoke'], alarm_co: ['real.co', 'real.noCo'], alarm_co2: ['real.co2', 'real.noCo2'], alarm_fire: ['real.fire', 'real.noFire'],
  alarm_heat: ['real.heat', 'real.noHeat'], alarm_water: ['real.water', 'real.dry'], alarm_burglar: ['real.burglary', 'real.noBurglary'],
  alarm_tamper: ['real.tamper', 'real.noTamper'], alarm_generic: ['real.alarm', 'real.noAlarm'], alarm_battery: ['tile.lowBattery', 'real.batteryFine'],
};

/** One value of a lock, a garage door or an alarm, read as the whole. */
function asGuard(cap: Capability): Guard | null {
  const kind = cap.baseId === 'locked' ? 'lock' : cap.baseId === 'homealarm_state' ? 'alarm' : cap.baseId === 'garagedoor_closed' || cap.baseId.startsWith('windowcoverings_') ? 'door' : null;
  return kind && { kind, cap, canSet: cap.setable };
}

/** The word for a yes or a no: the hub goes first, but not with nothing; null when there is none for it. */
function yesNoText(cap: Capability, t: Translate): string | null {
  const words = WORDS[cap.baseId];
  return typeof cap.value === 'boolean' && words ? (cap.value ? cap.titleTrue : cap.titleFalse)?.trim() || t(words[cap.value ? 0 : 1]) : null;
}

/** What one value says by itself; empty when it is not known. */
function valueText(why: RealState['why'], cap: Capability, device: Device, t: Translate, busy: Busy): string {
  if (why === 'value') {
    const guard = asGuard(cap);
    if (guard && busy?.capabilityId === cap.id) return busyText(guard.kind, cap.id, busy, t);
    const said = guard && guardState(guard);
    if (said) return t(GUARD_TEXT[said]);
  }
  // what a car or a charge point calls an alarm is none
  const word = cap.baseId === 'alarm_generic' && !isDangerAlarm(device, cap) ? null : yesNoText(cap, t);
  if (word !== null) return word;
  const shown = formatValue(cap, 'tile', t);
  return shown.text === t('value.none') && shown.unit === '' ? '' : joinValue(shown);
}

/** What a yes or a no of a value would be called on its tile, without anything else of its device. */
export function yesNoWords(cap: Capability, is: boolean, t: Translate): string {
  const that = { ...cap, value: is };
  const guard = asGuard(that);
  const said = guard && guardState(guard);
  return said ? t(GUARD_TEXT[said]) : (cap.baseId === 'alarm_generic' ? null : yesNoText(that, t)) ?? formatValue(that, 'tile', t).text;
}

const GUARD_ICON: Record<GuardState, IconName> = {
  locked: 'lock', unlocked: 'lock_open', closed: 'garage_home', open: 'garage_home', armed: 'shield_lock', partially_armed: 'shield_lock', disarmed: 'shield',
};
/** Looks neither open nor shut. */
const NOT_KNOWN: IconName = 'info';

const guardIcon = (guard: Guard): IconName => { const said = guardState(guard); return said ? GUARD_ICON[said] : NOT_KNOWN; };

/** The icon of one value of a lock, a door or an alarm, whatever device it is of: as it is, or neither when nobody knows. */
export function guardValueIcon(cap: Capability): IconName {
  const guard = asGuard(cap);
  return guard ? guardIcon(guard) : cap.value === 'always_locked' ? 'lock' : cap.value === 'always_unlocked' ? 'lock_open' : NOT_KNOWN;
}

/**
 * The icon of the state: it only looks shut or locked when that is known, for it may stand there without the words.
 * `whole`: the tile that this is the state of.
 */
function iconOf(why: RealState['why'], cap: Capability, device: Device, whole: DeviceTileSpec | null): IconName {
  switch (why) {
    case 'guard': { const guard = guardOf(device); return guard ? guardIcon(guard) : NOT_KNOWN; }
    case 'car-lock': case 'value': return guardValueIcon(cap);
    case 'alarm':
      if (cap.baseId === 'alarm_contact' || fridgeOf(device)?.door?.id === cap.id) return cap.value === true ? 'door_open' : cap.value === false ? 'door_front' : NOT_KNOWN;
      return iconForCapability(cap, device);
    case 'guarded': {
      // a charge point, an oven or a lawnmower has no icon for each state: that of what it is
      const icon = whole ? iconFor(whole, device) : iconForCapability(cap, device);
      // that of a lock is a locked one, and nobody knows what a value of its app means
      return icon === 'lock' ? NOT_KNOWN : icon;
    }
  }
}

/** What the dashboard says itself of a state: in its own words, and never that something is shut when nobody knows. */
export function realStateView(real: RealState, spec: DeviceTileSpec, device: Device, view: TileView, t: Translate, busy: Busy): RealStateView {
  // what it said last may be long over
  if (view.state === 'unavailable') return { icon: view.icon, text: view.stateText, besides: '' };
  const cap = device.capabilities[real.capabilityId];
  if (!cap) return { icon: NOT_KNOWN, text: t('real.unknown'), besides: '' };
  // the tile told its own state apart; of any other value of the device it says nothing
  const ofTile = realStateOf(spec, device)?.capabilityId === real.capabilityId;
  const own = ofTile ? view.real : undefined;
  // the hub may have a word for what its tile has none for; what cannot be read is not known, whatever it was told last
  const text = real.why === 'guard' ? guardText(device, t, busy) : own && (own.text || !cap.getable) ? own.text : valueText(real.why, cap, device, t, busy);
  return { icon: iconOf(real.why, cap, device, ofTile ? spec : null), text: text || t('real.unknown'), besides: own?.besides ?? '' };
}
