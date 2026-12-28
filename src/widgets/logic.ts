// The variables of Logic on a hub: yes/no, a number or text.

import type { WidgetSettingValue } from '../dashboard/types';
import type { Translate } from '../i18n/index';
import { cleanName } from '../layout/refs';
import { groupIds } from './more';
import { itemsOf, rawId, rawText } from './raw';
import type { SettingDef } from './settings';

export type VariableType = 'boolean' | 'number' | 'string';

export interface Variable {
  id: string;
  name: string;
  type: VariableType;
  /** Of its own kind; null when the hub gave something else. */
  value: boolean | number | string | null;
}

/** The longest text of a variable that is kept. */
const TEXT_MAX = 500;
const TYPES: readonly string[] = ['boolean', 'number', 'string'];

const valueOf = (type: VariableType, raw: unknown): Variable['value'] => {
  if (type === 'boolean') return typeof raw === 'boolean' ? raw : null;
  if (type === 'number') return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
  return rawText(raw, TEXT_MAX);
};

/** The variables as the hub (`GET /api/manager/logic/variable`) or the app on it gives them; one of an unknown kind is left out. */
export function variablesFrom(raw: unknown): Variable[] {
  return itemsOf(raw).flatMap((item): Variable[] => {
    const id = rawId(item['id']);
    const type = item['type'];
    if (id === null || typeof type !== 'string' || !TYPES.includes(type)) return [];
    const name = cleanName(typeof item['name'] === 'string' ? item['name'] : null) ?? '';
    return [{ id, name, type: type as VariableType, value: valueOf(type as VariableType, item['value']) }];
  });
}

/**
 * The value that may go to the hub for a variable: one of its own kind, so yes/no for yes/no and a finite number for a
 * number. Text is never changed from the dashboard; null is: nothing goes.
 */
export function variableChange(variable: Variable, value: unknown): boolean | number | null {
  if (variable.type === 'boolean') return typeof value === 'boolean' ? value : null;
  if (variable.type === 'number') return typeof value === 'number' && Number.isFinite(value) ? value : null;
  return null;
}

/** Whether a number as typed could mean thousands: a point or comma after one to three digits, before exactly three. */
export const groupedLike = (typed: string): boolean => /^[+-]?[1-9]\d{0,2}[.,]\d{3}$/.test(typed.trim());

/** A number as typed: with a comma or a point before the decimals, and a sign; null for anything else. */
export function numberFrom(typed: string): number | null {
  const plain = typed.trim();
  if (!/^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(plain)) return null;
  const value = Number(plain.replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

/** How much one step changes a number: 1 for a whole one, 0.1 for one with decimals. */
export const variableStep = (value: number): number => (Number.isInteger(value) ? 1 : 0.1);

/** A number one step up (1) or down (-1), without the tail a sum of decimals leaves behind. */
export function stepVariable(value: number, direction: 1 | -1): number {
  return Math.round((value + direction * variableStep(value)) * 1e9) / 1e9;
}

/** A variable as it is shown: yes or no, a number with at most two decimals in the language of the page, text as it is. */
export function variableText(variable: Variable, t: Translate): string {
  const { value } = variable;
  if (value === null) return '–';
  if (typeof value === 'boolean') return t(value ? 'logicWidget.yes' : 'logicWidget.no');
  if (typeof value === 'number') return new Intl.NumberFormat(t.locale, { maximumFractionDigits: 2 }).format(value);
  return value;
}

/** The name of a variable, or what one without a name is called. */
export const variableName = (variable: Variable, t: Translate): string => variable.name || t('logicWidget.unnamed');

/** The variables a widget shows: those chosen, in the order they were chosen; one that is gone is left out. */
export function shownVariables(variables: readonly Variable[], settings: Readonly<Record<string, WidgetSettingValue>>): Variable[] {
  return groupIds(settings['variables']).flatMap((id) => variables.filter((variable) => variable.id === id));
}

/** The settings of a Logic widget: the variables of the hub to tick, by name, and whether they can be changed on the dashboard. */
export function logicSettings(variables: readonly Variable[], t: Translate): SettingDef[] {
  const values = variables.map((variable) => ({ id: variable.id, title: variableName(variable, t) }))
    .sort((a, b) => a.title.localeCompare(b.title, t.locale));
  return [
    { id: 'variables', type: 'pick', title: t('widget.setting.variables'), none: t('logicWidget.none'), values },
    { id: 'adjust', type: 'checkbox', title: t('widget.setting.adjust'), default: false, help: t('logicWidget.adjustHelp') },
  ];
}
