import { expect, test } from 'vitest';
import { mockWeather } from '../../src/mock/weather-energy';
import { NO_SKY, skyAt, skyTurn, type SkyMemory, type SkyStand } from '../../src/theme/sky';
import { SUN_KEPT_MS, keptSunOf, sunDark } from '../../src/theme/sun';
import { readWeather, type Weather } from '../../src/widgets/weather';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const MIDNIGHT = new Date(2026, 10, 26).getTime();
/** A moment of that day, as the clock shows it. */
const at = (clock: string): number => {
  const [hours, minutes] = clock.split(':').map(Number);
  return MIDNIGHT + hours! * HOUR + minutes! * MINUTE;
};

type Side = 'day' | 'night' | '';
const icon = (side: Side): string => (side === '' ? 'fog' : `clouds_heavy_${side}`);

/** What the hub says at that moment: the icon of now, and an icon for every hour from the running one. */
function weather(clock: string, now: Side, hours: Side[] = []): Weather {
  const hour = Math.floor(at(clock) / HOUR) * HOUR;
  return readWeather({
    when: new Date(at(clock)).toISOString(), iconId: icon(now), temperature: 7, forecast: [],
    forecastHourly: hours.map((side, i) => ({ iconId: icon(side), temperature: 7, time: (hour + i * HOUR) / 1000 })),
  })!;
}

/** What the hub says when it is day from the first hour to the last, and night outside them. */
const sunFrom = (clock: string, first: number, last: number, count = 5): Weather => {
  const hour = Math.floor((at(clock) - MIDNIGHT) / HOUR);
  const side = (of: number): Side => (of % 24 >= first && of % 24 <= last ? 'day' : 'night');
  return weather(clock, side(hour), Array.from({ length: count }, (_, i) => side(hour + i)));
};

const words = ({ from, to, share }: SkyStand): string => (share === 0 ? from : `${from} ${Math.round(share * 9)}/9 ${to}`);
/** How far a stand is on its way, from 0 to 18, so that two can be compared. */
const far = ({ from, to, share }: SkyStand): number => {
  const order: Record<string, number> = { night: 0, morning: 9, evening: 9, day: 18 };
  return Math.round(order[from]! + (order[to]! - order[from]!) * share);
};

/** A page that is open from the first moment on and hears the weather each time. */
function page(): { see(clock: string, heard: Weather | null, kept?: boolean | null): string; far(): number; memory(): SkyMemory } {
  let memory: SkyMemory = NO_SKY;
  let last: SkyStand | null = null;
  return {
    see(clock, heard, kept = null) {
      ({ stand: last, memory } = skyAt(heard, kept, at(clock), memory));
      return last ? words(last) : 'none';
    },
    far: () => far(last!),
    memory: () => memory,
  };
}

/** The clock from one moment to another, by so many minutes. */
const every = (minutes: number, from: string, to: string): string[] => {
  const clocks: string[] = [];
  for (let now = at(from); now <= at(to); now += minutes * MINUTE) {
    const past = (now - MIDNIGHT) / MINUTE;
    clocks.push(`${String(Math.floor(past / 60)).padStart(2, '0')}:${String(past % 60).padStart(2, '0')}`);
  }
  return clocks;
};

test('at sunrise the sky goes from night by way of morning to day, in eighteen small steps of five minutes', () => {
  const open = page();
  const seen = every(1, '06:00', '08:59').map((clock) => [clock, open.see(clock, sunFrom(clock, 8, 17))] as const);
  const stand = new Map(seen);
  expect([stand.get('06:00'), stand.get('06:49'), stand.get('06:50'), stand.get('07:25'), stand.get('07:30'), stand.get('07:35'), stand.get('08:14'), stand.get('08:15'), stand.get('08:59')])
    .toEqual(['night', 'night', 'night 1/9 morning', 'night 8/9 morning', 'morning', 'morning 1/9 day', 'morning 8/9 day', 'day', 'day']);
  // each step is one ninth, five minutes after the one before
  const changes = seen.filter(([, words], i) => i > 0 && words !== seen[i - 1]![1]).map(([clock]) => clock);
  expect(changes).toEqual(every(5, '06:50', '08:15'));
  expect(changes).toHaveLength(18);
});

test('at sunset the same, by way of evening', () => {
  const open = page();
  const stand = new Map(every(5, '16:00', '19:00').map((clock) => [clock, open.see(clock, sunFrom(clock, 8, 17))]));
  expect([stand.get('16:45'), stand.get('16:50'), stand.get('17:30'), stand.get('17:35'), stand.get('18:10'), stand.get('18:15'), stand.get('19:00')])
    .toEqual(['day', 'day 1/9 evening', 'evening', 'evening 1/9 night', 'evening 8/9 night', 'night', 'night']);
});

