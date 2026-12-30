import { cameraOf, cameraState } from '../../controls/camera';
import { climateOf, climateState } from '../../controls/climate';
import { coverOf, coverState } from '../../controls/cover';
import { guardOf, guardState, type GuardState } from '../../controls/guard';
import { mediaOf, mediaState } from '../../controls/media';
import { applianceOf, applianceState } from '../../controls/appliance';
import { carOf, carState } from '../../controls/car';
import { chargerOf, chargerState } from '../../controls/charger';
import { cookingOf, cookingState } from '../../controls/cooking';
import { fanOf, fanState } from '../../controls/fan';
import { fridgeOf, fridgeState } from '../../controls/fridge';
import { humidityOf, humidityState } from '../../controls/humidity';
import { mowerOf, mowerState } from '../../controls/mower';
import { statusOf } from '../../controls/real-state';
import { vacuumOf, vacuumState } from '../../controls/vacuum';
import { HOUSE_KINDS, type DeviceTileSpec, type FlowTileSpec } from '../../dashboard/types';
import type { Capability, CapabilityValue, Device, Flow } from '../../homey/types';
import { atMost, formatValue, joinValue, type Formatted } from '../../i18n/format';
import type { MessageKey, Translate } from '../../i18n/index';
import type { Level } from '../../smart/limits';
import { alarmKind, dangerAlarms, hasLowBattery, isDangerAlarm, mainValues, tankPercent } from '../../recognition/recognize';
import type { IconName } from '../icons/icons';
import { coverText, partly } from './cover-view';
import { isLibraryIcon } from '../icons/library';
import { iconFor } from './icon-for';

/** `warn`: a value past a limit for attention that was set for the tile; never from the device itself. */
export type TileState = 'off' | 'on' | 'danger' | 'warn' | 'neutral' | 'unavailable';

/** Everything a tile shows, worked out without a screen. */
export interface TileView {
  name: string; icon: IconName; state: TileState; stateText: string; warn: boolean;
  /** The large value of a sensor or tank tile. */
  value: Formatted | null;
  /** Sensor: the capability title; tank: the volume line. */
  subText: string;
  /** Multi-value tile. */
  /** Per cell, how far past a limit its value is: attention colours the cell. */
  cells: { value: Formatted; label: string; level?: Level | null }[];
  /**
   * A value past a limit the owner set, for the state line: why, in a few words ("CO₂ · boven 1.000 ppm"), and only
   * what it is past ("boven 1.000 ppm") for a line too narrow for the whole.
   */
  limit?: { level: Level; text: string; past: string };
  /**
   * Of what is guarded, a car with a lock and the door of a fridge: the state by itself, empty when it is not known or
   * not one the dashboard has a word for, and what the state line says besides it. For where the dashboard says that state itself.
   */
  real?: { text: string; besides: string };
  /** What is the matter with the device, in a few words, and what the state line says besides it. No danger, but nothing may hide it. */
  problem?: { text: string; besides: string };
  /** 0–100: slider position or tank level. */
  level: number | null;
  tap: 'toggle' | 'press' | 'open';
  ariaLabel: string;
}

const capOf = (device: Device | undefined, id: string | null | undefined): Capability | undefined => (device && id ? device.capabilities[id] : undefined);
const finite = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** Where a value lies in its range, 0–100; a capability without a range is read as 0 to 1. */
function percentOf(cap: Capability | undefined): number | null {
  const value = finite(cap?.value);
  if (value === null || !cap) return null;
  const min = cap.min ?? 0;
  const max = cap.max ?? 1;
  if (max <= min) return null;
  return Math.round(Math.min(1, Math.max(0, (value - min) / (max - min))) * 100);
}

const isNone = (f: Formatted, t: Translate): boolean => f.text === t('value.none') && f.unit === '';

function base(name: string, icon: IconName): TileView {
  return { name, icon, state: 'neutral', stateText: '', warn: false, value: null, subText: '', cells: [], level: null, tap: 'open', ariaLabel: name };
}

