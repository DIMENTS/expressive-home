import { isDeviceTile, type TileSpec } from '../dashboard/types';
import type { Capability, CapabilityValue, Device } from '../homey/types';
import { formatValue } from '../i18n/format';
import type { Translate } from '../i18n/index';
import { ALARM_DANGER } from '../recognition/table';
import { canTemplate, type TemplateKind } from '../templates/types';
import { tileView, type TileView } from '../ui/model/tile-view';

// What a widget that draws a tile hears: of that tile and its device only, in the words and numbers of the dashboard. It never
// hears whether there is an alarm: the dashboard shows that itself, on its own tile.

/** `text`: as it stands on a tile, `unit` apart; `value`: as the hub gives it. */
export interface TileNewsValue { title: string; type: string; value: CapabilityValue; text: string; unit: string; min?: number; max?: number; step?: number }
/**
 * `text`: the line with the state; `value`: the large value of a sensor or a tank; `level`: 0 to 100, of a slider or a tank.
 * `device`: null for a button that starts a flow. `size`: columns and rows, and the pixels of the frame; `taken`: what of
 * that the dashboard needs for itself.
 */
export interface TileNews {
  kind: TemplateKind; name: string; icon: string; state: 'on' | 'off' | 'neutral'; text: string;
  value: { text: string; unit: string; number: number | null } | null; level: number | null;
  device: { name: string; class: string; capabilities: Record<string, TileNewsValue> } | null;
  size: { cols: number; rows: number; width: number; height: number; wide: boolean };
  taken: readonly { x: number; y: number; width: number; height: number }[];
}

const MAX_VALUES = 60;
const MAX_TEXT = 200;

/** A text that is too long gets a sign at its end, and never half a letter. */
const short = (text: string): string => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1).replace(/[\ud800-\udbff]$/, '')}…` : text);

/** An alarm that is danger, also when it is off: that there is none is news of it as well. */
const isAlarm = (cap: Capability): boolean => ALARM_DANGER.includes(cap.baseId);

function valueOf(cap: Capability, t: Translate): TileNewsValue {
  const { title, type, value, min, max, step } = cap;
  const { text, unit } = formatValue(cap, 'tile', t);
  return {
    title: short(title), type, value: typeof value === 'string' ? short(value) : value, text: short(text), unit: short(unit),
    ...(min === null ? {} : { min }), ...(max === null ? {} : { max }), ...(step === null ? {} : { step }),
  };
}

function deviceOf(device: Device, t: Translate): TileNews['device'] {
  const values = device.capabilityOrder.flatMap((id) => { const cap = device.capabilities[id]; return cap && !isAlarm(cap) ? [cap] : []; });
  return { name: short(device.name), class: short(device.deviceClass), capabilities: Object.fromEntries(values.slice(0, MAX_VALUES).map((cap) => [cap.id, valueOf(cap, t)])) };
}

/**
 * The news for the widget on a tile. `view`: what the dashboard shows there, with the limits of the owner. The same tile gives
 * the same news, key for key, so there is only something to send when it differs. Null in alarm, and when the device does not
 * answer or is gone: then the dashboard draws the tile itself, and the widget hears nothing.
 */
export function tileNews(from: { spec: TileSpec; device: Device | undefined; view: TileView; t: Translate; size: TileNews['size']; taken: TileNews['taken'] }): TileNews | null {
  const { spec, device, view, t, size, taken } = from;
  if (!canTemplate(spec) || (isDeviceTile(spec) && !device)) return null;
  // a limit is of the owner and not of the device
  const state = view.state === 'warn' && isDeviceTile(spec) ? tileView(spec, device, t).state : view.state;
  if (state !== 'on' && state !== 'off' && state !== 'neutral') return null;

  const one = device && 'capabilityId' in spec && spec.capabilityId !== null ? device.capabilities[spec.capabilityId] : undefined;
  const silent = one !== undefined && isAlarm(one);
  // where there is nothing else to say the dashboard says there that a battery is almost empty
  const text = silent || (view.warn && view.stateText === t('tile.lowBattery')) ? '' : view.stateText;
  const number = spec.kind === 'sensor' ? one?.value : view.level;
  return {
    kind: spec.kind as TemplateKind, name: short(view.name), icon: view.icon, state, text: short(text),
    value: view.value && !silent ? { text: short(view.value.text), unit: short(view.value.unit), number: typeof number === 'number' && Number.isFinite(number) ? number : null } : null,
    level: view.level, device: device && isDeviceTile(spec) ? deviceOf(device, t) : null, size, taken,
  };
}
