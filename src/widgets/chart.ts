import type { WidgetSettingValue } from '../dashboard/types';
import type { HistoryRef, HistorySource } from '../homey/client';
import type { Capability, Device } from '../homey/types';
import type { Translate } from '../i18n';
import { heroSourceOf } from '../charts/hero-charts';
import { groupIds } from './more';
import { VALUES_MAX, type SettingDef } from './settings';

/** The periods a chart widget offers: Uur, Dag, Week, Maand. */
export const CHART_PERIODS = ['lastHour', 'last24Hours', 'last7Days', 'last31Days'] as const;
export type ChartPeriod = typeof CHART_PERIODS[number];
/** Every value its own strip with its own scale, or all lines in one chart with one scale. */
export type ChartForm = 'apart' | 'together';

export interface ChartChoice { values: HistoryRef[]; period: ChartPeriod; form: ChartForm; taller: boolean }

/** How a value is kept among the others: its device and its value with a slash between. */
export const valueId = (ref: HistoryRef): string => `${ref.deviceId}/${ref.capabilityId}`;

function refOf(id: string): HistoryRef | null {
  const slash = id.indexOf('/');
  if (slash <= 0 || slash === id.length - 1) return null;
  return { deviceId: id.slice(0, slash), capabilityId: id.slice(slash + 1) };
}

/** What the settings of a placed chart ask; anything that is not one of the choices is the default. */
export function chartChoice(settings: Readonly<Record<string, WidgetSettingValue>>): ChartChoice {
  const period = settings['period'];
  return {
    values: groupIds(settings['values']).flatMap((id) => refOf(id) ?? []).slice(0, VALUES_MAX),
    period: (CHART_PERIODS as readonly unknown[]).includes(period) ? period as ChartPeriod : 'last24Hours',
    form: settings['form'] === 'together' ? 'together' : 'apart',
    taller: settings['taller'] === true,
  };
}

/** How many values a chart shows: narrow one, wide two, taller four; compact at most two. */
export function chartRoom(shape: { wide: boolean; taller: boolean; compact: boolean }): number {
  const room = !shape.wide ? 1 : shape.taller ? VALUES_MAX : 2;
  return shape.compact ? Math.min(room, 2) : room;
}

/** Whether values can share one scale: all of the same unit. */
export const sameUnits = (units: readonly (string | null)[]): boolean => units.every((unit) => unit === units[0]);

/** A value a chart shows: its device and value as they are now, its name, and its log once the logs are known. */
export interface ChartValue { ref: HistoryRef; device: Device; cap: Capability; name: string; source: HistorySource | null }

/**
 * What a chart shows of its choice, as many as fit: what is still there and has numbers, and once the logs are known
 * only what has history; one that is gone leaves its room to the next. Two values of one device are told apart by
 * the name of the value.
 */
export function shownValues(refs: readonly HistoryRef[], getDevice: (id: string) => Device | undefined, sources: readonly HistorySource[] | null,
  room: number, t: Translate): ChartValue[] {
  const kept = refs.flatMap((ref) => {
    const device = getDevice(ref.deviceId);
    const cap = device && Object.hasOwn(device.capabilities, ref.capabilityId) ? device.capabilities[ref.capabilityId] : undefined;
    if (!device || !cap || cap.type !== 'number') return [];
    const source = sources === null ? null : heroSourceOf(sources, ref);
    return sources !== null && source === null ? [] : [{ ref, device, cap, source }];
  });
  return kept.slice(0, room).map(({ ref, device, cap, source }) => {
    const deviceName = device.name.trim() || t('tile.unnamed');
    const twice = kept.filter((other) => other.device.id === device.id).length > 1;
    return { ref, device, cap, source, name: twice ? `${deviceName} · ${cap.title}` : deviceName };
  });
}

/**
 * The settings of a placed chart for the values it has: with more than one unit "Samen" cannot be chosen, and when it
 * was chosen before, the setting says why the values stand under each other.
 */
export function chartSettings(defs: readonly SettingDef[], units: readonly (string | null)[], form: ChartForm, t: Translate): SettingDef[] {
  if (sameUnits(units)) return [...defs];
  return defs.map((def) => (def.id !== 'form' ? def : {
    ...def,
    values: (def.values ?? []).map((value) => (value.id === 'together' ? { ...value, title: `${value.title} · ${t('chartWidget.sameUnit')}`, disabled: true } : value)),
    ...(form === 'together' ? { help: t('chartWidget.apartNow') } : {}),
  }));
}