function light(spec: Extract<DeviceTileSpec, { kind: 'light' }>, device: Device, view: TileView, t: Translate): void {
  const dim = capOf(device, spec.dimCapabilityId);
  const onoff = capOf(device, spec.onoffCapabilityId);
  view.level = percentOf(dim);
  const on = spec.onoffCapabilityId ? onoff?.value === true : (view.level ?? 0) > 0;
  view.state = on ? 'on' : 'off';
  const dimText = formatValue(dim, 'tile', t);
  view.stateText = !on ? t('tile.off') : isNone(dimText, t) ? t('tile.on') : t('tile.join', { a: t('tile.on'), b: joinValue(dimText) });
  view.tap = 'toggle';
}

function toggle(spec: Extract<DeviceTileSpec, { kind: 'switch' }>, device: Device, view: TileView, t: Translate): void {
  const on = capOf(device, spec.onoffCapabilityId)?.value === true;
  view.state = on ? 'on' : 'off';
  const detail = formatValue(capOf(device, spec.detailCapabilityId), 'tile', t);
  view.stateText = !on ? t('tile.off') : isNone(detail, t) ? t('tile.on') : t('tile.join', { a: t('tile.on'), b: joinValue(detail) });
  view.tap = 'toggle';
}

function tank(spec: Extract<DeviceTileSpec, { kind: 'tank' }>, device: Device, view: TileView, t: Translate): void {
  const volume = capOf(device, spec.volumeCapabilityId);
  const capacity = capOf(device, spec.capacityCapabilityId);
  const v = finite(volume?.value);
  const c = finite(capacity?.value);
  view.level = tankPercent(capOf(device, spec.levelCapabilityId), volume, capacity);
  view.value = view.level === null ? { text: t('value.none'), unit: '' } : { text: String(view.level), unit: '%' };
  if (v !== null && c !== null) view.subText = t('tank.of', { volume: formatValue(volume, 'tile', t).text, capacity: formatValue(capacity, 'tile', t).text });
  else if (v !== null) view.subText = joinValue(formatValue(volume, 'tile', t));
}

function multi(spec: Extract<DeviceTileSpec, { kind: 'multi' }>, device: Device, view: TileView, t: Translate): void {
  const status = statusOf(device);
  const statusText = formatValue(status, 'tile', t);
  view.stateText = status && !isNone(statusText, t) ? joinValue(statusText) : '';
  view.cells = spec.capabilityIds.map((id) => {
    const cap = capOf(device, id);
    return { value: formatValue(cap, 'tile', t), label: cap?.title ?? '' };
  });
  for (const id of spec.capabilityIds) if (!view.problem) troubled(capOf(device, id), view);
  if (view.problem) view.problem.besides = view.stateText;
}

/** An alarm of its own that is no danger, such as a filter that is blocked: the title says what it is. */
function troubled(cap: Capability | undefined, view: TileView): void {
  if (cap?.value === true && cap.baseId.startsWith('alarm_') && alarmKind(cap.baseId) === 'status') view.problem = { text: cap.title, besides: '' };
}

function generic(spec: Extract<DeviceTileSpec, { kind: 'generic' }>, device: Device, view: TileView, t: Translate): void {
  const cap = capOf(device, spec.capabilityId);
  if (!cap) return;
  const text = formatValue(cap, 'tile', t);
  view.stateText = isNone(text, t) && cap.value === null ? '' : joinValue(text);
  if (cap.value === true && (cap.baseId.startsWith('alarm_') || cap.baseId === 'presence')) {
    const kind = alarmKind(cap.baseId) === 'danger' && !isDangerAlarm(device, cap) ? 'status' : alarmKind(cap.baseId);
    view.state = kind === 'danger' ? 'danger' : kind === 'activity' ? 'on' : 'neutral';
  }
  troubled(cap, view);
}

/** "20,5°": degrees as they are said, with one decimal at most. */
export const degrees = (value: number, t: Translate): string => `${atMost(value, 1, t)}°`;

function climate(device: Device, view: TileView, t: Translate): void {
  const found = climateOf(device);
  if (!found) return;
  const { off, active, target, measure } = climateState(found);
  const now = measure === null ? '' : degrees(measure, t);
  view.state = off === true ? 'off' : active ? 'on' : 'neutral';
  view.stateText = off === true ? (now ? t('tile.join', { a: t('tile.off'), b: now }) : t('tile.off'))
    : target === null ? now
      : now ? t('climate.toward', { now, target: degrees(target, t) }) : t('climate.target', { target: degrees(target, t) });
}

