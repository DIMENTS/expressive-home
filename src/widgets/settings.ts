import type { WidgetSettingValue, WidgetTileSpec } from '../dashboard/types';
import type { Translate } from '../i18n/index';
import { widgetText, type WidgetFile, type WidgetFileKind, type WidgetKind } from './widget-file';
import { APP_DEVICES, type AppWidgetRow } from './app-widget-link';
import { groupIds } from './more';
import { permissionsOf } from './permissions';
import { WIDGET_LIMITS } from './widget-ref';
import { CARE_BELOW, CARE_BELOW_DEFAULT } from './care';
import { CHART_PERIODS, type ChartPeriod } from './chart';
import type { MessageKey } from '../i18n/index';

/** The short name of each period of a chart. */
export const PERIOD_NAME: Record<ChartPeriod, MessageKey> = { lastHour: 'chart.hour', last24Hours: 'chart.day', last7Days: 'chart.week', last31Days: 'chart.month' };

/**
 * `pick`: ticks in a list the page gives along (`values`), kept as ids with commas between; `values`: ticks in the values
 * with history the page knows, kept the same way as `deviceId/capabilityId`. Only of own widgets: `someDevices`, a few
 * devices of any kind or of one; `zone`, a room; `class`, a kind of devices; `asset`, a file of the house. `store`: what
 * the widget keeps by itself, and `storeAway` whether a page away from home may change that. The last one goes for the store
 * and not for the tile, so it is never kept with it.
 */
export type SettingType = 'text' | 'textarea' | 'number' | 'checkbox' | 'dropdown' | 'device' | 'capability' | 'flow' | 'board' | 'devices' | 'anyDevices' | 'date' | 'autocomplete'
  | 'pick' | 'values' | 'someDevices' | 'zone' | 'class' | 'asset' | 'store' | 'storeAway';

/** One setting of a widget as the window "Widget instellen" shows it. */
export interface SettingDef {
  id: string;
  type: SettingType;
  title: string;
  default?: WidgetSettingValue;
  /** For a dropdown; one that cannot be chosen now says why in its title. */
  values?: { id: string; title: string; disabled?: boolean }[];
  min?: number;
  max?: number;
  /** For a capability: the setting that holds its device. */
  device?: string;
  /** For devices chosen one by one: the most of them. */
  most?: number;
  /** For devices and for a kind: only this one. */
  kind?: WidgetKind;
  /** For a kind: the setting that holds the room it can keep to. */
  zone?: string;
  /** For a file of the house: only of this kind. */
  file?: WidgetFileKind;
  /** For a list with ticks: what to say when there is nothing to choose from. */
  none?: string;
  /** A word under the setting, on what it does now. */
  help?: string;
  /** For a list with ticks that is not read yet, or cannot be: what to say instead; what was chosen stays as it is. */
  waiting?: string;
  /** Other settings that start over when this one changes, as what they offer depends on it. */
  resets?: string[];
}

/** The most a list with ticks holds. */
export const PICK_MAX = 8;
/** The most values a chart shows. */
export const VALUES_MAX = 4;
/** The longest id a list with ticks keeps: a longer one cannot be chosen, so none is ever cut off in the middle. */
export const PICK_ID_MAX = 100;

/** Whether an id can be kept whole among others with commas between. */
export const pickableId = (id: string): boolean => id !== '' && id.length <= PICK_ID_MAX && !id.includes(',');

/**
 * What ticking or unticking one choice makes of a list kept as ids with commas between: a new one is added at the end, so
 * the order is the order of ticking. Null when it may not be ticked: one more than the most, an id that cannot be kept
 * whole, or more than a setting may hold. Unticking is always allowed.
 */
export function togglePick(raw: WidgetSettingValue, id: string, most: number): string | null {
  const chosen = groupIds(raw);
  if (chosen.includes(id)) return chosen.filter((other) => other !== id).join(',');
  if (!pickableId(id) || chosen.length >= most) return null;
  const next = [...chosen, id].join(',');
  return [...next].length > WIDGET_LIMITS.text ? null : next;
}

