import type { BuiltInWidget } from '../../widgets/catalog';

/** How much of a widget own CSS can draw: all of it, or only what lies behind it and its head. */
export type WidgetFreedom = 'whole' | 'behind';

/** `whole` is only for a widget that shows something. One with a control has to stay to be used, and one with a picture of its own to be read. */
export const WIDGET_FREEDOMS: Readonly<Record<BuiltInWidget['id'], WidgetFreedom>> = {
  clock: 'whole', note: 'whole', gauge: 'whole', countdown: 'whole', board: 'whole', group: 'whole',
  weather: 'whole', energy: 'whole', calendar: 'whole', care: 'whole', people: 'whole', timeline: 'whole',
  chart: 'behind', mood: 'behind', logic: 'behind', list: 'behind',
};

/** Of a widget as a tile names it. An own widget, one of an app and one that nobody knows here draw their inside themselves. */
export const widgetFreedom = (ref: string): WidgetFreedom => (Object.hasOwn(WIDGET_FREEDOMS, ref) ? WIDGET_FREEDOMS[ref as BuiltInWidget['id']] : 'behind');
