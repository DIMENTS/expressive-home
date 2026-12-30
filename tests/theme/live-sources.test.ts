import { afterEach, expect, test, vi } from 'vitest';
import { LIVE_MOMENTS } from '../../src/theme/live-file';
import { seasonAt, shareOf, weatherAt, type Blend } from '../../src/theme/live-sources';
import { WEATHER_AGE, readWeather, type Weather, type WeatherIcon } from '../../src/widgets/weather';

afterEach(() => { vi.unstubAllEnvs(); });

const HOUR = 3_600_000;
const day = (month: number, date: number, hour = 0, year = 2027): Date => new Date(year, month - 1, date, hour);
const whole = (moment: string): Blend => ({ from: moment, to: moment, share: 0 });

test('in the middle of a season it is all that season, also around the new year and on the 29th of February', () => {
  for (const [month, date, season] of [[4, 15, 'spring'], [7, 15, 'summer'], [10, 15, 'autumn'], [1, 15, 'winter'], [12, 31, 'winter'], [1, 1, 'winter'], [12, 8, 'winter'], [2, 21, 'winter'], [3, 8, 'spring'], [11, 23, 'autumn']] as const) {
    expect(seasonAt(day(month, date, 12), false), `${month}-${date}`).toEqual(whole(season));
  }
  const leap = seasonAt(day(2, 29, 0, 2028), false);
  expect(leap).toMatchObject({ from: 'winter', to: 'spring' });
  expect(leap.share).toBeCloseTo(6 / 14, 10);
});

test('from a week before the first day of a season to a week after it the one becomes the other, evenly', () => {
  for (const [month, from, to] of [[3, 'winter', 'spring'], [6, 'spring', 'summer'], [9, 'summer', 'autumn'], [12, 'autumn', 'winter']] as const) {
    const at = (hours: number): Blend => seasonAt(new Date(2027, month - 1, -6, hours), false);
    expect(at(-1)).toEqual(whole(from));
    expect(at(0)).toEqual(whole(from));
    expect(at(14 * 24)).toEqual(whole(to));
    for (let hours = 1; hours < 14 * 24; hours += 1) {
      expect(at(hours)).toMatchObject({ from, to });
      expect(at(hours).share).toBeCloseTo(hours / (14 * 24), 10);
    }
    expect(seasonAt(day(month, 1), false).share).toBeCloseTo(0.5, 10);
  }
});

test('in the southern half of the world it is the other way around', () => {
  expect(seasonAt(day(1, 15), true)).toEqual(whole('summer'));
  expect(seasonAt(day(7, 15), true)).toEqual(whole('winter'));
  expect(seasonAt(day(3, 1), true)).toMatchObject({ from: 'summer', to: 'autumn' });
  expect(seasonAt(day(9, 1), true)).toMatchObject({ from: 'winter', to: 'spring' });
});

test('the clocks going forward or back make no jump', () => {
  // there they go forward early in September, within the two weeks around the first
  vi.stubEnv('TZ', 'America/Santiago');
  const start = new Date(2027, 7, 25).getTime();
  const end = new Date(2027, 8, 8).getTime();
  expect((end - start) / HOUR).toBe(14 * 24 - 1);
  const shares = Array.from({ length: 14 * 24 - 2 }, (_, i) => seasonAt(new Date(start + (i + 1) * HOUR), true).share);
  const steps = shares.slice(1).map((share, i) => share - shares[i]!);
  expect(Math.max(...steps) - Math.min(...steps)).toBeLessThan(1e-9);
  expect([shares[0]! > 0, shares.at(-1)! < 1]).toEqual([true, true]);
});

const NOW = new Date(2026, 10, 26, 12).getTime();
const weather = (iconId: string, at = NOW): Weather => readWeather({ when: new Date(at).toISOString(), iconId, temperature: 7 })!;

test('the weather is one of seven, by day and by night the same', () => {
  const icons: Record<WeatherIcon, [icon: string, moment: string]> = {
    sunny: ['clear_day', 'sun'], clear_night: ['clear_night', 'sun'], partly_cloudy_day: ['clouds_light_day', 'partly'], partly_cloudy_night: ['clouds_light_night', 'partly'],
    cloud: ['clouds_heavy_day', 'cloud'], rainy: ['rain_heavy_night', 'rain'], weather_snowy: ['snow_day', 'snow'], thunderstorm: ['thunderstorm_day', 'storm'], foggy: ['fog', 'fog'],
  };
  for (const [icon, [iconId, moment]] of Object.entries(icons)) {
    expect(weather(iconId).icon).toBe(icon);
    expect(weatherAt(weather(iconId), NOW), icon).toEqual(whole(moment));
  }
  expect([...new Set(Object.values(icons).map(([, moment]) => moment))].sort()).toEqual([...LIVE_MOMENTS.weather].sort());
});

test('weather nobody knows, or of too long ago, is none', () => {
  expect([weatherAt(null, NOW), weatherAt(weather('tornado'), NOW), weatherAt({ ...weather('fog'), at: null }, NOW)]).toEqual([null, null, null]);
  expect(weatherAt(weather('fog', NOW - WEATHER_AGE.goneMs + 1), NOW)).toEqual(whole('fog'));
  expect(weatherAt(weather('fog', NOW - WEATHER_AGE.goneMs), NOW)).toBeNull();
});

test('the seasons are those a theme has a colour for', () => {
  const seen = Array.from({ length: 12 }, (_, i) => seasonAt(day(i + 1, 15), false).from);
  expect([...new Set(seen)].sort()).toEqual([...LIVE_MOMENTS.season].sort());
});

test('a number between two limits is a share: none below the first, all above the second', () => {
  expect([-10, 5, 10, 15, 25, 100].map((value) => shareOf(value, 5, 25))).toEqual([0, 0, 0.25, 0.5, 1, 1]);
  expect([-2000, -500, 1000, 4000].map((value) => shareOf(value, -2000, 1000))).toEqual([0, 0.5, 1, 1]);
  // the higher limit first
  expect([30, 25, 20, 15, 5, -10].map((value) => shareOf(value, 25, 5))).toEqual([0, 0, 0.25, 0.5, 1, 1]);
  for (const nothing of [null, NaN, Infinity, 'warm', '12', undefined, true]) expect(shareOf(nothing as number | null, 0, 25), String(nothing)).toBeNull();
  // limits that are the same leave nothing in between
  expect([4, 5, 6].map((value) => shareOf(value, 5, 5))).toEqual([0, 1, 1]);
});
