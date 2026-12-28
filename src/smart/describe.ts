import type { ShowRule } from '../dashboard/types';
import type { Capability } from '../homey/types';
import { formatValue, inPercent, joinValue } from '../i18n/format';
import type { Translate } from '../i18n';
import { valueRef } from '../layout/types';
import type { Devices } from './rules';

/** A limit or condition number with the unit of its value, as the dashboard shows it. */
/** A number as numbers are written here, without a unit: "12,5", "1.000". */
export function plainNumber(value: number, t: Translate): string {
  return new Intl.NumberFormat(t.locale, { maximumFractionDigits: 2 }).format(value);
}

export function limitText(cap: Capability | undefined, value: number, t: Translate): string {
  if (!cap) return plainNumber(value, t);
  return joinValue(formatValue({ ...cap, type: 'number', value: inPercent(cap) ? value / 100 : value }, 'full', t));
}

/**
 * A condition in a few words, as in "Nu verborgen · alleen als aan": a value of the tile's own device by its name alone,
 * of another device with the device in front of it, and of a gone one by the names that were kept.
 */
export function ruleText(rule: ShowRule, t: Translate, devices: Devices, names: Readonly<Record<string, string>>, ownDeviceId: string | null): string {
  if ('self' in rule) return t(rule.self === 'alarm' ? 'smart.only.alarm' : 'smart.only.active');
  const { deviceId, capabilityId } = rule.value;
  const device = Object.hasOwn(devices, deviceId) ? devices[deviceId] : undefined;
  const cap = device && Object.hasOwn(device.capabilities, capabilityId) ? device.capabilities[capabilityId] : undefined;
  const title = cap?.title ?? names[valueRef(deviceId, capabilityId)] ?? capabilityId;
  const who = device ? device.name : t('smart.gone', { name: names[deviceId] ?? deviceId });
  const what = device && deviceId === ownDeviceId ? title : t('tile.join', { a: who, b: title });
  if ('is' in rule) {
    const state = cap ? joinValue(formatValue({ ...cap, type: 'boolean', value: rule.is }, 'full', t)) : t(rule.is ? 'value.yes' : 'value.no');
    return t('smart.only.is', { what, state });
  }
  if ('oneOf' in rule) {
    const choices = rule.oneOf.map((id) => cap?.options.find((option) => option.id === id)?.title ?? id).reduce((a, b) => t('smart.or', { a, b }));
    return t('smart.only.oneOf', { what, choices });
  }
  const { above, below } = rule;
  if (above !== undefined && below !== undefined) return t('smart.only.between', { what, from: limitText(cap, above, t), to: limitText(cap, below, t) });
  return above !== undefined ? t('smart.only.above', { what, limit: limitText(cap, above, t) }) : t('smart.only.below', { what, limit: limitText(cap, below ?? 0, t) });
}
