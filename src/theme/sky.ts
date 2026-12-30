import { weatherAge, type Weather, type WeatherPoint } from '../widgets/weather';
import { sunDark } from './sun';

// The sky outside, for a theme that follows it: night, morning, day and evening, with a slow change in between. The
// weather of the hub says of every hour ahead whether it is day or night; halfway between the last hour of the one and
// the first of the other the sky is all morning, or all evening. Where the hours do not say, the change begins when the
// icon of now turns. No place ever comes into it.

export type SkyMoment = 'night' | 'morning' | 'day' | 'evening';

/** Between two moments: `share` in ninths, from 0 (all `from`) to 8/9. A whole moment is from and to the same. */
export interface SkyStand { from: SkyMoment; to: SkyMoment; share: number }

/** From night to day or from day to night; `at` is the middle of it, all morning or all evening. */
export interface SkyTurn { at: number; to: 'day' | 'night' }

/** What the sky has to remember from one time to the next; only in the page, never kept. */
export interface SkyMemory {
  /** Whether it was day, apart from a turn that is not finished; null while that is not known. */
  day: boolean | null;
  /** The turn that comes, goes on, or was finished a moment ago. */
  turn: SkyTurn | null;
  /** When the sky was last asked for. */
  seen: number | null;
}

export const NO_SKY: Readonly<SkyMemory> = Object.freeze({ day: null, turn: null, seen: null });

const STEP_MS = 5 * 60_000;
const LEG = 9;
const STEPS = 2 * LEG;
/** A turn lasts this long before its middle, and as long after it. */
const HALF_MS = LEG * STEP_MS;
/** So long after its middle a turn still counts when the icon of now says otherwise: that is read, and changes, a while later. */
const LATE_MS = 2 * HALF_MS;
const HOUR_MS = 3_600_000;
/** A clock that went on, or back, by more than this did not simply tick. */
const JUMP_MS = HOUR_MS;

const toDay = (turn: SkyTurn): boolean => turn.to === 'day';
const sideOf = (day: boolean): SkyTurn['to'] => (day ? 'day' : 'night');
const startOf = (turn: SkyTurn): number => turn.at - HALF_MS;

/** How many of its steps a turn has taken by then. */
const stepAt = (turn: SkyTurn, now: number): number => Math.min(STEPS, Math.max(0, Math.floor((now - startOf(turn)) / STEP_MS)));

function standOf(to: SkyTurn['to'], step: number): SkyStand {
  const path: readonly SkyMoment[] = to === 'day' ? ['night', 'morning', 'day'] : ['day', 'evening', 'night'];
  const leg = Math.floor(step / LEG);
  const share = (step % LEG) / LEG;
  return { from: path[leg]!, to: path[share === 0 ? leg : leg + 1]!, share };
}

/** The steps of a turn, each with its time: eighteen, five minutes apart. */
export const skyTurn = (turn: SkyTurn): { at: number; stand: SkyStand }[] =>
  Array.from({ length: STEPS }, (_, i) => ({ at: startOf(turn) + (i + 1) * STEP_MS, stand: standOf(turn.to, i + 1) }));

type Told = WeatherPoint & { daylight: boolean };

/** Whether it is day by the weather itself: by the icon of now, or by the running hour when that says neither. */
const daylightIn = ({ daylight, hours }: Weather, now: number): boolean | null =>
  daylight ?? hours.find(({ time }) => time <= now && now < time + HOUR_MS)?.daylight ?? null;

/** Whether it is day by what is remembered: a turn that was not finished when last asked goes on in the meantime. */
const dayIn = ({ day, turn }: SkyMemory, now: number): boolean | null => (turn ? toDay(turn) === now >= turn.at : day);

/** The hours whose icon says day or night; none when neither the running hour nor the next one agrees with what it is now. */
function toldHours(weather: Weather, light: boolean): Told[] {
  const told = weather.hours.filter((point): point is Told => point.daylight !== null);
  return told.slice(0, 2).some((point) => point.daylight === light) ? told : [];
}

const turnsIn = (told: readonly Told[]): SkyTurn[] =>
  told.slice(1).flatMap((point, i) => (point.daylight === told[i]!.daylight ? [] : [{ at: (told[i]!.time + point.time) / 2, to: sideOf(point.daylight) }]));

/**
 * The sky of now, by the weather, and what to remember for the next time. `kept`: whether it was dark, as that was kept
 * (`keptSunOf`), for when nothing newer says it; so the sky is known exactly as long as light and dark with the sun.
 * Whoever follows the sky asks at least once an hour: after a longer gap the sky of that moment counts at once.
 */
export function skyAt(weather: Weather | null, kept: boolean | null, now: number, before: SkyMemory): { stand: SkyStand | null; memory: SkyMemory } {
  const dark = sunDark({ value: weather, at: now, error: null }, now) ?? kept;
  // weather of too long ago says day or night, but not when that changes
  if (dark === null || !weather || weatherAge(weather, now) !== 'fresh') {
    return { stand: dark === null ? null : standOf(sideOf(!dark), STEPS), memory: { ...NO_SKY, seen: now } };
  }
  const known = before.seen !== null && Math.abs(now - before.seen) <= JUMP_MS ? before : NO_SKY;
  const was = dayIn(known, now);
  // what was kept may be of hours ago, from before the last turn
  const light = daylightIn(weather, now) ?? was ?? !dark;
  const told = toldHours(weather, light);
  // a turn counts from its start until a while after its end, and beforehand only while it is still as before it
  const counts = (turn: SkyTurn): boolean => now < turn.at + LATE_MS && (now >= startOf(turn) || toDay(turn) !== light);
  const going = known.turn && counts(known.turn) ? known.turn : null;
  const seen = turnsIn(told).filter((turn) => counts(turn) && (going !== null || toDay(turn) !== was));
  const next = seen.find((turn) => stepAt(turn, now) < STEPS) ?? seen[0] ?? null;

  let turn: SkyTurn | null;
  if (going === null) {
    // what nobody saw coming begins now
    turn = next ?? (was !== null && was !== light ? { at: now + HALF_MS, to: sideOf(light) } : null);
  } else if (next && (next.to === going.to || stepAt(going, now) === STEPS)) {
    turn = next;
  } else {
    // the hours that are left say nothing against it, or it does not come after all
    const after = told.find((point) => point.time > going.at);
    turn = after && after.daylight !== toDay(going) ? null : going;
  }
  let step = turn ? stepAt(turn, now) : 0;
  if (going && (turn === null || turn.to === going.to)) {
    // the weather may say otherwise halfway: the sky goes back by one step at a time, never in one jump
    const last = stepAt(going, known.seen!);
    if (step < last) {
      const back = now < startOf(going) + (last + 1) * STEP_MS ? last : last - 1;
      if (back === last) turn = going;
      else if (back > step) turn = { at: now + HALF_MS - back * STEP_MS, to: going.to };
      step = Math.max(step, back);
    }
  }
  if (!turn) {
    const day = going ? !toDay(going) : light;
    return { stand: standOf(sideOf(day), STEPS), memory: { day, turn: null, seen: now } };
  }
  return { stand: standOf(turn.to, step), memory: { day: step === STEPS ? toDay(turn) : !toDay(turn), turn, seen: now } };
}