/** The settings of the widgets of the app, in the language of the app; a calendar offers the calendars there are by name (away from home they have none). */
export function builtInSettings(widget: string, t: Translate, calendars: readonly { id: string; name: string }[] = []): SettingDef[] {
  switch (widget) {
    case 'clock': return [
      { id: 'date', type: 'checkbox', title: t('widget.setting.date'), default: true },
      { id: 'seconds', type: 'checkbox', title: t('widget.setting.seconds'), default: false },
    ];
    case 'note': return [
      { id: 'title', type: 'text', title: t('widget.setting.title'), default: '' },
      { id: 'text', type: 'textarea', title: t('widget.setting.text'), default: '' },
      { id: 'accent', type: 'checkbox', title: t('widget.setting.accent'), default: false },
    ];
    case 'board': return [{ id: 'board', type: 'board', title: t('widget.setting.board'), default: null }];
    case 'gauge': return [
      { id: 'device', type: 'device', title: t('widget.setting.device') },
      { id: 'capability', type: 'capability', device: 'device', title: t('widget.setting.value') },
      { id: 'min', type: 'number', title: t('widget.setting.min'), default: 0 },
      { id: 'max', type: 'number', title: t('widget.setting.max'), default: 100 },
    ];
    case 'countdown': return [
      { id: 'title', type: 'text', title: t('widget.setting.title'), default: '' },
      { id: 'date', type: 'date', title: t('widget.setting.date2') },
    ];
    case 'group': return [
      { id: 'title', type: 'text', title: t('widget.setting.title'), default: '' },
      { id: 'devices', type: 'devices', title: t('widget.setting.devices') },
    ];
    case 'weather': return [{ id: 'days', type: 'checkbox', title: t('widget.setting.days'), default: false }];
    case 'calendar': return [
      { id: 'calendar', type: 'dropdown', title: t('widget.setting.calendar'), default: '', values: [{ id: '', title: t('widget.setting.allCalendars') }, ...calendars.filter(({ name }) => name !== '').map(({ id, name }) => ({ id, title: name }))] },
      { id: 'days', type: 'checkbox', title: t('widget.setting.days'), default: false },
      { id: 'location', type: 'checkbox', title: t('widget.setting.location'), default: false },
      { id: 'busy', type: 'checkbox', title: t('widget.setting.busy'), default: false },
    ];
    case 'energy': return [
      { id: 'period', type: 'dropdown', title: t('widget.setting.period'), default: 'day', values: [{ id: 'day', title: t('widget.period.day') }, { id: 'week', title: t('widget.period.week') }, { id: 'month', title: t('widget.period.month') }] },
      { id: 'devices', type: 'checkbox', title: t('widget.setting.perDevice'), default: false },
    ];
    case 'chart': return [
      { id: 'values', type: 'values', title: t('widget.setting.values'), none: t('widget.setting.noValues') },
      { id: 'period', type: 'dropdown', title: t('widget.setting.period'), default: 'last24Hours', values: CHART_PERIODS.map((id) => ({ id, title: t(PERIOD_NAME[id]) })) },
      { id: 'form', type: 'dropdown', title: t('widget.setting.form'), default: 'apart', values: [{ id: 'apart', title: t('widget.form.apart') }, { id: 'together', title: t('widget.form.together') }] },
      { id: 'taller', type: 'checkbox', title: t('widget.setting.taller'), default: false },
    ];
    case 'care': return [
      { id: 'below', type: 'dropdown', title: t('widget.setting.below'), default: String(CARE_BELOW_DEFAULT), values: CARE_BELOW.map((n) => ({ id: String(n), title: t('widget.setting.percent', { n }) })) },
      { id: 'unresponsive', type: 'checkbox', title: t('widget.setting.unresponsive'), default: true },
      { id: 'skip', type: 'anyDevices', title: t('widget.setting.skip') },
    ];
    case 'list': return [
      { id: 'title', type: 'text', title: t('list.setting.name'), default: '' },
      { id: 'store', type: 'store', title: t('list.setting.which') },
      { id: 'storeAway', type: 'storeAway', title: t('list.setting.away'), help: t('list.setting.awayHelp') },
    ];
    default: return [];
  }
}