function cover(device: Device, view: TileView, t: Translate): void {
  const found = coverOf(device);
  if (!found) return;
  const { part, moving } = coverState(found);
  const { awning } = found;
  const percent = part === null ? null : partly(part);
  view.state = percent === null ? 'neutral' : percent > 0 || moving ? 'on' : 'off';
  view.level = percent;
  view.stateText = moving === 'up' ? t(awning ? 'awning.goesIn' : 'cover.opening')
    : moving === 'down' ? t(awning ? 'awning.goesOut' : 'cover.closing')
      : coverText(part, awning, t);
}

function media(device: Device, view: TileView, t: Translate): void {
  const found = mediaOf(device);
  if (!found) return;
  const { on, playing, title, volume, muted } = mediaState(found);
  const loud = muted === true ? t('media.muted') : volume === null ? '' : t('media.volume', { n: Math.round(volume * 100) });
  view.level = volume === null ? null : Math.round(volume * 100);
  if (playing === true) {
    view.state = 'on';
    view.stateText = title ? t('media.playsTitle', { title }) : t('media.plays');
  } else if (found.playing?.value === false && (on !== false || found.onoff === null || !found.onoff.getable)) {
    view.stateText = t('media.paused');
  } else if (on !== null) {
    view.state = on ? 'on' : 'off';
    view.stateText = !on ? t('tile.off') : loud ? t('tile.join', { a: t('tile.on'), b: loud }) : t('tile.on');
  } else if (loud) {
    view.stateText = capital(loud, t);
  }
}

const join = (t: Translate, ...parts: string[]): string => parts.filter(Boolean).reduce((a, b) => (a ? t('tile.join', { a, b }) : b), '');
const capital = (text: string, t: Translate): string => text.charAt(0).toLocaleUpperCase(t.locale) + text.slice(1);
const percent = (n: number | null): string => (n === null ? '' : `${n}%`);

function fan(device: Device, view: TileView, t: Translate): void {
  const found = fanOf(device);
  if (!found) return;
  const { on, speed, mode, light, filterDue } = fanState(found);
  view.state = on === null ? 'neutral' : on ? 'on' : 'off';
  view.level = speed === null ? null : Math.round(speed * 100);
  const how = mode === 'auto' ? t('fan.auto') : percent(view.level);
  // the light of a hood and its filter come after what it does
  const does = [on === null ? '' : t(on ? 'tile.on' : 'tile.off'), on === false ? '' : how, light === true ? t('fan.lightOn') : ''];
  view.stateText = join(t, ...does, filterDue ? t('fan.filterDue') : '');
  if (filterDue) view.problem = { text: capital(t('fan.filterDue'), t), besides: join(t, ...does) };
}

function mower(device: Device, view: TileView, t: Translate): void {
  const found = mowerOf(device);
  if (!found) return;
  const { stand, battery, problem } = mowerState(found);
  view.state = stand === null ? 'neutral' : stand === 'mowing' ? 'on' : 'off';
  view.level = battery;
  // what is wrong goes first; it is no danger
  const first = problem ? t(`mower.${problem.baseId}` as MessageKey) : stand ? t(`mower.${stand}` as MessageKey) : '';
  view.real = { text: first, besides: percent(battery) };
  if (problem) view.problem = view.real;
  view.stateText = join(t, first, percent(battery));
}

function cooking(device: Device, view: TileView, t: Translate): void {
  const found = cookingOf(device);
  if (!found) return;
  const { on, zonesOn, heating, target, measure, minutesLeft, power } = cookingState(found);
  view.state = on === null ? 'neutral' : on ? 'on' : 'off';
  if (on !== true) {
    view.stateText = on === false ? t('tile.off') : '';
    view.real = { text: view.stateText, besides: '' };
    return;
  }
  const left = minutesLeft !== null ? t('appliance.left', { time: minutesText(minutesLeft, t) }) : '';
  if (found.kind === 'cooktop') {
    const uses = found.power && power !== null && power > 0 ? joinValue(formatValue(found.power, 'tile', t)) : '';
    const zones = zonesOn > 1 ? t('cooking.zones', { n: zonesOn }) : t('tile.on');
    view.real = { text: zones, besides: join(t, uses, left) };
    view.stateText = join(t, zones, uses, left);
    return;
  }
  // heating up says that it is on
  const warms = heating ? t('cooking.heating', { now: degrees(measure!, t), target: degrees(target!, t) }) : target === null ? '' : degrees(target, t);
  view.real = { text: t('tile.on'), besides: join(t, warms, left) };
  view.stateText = join(t, heating ? '' : t('tile.on'), warms, left);
}

