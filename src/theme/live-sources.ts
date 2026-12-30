import { weatherAge, type Weather, type WeatherIcon } from '../widgets/weather';
import type { LIVE_MOMENTS } from './live-file';

// What the season, the weather and a number give to a colour that follows them. The clock comes from outside, and so does
// everything that is known of the house.

/** Between two moments: `share` from 0, all `from`, to 1. A whole moment is from and to the same. */
export interface Blend { from: string; to: string; share: number }

type Season = (typeof LIVE_MOMENTS.season)[number];
type Kind = (typeof LIVE_MOMENTS.weather)[number];

const whole = (moment: string): Blend => ({ from: moment, to: moment, share: 0 });

/** The months, from 0, on whose first day a season begins, in the northern half of the world. */
const BEGINS: readonly (readonly [month: number, season: Season])[] = [[2, 'spring'], [5, 'summer'], [8, 'autumn'], [11, 'winter']];
/** From so many days before that day until as many after it the one season becomes the other. */
const DAYS = 7;
const OTHER_HALF: Readonly<Record<Season, Season>> = { spring: 'autumn', summer: 'winter', autumn: 'spring', winter: 'summer' };

/** The season by the date of this device; `south`: in the southern half of the world. */
export function seasonAt(now: Date, south: boolean): Blend {
  const here = (season: Season): Season => (south ? OTHER_HALF[season] : season);
  const [year, time] = [now.getFullYear(), now.getTime()];
  let season: Season = 'winter';
  for (const [month, next] of BEGINS) {
    const [start, end] = [new Date(year, month, 1 - DAYS).getTime(), new Date(year, month, 1 + DAYS).getTime()];
    if (time <= start) break;
    if (time < end) return { from: here(season), to: here(next), share: (time - start) / (end - start) };
    season = next;
  }
  return whole(here(season));
}

const KINDS: Readonly<Record<WeatherIcon, Kind>> = {
  sunny: 'sun', clear_night: 'sun', partly_cloudy_day: 'partly', partly_cloudy_night: 'partly', cloud: 'cloud', rainy: 'rain', weather_snowy: 'snow', thunderstorm: 'storm', foggy: 'fog',
};

/** The weather of now; null when it is not known, too old, or of a kind the dashboard does not know. */
export const weatherAt = (weather: Weather | null, now: number): Blend | null =>
  (!weather || !weather.known || weatherAge(weather, now) === 'gone' ? null : whole(KINDS[weather.icon]));

/** Where a number lies between two limits: 0 up to the first, 1 from the second on; the first may be the higher one. Null when it is no number. */
export function shareOf(value: number | null, from: number, to: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (from === to) return value < from ? 0 : 1;
  return Math.min(1, Math.max(0, (value - from) / (to - from)));
}