test('the steps of a turn are known beforehand, for who works them out early', () => {
  const open = page();
  open.see('05:10', sunFrom('05:10', 8, 17));
  const { turn } = open.memory();
  expect(turn).toEqual({ at: at('07:30'), to: 'day' });
  const steps = skyTurn(turn!);
  expect(steps).toHaveLength(18);
  expect([steps[0], steps[8], steps[17]].map((step) => [step!.at, words(step!.stand)])).toEqual([[at('06:50'), 'night 1/9 morning'], [at('07:30'), 'morning'], [at('08:15'), 'day']]);
  // they are what the sky really shows then, to the letter
  expect(steps.map((step) => step.stand)).toEqual(every(5, '06:50', '08:15').map((clock) => skyAt(sunFrom(clock, 8, 17), null, at(clock), { ...open.memory(), seen: at(clock) - MINUTE }).stand));
});

test('a turn that is no longer in the weather, because its hour has passed, is finished as it began', () => {
  const open = page();
  open.see('07:55', sunFrom('07:55', 8, 17));
  // from eight on the list begins with an hour of day
  expect(open.see('08:05', sunFrom('08:05', 8, 17))).toBe('morning 7/9 day');
  expect(open.see('08:10', sunFrom('08:10', 8, 17))).toBe('morning 8/9 day');
  expect(open.see('08:15', sunFrom('08:15', 8, 17))).toBe('day');
});

test('a page that opens at five past eight shows the day at once', () => {
  expect(page().see('08:05', sunFrom('08:05', 8, 17))).toBe('day');
});

test('the icon of now may lag behind the hours for a while: the day that came stays', () => {
  const open = page();
  const late = weather('07:58', 'night', ['night', 'day', 'day', 'day', 'day']);
  open.see('08:10', late);
  expect(every(1, '08:15', '08:30').map((clock) => open.see(clock, late))).toEqual(Array(16).fill('day'));
  expect(open.see('08:31', sunFrom('08:31', 8, 17))).toBe('day');
  // also on a page that opens just then
  expect(page().see('08:20', late)).toBe('day');
});

test('the weather says something else than before: the new turn counts', () => {
  const open = page();
  open.see('05:00', sunFrom('05:00', 8, 17));
  expect(open.memory().turn).toEqual({ at: at('07:30'), to: 'day' });
  open.see('05:10', sunFrom('05:10', 7, 17));
  expect(open.memory().turn).toEqual({ at: at('06:30'), to: 'day' });
  expect(open.see('06:30', sunFrom('06:30', 7, 17))).toBe('morning');
});

test('a turn that moves on while the sky is changing never makes it jump back: one step at most, five minutes after the last', () => {
  const open = page();
  every(5, '06:30', '07:20').forEach((clock) => open.see(clock, sunFrom(clock, 8, 17)));
  expect(open.far()).toBe(7);
  // an hour later than was said: the sky goes back a step at a time until it meets the new turn, and goes on from there
  const track = every(1, '07:21', '09:15').map((clock) => { open.see(clock, sunFrom(clock, 9, 17)); return open.far(); });
  const steps = track.map((far, i) => far - (track[i - 1] ?? 7));
  expect(Math.min(...steps)).toBe(-1);
  expect(Math.max(...steps)).toBe(1);
  const back = steps.flatMap((step, i) => (step === -1 ? [i] : []));
  expect(back.slice(1).every((i, n) => i - back[n]! >= 5)).toBe(true);
  expect(track.at(-1)).toBe(18);
  // from where they met it is the new turn itself
  expect(track[every(1, '07:21', '09:15').indexOf('08:30')]).toBe(9);
});

test('a turn that does not come after all is taken back in the same way', () => {
  const open = page();
  every(5, '06:30', '07:00').forEach((clock) => open.see(clock, sunFrom(clock, 8, 17)));
  expect(open.far()).toBe(3);
  const night = (clock: string): Weather => weather(clock, 'night', ['night', 'night', 'night', 'night', 'night']);
  expect(every(5, '07:05', '07:25').map((clock) => { open.see(clock, night(clock)); return open.far(); })).toEqual([2, 1, 0, 0, 0]);
  expect(open.memory()).toMatchObject({ day: false, turn: null });
});

test('hours that change their mind while the icon of now does not still take the sky back step by step, and forward again', () => {
  const open = page();
  every(5, '06:30', '07:00').forEach((clock) => open.see(clock, sunFrom(clock, 8, 17)));
  const track = every(5, '07:05', '07:55').map((clock) => { open.see(clock, weather(clock, 'day', ['day', 'night', 'night', 'night', 'night'])); return open.far(); });
  const steps = track.map((far, i) => Math.abs(far - (track[i - 1] ?? 3)));
  expect(Math.max(...steps)).toBe(1);
});

