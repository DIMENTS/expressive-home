import type { WidgetTileSpec } from '../../dashboard/types';
import type { CalendarShow } from './calendar-face';

/** What a calendar widget was set to show: one calendar or all of them, the place, or only that one is busy. */
export function calendarShow(spec: WidgetTileSpec): CalendarShow {
  const one = spec.settings['calendar'];
  return {
    calendars: typeof one === 'string' && one !== '' ? [one] : [],
    location: spec.settings['location'] === true,
    busy: spec.settings['busy'] === true,
  };
}