function fridge(device: Device, view: TileView, t: Translate): void {
  const found = fridgeOf(device);
  if (!found) return;
  const { compartments, doorOpen } = fridgeState(found);
  // a fridge is always on, which is no news; an open door is
  view.state = doorOpen === true ? 'on' : 'neutral';
  const temperatures = compartments.map((part, index) => {
    const value = part.measure ?? part.target;
    if (value === null) return '';
    const name = index === 0 ? '' : part.kind ? t(`fridge.${part.kind}`) : part.title;
    return name ? `${name} ${degrees(value, t)}` : degrees(value, t);
  });
  view.real = { text: doorOpen === null ? '' : t(doorOpen ? 'fridge.doorOpen' : 'real.fridgeShut'), besides: join(t, ...temperatures) };
  view.stateText = join(t, doorOpen === true ? t('fridge.doorOpen') : '', ...temperatures);
}

const humidityPercent = (value: number, t: Translate): string => `${atMost(value, 0, t)}%`;

function humidity(device: Device, view: TileView, t: Translate): void {
  const found = humidityOf(device);
  if (!found) return;
  const { on, measure, target, working, problem } = humidityState(found);
  view.state = on === false ? 'off' : on === true ? 'on' : 'neutral';
  view.level = target === null ? null : Math.round(target);
  const first = problem ? t(`humidity.${problem.baseId}` as MessageKey) : on === false ? t('tile.off') : working ? t(`humidity.${working}`) : on === true ? t('tile.on') : '';
  const toward = working && target !== null ? t('humidity.toward', { target: humidityPercent(target, t) }) : '';
  const besides = join(t, measure === null ? '' : humidityPercent(measure, t), toward);
  view.stateText = join(t, first, besides);
  if (problem) view.problem = { text: first, besides };
}

function vacuum(device: Device, view: TileView, t: Translate): void {
  const found = vacuumOf(device);
  if (!found) return;
  const { stand, battery, problem } = vacuumState(found);
  view.state = stand === null ? 'neutral' : stand === 'cleaning' || stand === 'spot_cleaning' ? 'on' : 'off';
  view.level = battery;
  // what is wrong goes first; it is no danger
  const first = problem ? t(`vacuum.${problem.baseId}` as MessageKey) : stand ? t(`vacuum.${stand}` as MessageKey) : '';
  if (problem) view.problem = { text: first, besides: percent(battery) };
  view.stateText = join(t, first, percent(battery));
}

/** "42 min", "2 u 5 min". */
export function minutesText(minutes: number, t: Translate): string {
  if (minutes < 60) return t('appliance.minutes', { n: minutes });
  return minutes % 60 === 0 ? t('appliance.wholeHours', { h: minutes / 60 }) : t('appliance.hours', { h: Math.floor(minutes / 60), m: minutes % 60 });
}

function appliance(device: Device, view: TileView, t: Translate): void {
  const found = applianceOf(device);
  if (!found) return;
  const { stand, on, progress, minutesLeft } = applianceState(found);
  view.level = progress;
  if (stand !== null) {
    view.state = stand === 'running' ? 'on' : 'off';
    const how = minutesLeft !== null ? t('appliance.left', { time: minutesText(minutesLeft, t) }) : percent(progress);
    view.real = { text: t(`appliance.${stand}` as MessageKey), besides: stand === 'running' || stand === 'paused' ? how : '' };
  } else if (on !== null && !found.operational && !found.running) {
    // a plug does not say whether it runs, only that it is on and what it uses
    view.state = on ? 'on' : 'off';
    const power = formatValue(found.power ?? undefined, 'tile', t);
    view.real = { text: t(on ? 'tile.on' : 'tile.off'), besides: !on || isNone(power, t) ? '' : joinValue(power) };
  } else {
    const first = mainValues(device)[0];
    view.real = { text: '', besides: first ? joinValue(formatValue(first, 'tile', t)) : '' };
  }
  if (stand === 'error') view.problem = view.real;
  view.stateText = join(t, view.real.text, view.real.besides);
}