/**
 * Whether a setting is only changed at home, on a page paired from outside: whom a Who's home shows goes out through the
 * door, and a Logic that changes variables lets every tablet at home change them. Turning changing off may.
 */
export function setAtHome(spec: WidgetTileSpec, settingId: string): boolean {
  if (spec.widget === 'people') return settingId === 'who';
  if (spec.widget !== 'logic') return false;
  const changing = spec.settings['adjust'] === true;
  return settingId === 'variables' ? changing : settingId === 'adjust' && !changing;
}

/** Whether a widget is only put on a dashboard at home, on a page paired from outside. */
export const placedAtHome = (widget: string): boolean => widget === 'people';

/** What a placed widget has for one setting: its own value, or the default. */
export function settingValue(spec: WidgetTileSpec, def: SettingDef): WidgetSettingValue {
  return Object.hasOwn(spec.settings, def.id) ? spec.settings[def.id]! : def.default ?? null;
}

/** Whether a widget wants its settings before it is any use: everything but those that show what there is by themselves, and a widget of an app. */
export const wantsSettings = (widget: string): boolean => !['clock', 'weather', 'energy', 'calendar', 'care', 'people', 'timeline'].includes(widget) && !widget.startsWith('app:');

/**
 * The settings of an own widget as its file describes them, in the language of the app. What the file calls `devices` is
 * `someDevices` here, as `devices` is the list of the widget Group.
 */
export function ownSettings(widget: WidgetFile, language: string): SettingDef[] {
  const mayAway = permissionsOf(widget).has('storage-away');
  return widget.settings.flatMap((setting): SettingDef[] => [{
    id: setting.id, type: setting.type === 'devices' ? 'someDevices' : setting.type, title: widgetText(setting.title, language),
    ...(setting.default === undefined ? {} : { default: setting.default }),
    ...(setting.values ? { values: setting.values.map((value) => ({ id: value.id, title: widgetText(value.title, language) })) } : {}),
    ...(setting.min === undefined ? {} : { min: setting.min }),
    ...(setting.max === undefined ? {} : setting.type === 'devices' ? { most: setting.max } : { max: setting.max }),
    ...(setting.device === undefined ? {} : { device: setting.device }),
    ...(setting.kind === undefined ? {} : { kind: setting.kind }),
    ...(setting.zone === undefined ? {} : { zone: setting.zone }),
    ...(setting.file === undefined ? {} : { file: setting.file }),
    // what the dashboard asks about a store itself: it has the words for it
  }, ...(setting.type === 'store' && mayAway ? [{ id: 'storeAway', type: 'storeAway' as const, title: '' }] : [])]);
}

/** The settings of a widget of an app that the dashboard can show, and its devices; others are left to the app's defaults. */
export function appSettings(row: AppWidgetRow, language: string, devicesTitle: string): SettingDef[] {
  const kept = (row.settings ?? []).flatMap((setting): SettingDef[] => {
    if (!['text', 'textarea', 'number', 'checkbox', 'dropdown', 'autocomplete'].includes(setting.type)) return [];
    return [{
      id: setting.id, type: setting.type as SettingType, title: widgetText(setting.title, language) || setting.id,
      ...(setting.value === undefined ? {} : { default: setting.value }),
      ...(setting.values ? { values: setting.values.map((value) => ({ id: value.id, title: widgetText(value.title, language) || value.id })) } : {}),
    }];
  });
  return row.devices ? [...kept, { id: APP_DEVICES, type: row.devices.singular ? 'device' : 'anyDevices', title: devicesTitle }] : kept;
}