test('without day or night per hour the icon of now counts, and the change begins when that turns', () => {
  for (const hours of [[], ['', '', '', '', ''], ['', '', 'day']] as Side[][]) {
    const open = page();
    expect(open.see('07:00', weather('07:00', 'night', hours))).toBe('night');
    expect(open.see('07:40', weather('07:40', 'day', hours))).toBe('night');
    expect(open.see('07:44', weather('07:44', 'day', hours))).toBe('night');
    expect(open.see('07:45', weather('07:45', 'day', hours))).toBe('night 1/9 morning');
    expect(open.see('08:25', weather('08:25', 'day', hours))).toBe('morning');
    expect(open.see('09:09', weather('09:09', 'day', hours))).toBe('morning 8/9 day');
    expect(open.see('09:10', weather('09:10', 'day', hours))).toBe('day');
    expect(open.see('09:59', weather('09:59', 'day', hours))).toBe('day');
  }
});

test('hours that only repeat the word of now say nothing beforehand, and the change begins when that turns', () => {
  const open = page();
  const copied = (clock: string, side: Side): Weather => weather(clock, side, [side, side, side, side, side]);
  expect(open.see('17:10', copied('17:10', 'day'))).toBe('day');
  expect(open.see('17:20', copied('17:20', 'night'))).toBe('day');
  expect(open.see('17:30', copied('17:30', 'night'))).toBe('day 2/9 evening');
  expect(every(10, '17:40', '18:50').map((clock) => open.see(clock, copied(clock, 'night'))).at(-1)).toBe('night');
});

test('hours that say day at night are not believed: the icon of now is', () => {
  const open = page();
  const wrong = (clock: string, side: Side): Weather => weather(clock, side, ['day', 'day', 'day', 'day', 'day']);
  expect(open.see('17:10', wrong('17:10', 'day'))).toBe('day');
  every(5, '17:20', '18:50').forEach((clock) => open.see(clock, wrong(clock, 'night')));
  expect(open.see('18:55', wrong('18:55', 'night'))).toBe('night');
  expect(every(10, '19:00', '23:00').map((clock) => open.see(clock, wrong(clock, 'night'))).every((stand) => stand === 'night')).toBe(true);
  expect(page().see('23:00', wrong('23:00', 'night'))).toBe('night');
});

test('an hour whose icon does not say it is passed over: the turn is halfway between the ones that do', () => {
  const open = page();
  open.see('05:30', weather('05:30', 'night', ['night', 'night', '', 'day', 'day']));
  expect(open.memory().turn).toEqual({ at: at('07:00'), to: 'day' });
});

test('with an icon of now that says neither, the hours tell it, also long after a turn: what was kept before it begins no turn', () => {
  // an icon of now that says neither from so late on, and what was kept until then
  for (const [from, to, silent, kept, before, after] of [['14:00', '23:55', '15:00', false, 'day', 'night'], ['04:00', '16:00', '05:00', true, 'night', 'day']] as const) {
    const open = page();
    const track = every(5, from, to).map((clock) => {
      const heard = sunFrom(clock, 8, 17);
      const said = at(clock) < at(silent);
      return open.see(clock, said ? heard : { ...heard, daylight: null }, said ? null : kept);
    });
    const changes = track.filter((stand, i) => stand !== track[i - 1]);
    expect(changes, `${before} to ${after}`).toHaveLength(1 + 18);
    expect([changes[0], changes.at(-1)]).toEqual([before, after]);
  }
});

test('a page that opens with an icon of now that says neither goes by the running hour, and by what was kept when that says neither too', () => {
  const evening = weather('19:10', '', ['night', 'night', 'night']);
  expect(page().see('19:10', evening, false)).toBe('night');
  expect(page().see('19:10', weather('19:10', '', ['', 'night', 'night']), true)).toBe('night');
  // hours that begin to say it later on tell nothing of now
  const open = page();
  expect(every(10, '13:00', '15:50').map((clock) => open.see(clock, weather(clock, '', ['', '', '', '', '', 'night', 'night']), false)).every((stand) => stand === 'day')).toBe(true);
});

test('without a word of the icon of now or the hours the sky stays what it had become', () => {
  const open = page();
  every(5, '16:30', '17:40').forEach((clock) => open.see(clock, sunFrom(clock, 8, 17)));
  // the day was kept before the turn
  const track = every(5, '17:45', '22:00').map((clock) => open.see(clock, weather(clock, '', ['', '', '', '', '']), false));
  expect(track.slice(0, 7)).toEqual(['evening 3/9 night', 'evening 4/9 night', 'evening 5/9 night', 'evening 6/9 night', 'evening 7/9 night', 'evening 8/9 night', 'night']);
  expect(new Set(track.slice(6))).toEqual(new Set(['night']));
});