function charger(device: Device, view: TileView, t: Translate): void {
  const found = chargerOf(device);
  if (!found) return;
  const { stand, charging, power } = chargerState(found);
  const gives = stand === 'plugged_in_discharging';
  view.state = stand === null && charging === null ? 'neutral' : charging || gives ? 'on' : 'off';
  const said = stand !== null ? t(`charger.${stand}` as MessageKey) : charging === null ? '' : t(charging ? 'charger.plugged_in_charging' : 'charger.idle');
  const flows = (charging || gives) && found.power && power !== null && power !== 0 ? joinValue(formatValue({ ...found.power, value: Math.abs(power) }, 'tile', t)) : '';
  view.real = { text: said, besides: flows };
  view.stateText = join(t, said, flows);
}

function car(device: Device, view: TileView, t: Translate, busy: Busy): void {
  const found = carOf(device);
  if (!found) return;
  const { battery, range, charging, locked } = carState(found);
  view.state = charging === true || locked === false ? 'on' : battery === null && charging === null && locked === null ? 'neutral' : 'off';
  view.level = battery;
  const far = range === null ? '' : `${atMost(range.value, 0, t)} ${range.units}`;
  const told = busy && found.lock && busy.capabilityId === found.lock.id ? t(busy.value === true ? 'guard.locking' : 'guard.unlocking') : '';
  const charges = charging === true ? t('car.charging') : '';
  const first = told || (locked === false ? t('guard.unlocked') : charges);
  if (found.lock) view.real = { text: told || (locked === null ? '' : t(locked ? 'guard.locked' : 'guard.unlocked')), besides: join(t, charges, percent(battery), far) };
  view.stateText = join(t, first, percent(battery), far);
}

/** What a lock, a door or an alarm was told and did not answer yet. */
export type Busy = { capabilityId: string; value: CapabilityValue } | null;

/** A lock, a door and an alarm in the words of the dashboard. */
export const GUARD_TEXT: Record<GuardState, MessageKey> = {
  locked: 'guard.locked', unlocked: 'guard.unlocked', closed: 'cover.closed', open: 'cover.open',
  armed: 'guard.armed', partially_armed: 'guard.partly', disarmed: 'guard.disarmed',
};
const SAFE: readonly (GuardState | null)[] = ['locked', 'closed', 'disarmed'];

/** "Ontgrendelt…" */
export function busyText(kind: 'lock' | 'door' | 'alarm', capabilityId: string, busy: NonNullable<Busy>, t: Translate): string {
  if (busy.capabilityId !== capabilityId || kind === 'alarm' || typeof busy.value !== 'boolean') return t('guard.busy');
  if (kind === 'lock') return t(busy.value ? 'guard.locking' : 'guard.unlocking');
  return t(busy.value ? 'cover.closing' : 'cover.opening');
}

/** What a lock, a door or an alarm says: what it was told, until it answers; otherwise where it is. */
export function guardText(device: Device, t: Translate, busy: Busy): string {
  const found = guardOf(device);
  if (!found) return '';
  const said = guardState(found);
  return busy ? busyText(found.kind, found.cap.id, busy, t) : said === null ? t('cover.unknown') : t(GUARD_TEXT[said]);
}

function guard(device: Device, view: TileView, t: Translate, busy: Busy): void {
  const found = guardOf(device);
  if (!found) return;
  const said = guardState(found);
  view.state = said === null ? 'neutral' : SAFE.includes(said) ? 'off' : 'on';
  view.stateText = guardText(device, t, busy);
}

/** The alarm a device raises that is danger; an empty battery is none. */
export const dangerOf = (device: Device): Capability | undefined => dangerAlarms(device).find((cap) => cap.baseId !== 'alarm_battery');

/** Danger is red, with its own name; what a lock or a door says of itself stays in front of it. */
function alarmed(spec: DeviceTileSpec, device: Device, view: TileView, t: Translate): void {
  const alarm = dangerOf(device);
  if (!alarm || !HOUSE_KINDS.some((kind) => kind === spec.kind)) return;
  const guard = spec.kind === 'guard' ? guardOf(device) : null;
  const known = guard === null || guardState(guard) !== null;
  const own = known ? view.stateText : '';
  const [a, b] = guard !== null && guard.kind !== 'alarm' ? [own, alarm.title] : [alarm.title, own];
  view.state = 'danger';
  view.stateText = a && b ? t('tile.join', { a, b }) : a || b;
}

function ariaLabel(view: TileView, t: Translate): string {
  const lowBatteryText = t('tile.lowBattery');
  const parts: string[] = [];
  if (view.value) parts.push([view.subText, joinValue(view.value)].filter(Boolean).join(' '));
  if (view.stateText) parts.push(view.stateText);
  for (const cell of view.cells) parts.push([cell.label, joinValue(cell.value)].filter(Boolean).join(' '));
  if (view.warn && !parts.includes(lowBatteryText)) parts.push(lowBatteryText);
  return [view.name, ...parts].join(', ');
}

/**
 * What a device tile shows: name, icon, state, values and what a tap does. Never throws: a device or
 * capability that is missing gives a dash or an empty line, a vanished device an unavailable tile.
 */
export function tileView(spec: DeviceTileSpec, device: Device | undefined, t: Translate, busy: Busy = null): TileView {
  if (!device) {
    const view = base(t('tile.gone'), 'link_off');
    view.state = 'unavailable';
    return view;
  }
  // the owner's own name and icon go first; an icon the library does not have is drawn as the app's own
  const icon = spec.icon && isLibraryIcon(spec.icon) ? spec.icon : iconFor(spec, device);
  const view = base(spec.label?.trim() || device.name.trim() || t('tile.unnamed'), icon);
  switch (spec.kind) {
    case 'light': light(spec, device, view, t); break;
    case 'switch': toggle(spec, device, view, t); break;
    case 'sensor': {
      const cap = capOf(device, spec.capabilityId);
      view.value = formatValue(cap, 'tile', t);
      view.subText = spec.showCapabilityTitle && cap ? cap.title : '';
      troubled(cap, view);
      break;
    }
    case 'tank': tank(spec, device, view, t); break;
    case 'multi': multi(spec, device, view, t); break;
    case 'button': view.stateText = t('tile.press'); view.tap = 'press'; break;
    case 'generic': generic(spec, device, view, t); break;
    case 'climate': climate(device, view, t); break;
    case 'cover': cover(device, view, t); break;
    case 'media': media(device, view, t); break;
    case 'guard': guard(device, view, t, busy); break;
    case 'fan': fan(device, view, t); break;
    case 'vacuum': vacuum(device, view, t); break;
    case 'appliance': appliance(device, view, t); break;
    case 'charger': charger(device, view, t); break;
    case 'car': car(device, view, t, busy); break;
    case 'mower': mower(device, view, t); break;
    case 'cooking': cooking(device, view, t); break;
    case 'fridge': fridge(device, view, t); break;
    case 'humidity': humidity(device, view, t); break;
    case 'camera': {
      const cam = cameraOf(device);
      if (cam) {
        const st = cameraState(cam);
        if (st.motion) {
          view.state = 'on';
          view.stateText = t('camera.motion');
        } else {
          view.state = 'off';
          view.stateText = st.battery !== null ? `${Math.round(st.battery)}%` : '';
        }
      }
      view.tap = 'open';
      break;
    }
  }
  alarmed(spec, device, view, t);
  view.warn = hasLowBattery(device);
  if (view.warn && !view.stateText && !view.subText) view.stateText = t('tile.lowBattery');
  if (!device.available) {
    view.state = 'unavailable';
    view.stateText = device.unavailableMessage?.trim() || t('tile.unavailable');
    view.icon = 'link_off';
    view.tap = 'open';
  }
  view.ariaLabel = view.state === 'unavailable' ? `${view.name}, ${view.stateText}` : ariaLabel(view, t);
  return view;
}

/** What a flow button shows. */
export function flowView(_spec: FlowTileSpec, flow: Flow | undefined, t: Translate): { name: string; ariaLabel: string } {
  const name = !flow ? t('flows.gone') : flow.name.trim() || t('flows.unnamed');
  return { name, ariaLabel: name };
}