test('a page that was out of sight while a turn ended shows what it became, and does not begin it once more', () => {
  const open = page();
  every(5, '16:30', '18:10').forEach((clock) => open.see(clock, sunFrom(clock, 8, 17)));
  expect(open.far()).toBe(1);
  expect(every(5, '19:05', '21:00').map((clock) => open.see(clock, sunFrom(clock, 8, 17))).every((stand) => stand === 'night')).toBe(true);
  expect(open.memory()).toMatchObject({ day: false, turn: null });
});

test('weather of more than an hour and a half ago tells only day or night, as it was kept; without that nothing', () => {
  const open = page();
  const old = sunFrom('07:00', 8, 17);
  expect(open.see('08:00', old, true)).toBe('morning 6/9 day');
  expect(open.see('08:29', old, true)).toBe('day');
  expect(open.see('08:30', old, true)).toBe('night');
  expect(open.memory().turn).toBeNull();
  expect(open.see('08:31', old, false)).toBe('day');
  expect(open.see('08:32', old, null)).toBe('none');
  expect(open.see('08:33', null, true)).toBe('night');
  // weather that is fresh again counts at once, without a morning at that moment
  expect(open.see('08:40', weather('08:40', 'day', ['day', 'day'])), 'fresh again').toBe('day');
});

test('the sky is there exactly as long as light and dark with the sun', () => {
  const heardAt = at('00:10');
  const icons = { night: sunFrom('00:10', 8, 17), day: weather('00:10', 'day', ['day', 'day', 'day', 'day', 'day']), unsaid: weather('00:10', '') };
  for (const [name, heard] of Object.entries(icons)) {
    for (const kept of [null, true, false]) {
      let memory: SkyMemory = NO_SKY;
      const store = kept === null ? null : JSON.stringify({ dark: kept, at: heardAt });
      for (let past = 0; past <= SUN_KEPT_MS + HOUR; past += 10 * MINUTE) {
        const now = heardAt + past;
        const keptNow = keptSunOf(store, now);
        const dark = sunDark({ value: heard, at: now, error: null }, now) ?? keptNow;
        const answer = skyAt(heard, keptNow, now, memory);
        memory = answer.memory;
        expect(answer.stand === null, `${name} ${kept} after ${past / MINUTE} minutes`).toBe(dark === null);
        if (answer.stand) expect(words(answer.stand), `${name} ${kept} after ${past / MINUTE} minutes`).toBe(dark ? 'night' : 'day');
      }
    }
  }
});

test('a clock that jumps more than an hour shows the sky of the new moment, and what was going on is gone', () => {
  const say = (side: Side) => (clock: string): Weather => weather(clock, side);
  const open = page();
  open.see('17:10', say('day')('17:10'));
  open.see('17:20', say('night')('17:20'));
  expect(open.see('17:40', say('night')('17:40'))).toBe('day 4/9 evening');
  // within the hour the change goes on; beyond it that is over
  expect(open.see('18:39', say('night')('18:39'))).toBe('evening 6/9 night');
  expect(open.memory().turn).not.toBeNull();
  const jumped = page();
  jumped.see('17:10', say('day')('17:10'));
  jumped.see('17:20', say('night')('17:20'));
  expect(jumped.see('18:21', say('night')('18:21'))).toBe('night');
  expect(jumped.memory().turn).toBeNull();
  // back in time as well
  const back = page();
  back.see('19:10', say('day')('19:10'));
  expect(back.see('19:20', say('night')('19:20'))).toBe('day');
  expect(back.see('17:20', say('night')('17:20'))).toBe('night');
  // the hours of the new moment do count
  expect(open.see('07:30', sunFrom('07:30', 8, 17))).toBe('morning');
});

test('light all summer or dark all winter: no turn at all', () => {
  for (const side of ['day', 'night'] as const) {
    const open = page();
    const all = every(10, '00:00', '23:50').map((clock) => open.see(clock, weather(clock, side, [side, side, side, side, side])));
    expect(new Set(all)).toEqual(new Set([side]));
    expect(open.memory().turn).toBeNull();
  }
});

test('the example house has a morning and an evening, and a night and a day in between', () => {
  const open = page();
  const seen = every(5, '00:00', '23:55').map((clock) => open.see(clock, readWeather(mockWeather(at(clock)))));
  expect(new Set(seen).size).toBe(4 + 4 * 8);
  expect([seen[0], seen[12 * 12], seen.at(-1)]).toEqual(['night', 'day', 'night']);
  // never more than one step at a time
  const { max, min } = Math;
  let memory: SkyMemory = NO_SKY;
  const track = every(5, '00:00', '23:55').map((clock) => { const answer = skyAt(readWeather(mockWeather(at(clock))), null, at(clock), memory); memory = answer.memory; return far(answer.stand!); });
  const steps = track.slice(1).map((step, i) => step - track[i]!);
  expect([min(...steps), max(...steps)]).toEqual([-1, 1]);
});
