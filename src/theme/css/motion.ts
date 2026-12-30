import { argsOf, splitCommas, unitOf } from './pieces';
import type { Token } from './tokens';

// How fast a motion of own CSS goes: read from its declarations, so that nothing flashes, and so that what keeps moving
// can be left out on a device that draws sparingly.

/** The shortest a round takes: no more than three in a second. */
const ROUND_MS = 334;
/** In any second something jumps three times at most, or goes up and down again three times: a jump counts for two, up or down for one. */
const MOST = 6;
/** What nobody says how long it takes, moves by the dashboard: that takes a second or more. */
const UNSAID_MS = 1000;
/** What is over sooner than this does not keep moving. */
const RUNNING_MS = 5000;
/** Nor what goes round no more often than there is time for in that: what goes on longer all the same ends by itself. */
const MOST_ROUNDS = Math.floor(RUNNING_MS / ROUND_MS);
const MOST_STEPS = 100_000;
const HAIR = 1e-6;
export const TIME_UNITS: Record<string, number> = { s: 1000, ms: 1 };

/** A set of keyframes, as far as it is allowed. */
export interface Keyframes {
  /** What it sets at which part of a round. */
  stops: ReadonlyMap<number, string>;
  /** Whether it is of use to every part: it sets a colour, or nothing at all. */
  plain: boolean;
  /** Whether it sets anything that only the inside of a free place may. */
  inside: boolean;
  filters: boolean;
  /** Whether there is glass in it that is seen. */
  glass: boolean;
  /** Whether all it does is turn a part, flat as it is: nothing of it is shown, hidden or coloured by that. */
  turns: boolean;
}

const TURN = /^(transform:(none|rotatez?\([^()]*\)( rotatez?\([^()]*\))*)|rotate:(z )?[^ ]+)$/;
export const onlyTurns = (stops: Keyframes['stops']): boolean => [...stops.values()].every((css) => css.split(';').every((own) => own === '' || TURN.test(own)));

/** What rules say of a motion, for every motion of the list; null for what they leave to others. */
export interface Speed {
  names: string[] | null;
  times: number[] | null;
  delays: number[] | null;
  /** The jumps between two keyframes; none is a smooth change. */
  jumps: number[] | null;
  rounds: number[] | null;
  /** Which way a round goes. */
  ways: string[] | null;
  /** Whether own CSS holds it. */
  held: boolean[] | null;
  /** Of more than one rule: the lists of motions they set going, each once. */
  lists?: string[][];
}

export const unsaid = (): Speed => ({ names: null, times: null, delays: null, jumps: null, rounds: null, ways: null, held: null });

const POSITIONS = new Map([['start', 0], ['end', 0], ['jump-start', 0], ['jump-end', 0], ['jump-none', -1], ['jump-both', 1]]);

/** What `steps()` holds, written anew, and how often it jumps. */
export function steps(args: Token[]): { text: string; jumps: number } | null {
  const [count, position, ...more] = splitCommas(args);
  const n = count?.length === 1 && count[0]!.type === 'number' ? count[0]!.number! : 0;
  const where = position === undefined ? 'end' : position.length === 1 && position[0]!.type === 'ident' ? position[0]!.value.toLowerCase() : '';
  const beside = POSITIONS.get(where);
  if (more.length > 0 || beside === undefined || !Number.isInteger(n) || n < 1 || n > MOST_STEPS || n + beside < 1) return null;
  return { text: `steps(${n}${position === undefined ? '' : `,${where}`})`, jumps: n + beside };
}

type Sort = 'time' | 'timing' | 'rounds' | 'direction' | 'fill' | 'held' | 'name';
const WORDS = new Map<string, Sort>([
  ...['linear', 'ease', 'ease-in', 'ease-out', 'ease-in-out', 'step-start', 'step-end'].map((word) => [word, 'timing'] as const), ['infinite', 'rounds'],
  ...['normal', 'reverse', 'alternate', 'alternate-reverse'].map((word) => [word, 'direction'] as const), ...['forwards', 'backwards', 'both'].map((word) => [word, 'fill'] as const),
  ['running', 'held'], ['paused', 'held'],
]);
/** How often each may stand in one motion: a time to take and a time to wait, and the rest once. */
const often = (sort: Sort): number => (sort === 'time' ? 2 : 1);

interface One { name: string | null; ms: number; delay: number; jumps: number; rounds: number; way: string; held: boolean; count: Map<Sort, number> }

/** One motion of a list; null when a browser would not read it as one. */
function one(tokens: Token[]): One | null {
  const own: One = { name: null, ms: 0, delay: 0, jumps: 0, rounds: 1, way: 'normal', held: false, count: new Map() };
  const add = (sort: Sort): number => { own.count.set(sort, (own.count.get(sort) ?? 0) + 1); return own.count.get(sort)!; };
  let none = 0;
  for (let at = 0; at < tokens.length; at += 1) {
    const token = tokens[at]!;
    const word = token.value.toLowerCase();
    if (token.type === 'space') continue;
    if (token.type === 'number') { add('rounds'); own.rounds = token.number!; continue; }
    if (token.type === 'dimension') { own[add('time') === 1 ? 'ms' : 'delay'] = token.number! * (unitOf(TIME_UNITS, token.unit) ?? 0); continue; }
    if (token.type === 'function') {
      const found = argsOf(tokens, at);
      add('timing');
      own.jumps = (found && steps(found.args)?.jumps) ?? 0;
      at = found?.end ?? tokens.length;
      continue;
    }
    if (word === 'none') { none += 1; continue; }
    const sort = WORDS.get(word) ?? 'name';
    add(sort);
    if (sort === 'name') own.name = word;
    else if (word.startsWith('step-')) own.jumps = 1;
    else if (sort === 'rounds') own.rounds = Infinity;
    else if (sort === 'direction') own.way = word;
    else if (word === 'paused') own.held = true;
  }
  // `none` is no name or no fill, whichever is not there yet
  const room = (own.count.has('name') ? 0 : 1) + (own.count.has('fill') ? 0 : 1);
  return own.count.size + none > 0 && none <= room && [...own.count].every(([sort, count]) => count <= often(sort)) ? own : null;
}

/** Of a longhand: what it says of a speed, and what one of its list is. */
const LONGHANDS: Readonly<Record<string, readonly [Sort, (own: One, speed: Speed) => void]>> = {
  'animation-name': ['name', (own, speed) => (speed.names ??= []).push(own.name ?? 'none')],
  'animation-duration': ['time', (own, speed) => (speed.times ??= []).push(own.ms)],
  'animation-timing-function': ['timing', (own, speed) => (speed.jumps ??= []).push(own.jumps)],
  'animation-iteration-count': ['rounds', (own, speed) => (speed.rounds ??= []).push(own.rounds)],
  'animation-play-state': ['held', (own, speed) => (speed.held ??= []).push(own.held)],
  'animation-delay': ['time', (own, speed) => (speed.delays ??= []).push(own.delay)],
  'animation-direction': ['direction', (own, speed) => (speed.ways ??= []).push(own.way)],
  'animation-fill-mode': ['fill', () => {}],
};

/** What the declarations so far say of a speed, with one more; null when a browser would not read it, so that nobody can tell what counts. */
export function speedAfter(before: Speed, name: string, tokens: Token[]): Speed | null {
  const longhand = LONGHANDS[name];
  const own = unsaid();
  for (const each of splitCommas(tokens).map(one)) {
    // of a longhand one word or one number, between commas
    if (each === null || (longhand && [...each.count].some(([sort, count]) => sort !== longhand[0] || count > 1))) return null;
    // the first time is what a round takes, but not where a delay stands alone
    if (name === 'animation-delay') each.delay = each.ms;
    for (const [, write] of longhand ? [longhand] : Object.values(LONGHANDS)) write(each, own);
  }
  return { ...before, ...Object.fromEntries(Object.entries(own).filter(([, list]) => list !== null)) };
}

const largest = (list: readonly number[] | null): number | null => (list === null ? null : Math.max(...list));
/** The shortest of what takes any time at all. */
const shortest = (list: readonly number[] | null): number | null => (largest(list) ? Math.min(...list!.filter((ms) => ms > 0)) : largest(list));

const both = <T>(a: T[] | null, b: T[] | null): T[] | null => (a && b ? [...a, ...b] : a ?? b);
const ends = (list: number[] | null, least = Math.min(...(list ?? []))): number[] | null => list && [least, largest(list)!];
const different = <T>(list: T[] | null): T[] | null => list && [...new Set(list)];

const isHeld = ({ held }: Speed, at: number): boolean => held !== null && held[at % held.length]!;
/** The lists of motions that begin together; one that is held does not begin. */
const listsOf = (own: Speed): string[][] => own.lists ?? (own.names ? [own.names.filter((_, at) => !isHeld(own, at))] : []);

/** What more than one rule says: every list of motions, and of the rest what matters, the ends. */
export function together(one: Speed, other: Speed): Speed {
  const times = both(one.times, other.times);
  const jumps = largest(both(one.jumps, other.jumps));
  const rounds = largest(both(one.rounds, other.rounds));
  return {
    names: null, times: ends(times, shortest(times) ?? 0), delays: ends(both(one.delays, other.delays)), jumps: jumps === null ? null : [jumps], rounds: rounds === null ? null : [rounds],
    ways: different(both(one.ways, other.ways)), held: null,
    lists: [...new Map([...listsOf(one), ...listsOf(other)].map((list) => [list.join(' '), list])).values()],
  };
}

/** When in a round something changes, and for how much that counts; in order. */
type Moments = readonly (readonly [at: number, much: number])[];
const inOrder = (moments: ReadonlyMap<number, number>): Moments => [...moments].sort(([a], [b]) => a - b);

/** After how many rounds a motion does the same again: one there and one back are two. */
type Length = 1 | 2;

/** The moments of a round, or of one there and one back; null when they are more than even the longest round could hold. */
function momentsOf({ stops }: Keyframes, jumps: number, length: Length): Moments | null {
  const all = new Map([[0, ''], [1, ''], ...stops]);
  const order = [...all.keys()].sort((a, b) => a - b);
  const pairs = order.slice(1).map((to, at) => [order[at]!, to] as const).filter(([from, to]) => all.get(from) !== all.get(to));
  const each = Math.max(jumps, 1);
  if (pairs.length * each > 60 * MOST) return null;
  const parts = length === 2 ? [...pairs, ...pairs.map(([from, to]) => [2 - to, 2 - from] as const)] : pairs;
  const moments = new Map<number, number>(parts.flatMap(([from, to]) => Array.from({ length: each }, (_, at) => [from + ((to - from) * (at + 1)) / each, jumps > 0 ? 2 : 1])));
  // back to where it began at once, for a round that ends somewhere else
  if (length === 1 && jumps === 0 && all.get(0) !== all.get(1)) moments.set(1, (moments.get(1) ?? 0) + 1);
  return inOrder(moments);
}

/** How much changes in the second in which most does. */
function busiest(moments: Moments, ms: number, rounds: number, length: Length): number {
  const count = moments.length;
  const when = (at: number): number => (moments[at % count]![0] + length * Math.floor(at / count)) * ms;
  let [most, now, whole, to] = [0, 0, 0, 0];
  for (let from = 0; from < count; from += 1) {
    for (; when(to) - when(from) < 1000 - HAIR; to += 1) now += moments[to % count]![1];
    most = Math.max(most, now);
    now -= moments[from]![1];
    whole += moments[from]![1];
  }
  // no more than all its rounds hold
  return count === 0 ? 0 : Math.min(most, whole * Math.ceil(rounds / length));
}

/** Of the dashboard itself, or not known: there and back. */
const UNKNOWN: Keyframes = { stops: new Map([[0, 'a'], [0.5, 'b'], [1, 'a']]), plain: true, inside: false, filters: false, glass: false, turns: false };

/** One motion of a list, with all that counts for how fast it goes. */
interface Motion { name: string | null; ms: number; delay: number; jumps: number; rounds: number; way: string; held?: boolean }
const lengthOf = ({ way, rounds }: Motion): Length => (way.startsWith('alternate') && rounds > 1 ? 2 : 1);

/** Reads speeds against these keyframes, and remembers what it worked out. */
export function speeds(keyframes: ReadonlyMap<string, Keyframes>) {
  const known = new Map<string, Moments | null>();
  const momentsIn = (own: Motion): Moments | null => {
    const key = `${own.jumps} ${lengthOf(own)} ${own.name ?? ''}`;
    if (!known.has(key)) known.set(key, momentsOf((own.name === null ? undefined : keyframes.get(own.name)) ?? UNKNOWN, own.jumps, lengthOf(own)));
    return known.get(key)!;
  };
  const counted = new Map<string, number>();
  /** How much one motion changes in a second; without end when it is too fast whatever it does. */
  const alone = (own: Motion): number => {
    const key = `${own.ms} ${own.rounds} ${own.jumps} ${lengthOf(own)} ${own.name ?? ''}`;
    if (!counted.has(key)) {
      const moments = own.ms < ROUND_MS ? null : momentsIn(own);
      counted.set(key, moments ? busiest(moments, own.ms, own.rounds, lengthOf(own)) : Infinity);
    }
    return counted.get(key)!;
  };
  /** The same of motions that are known to keep in step where they take as long: what changes at one moment is then one change. */
  const inStep = (motions: readonly Motion[]): number => {
    const groups = new Map<string, { ms: number; rounds: number; length: Length; moments: Map<number, number> }>();
    for (const own of motions) {
      const length = lengthOf(own);
      const key = `${own.ms} ${own.delay} ${own.way} ${length}`;
      const group = groups.get(key) ?? { ms: own.ms, rounds: 0, length, moments: new Map() };
      groups.set(key, group);
      group.rounds = Math.max(group.rounds, own.rounds);
      for (const [at, much] of momentsIn(own)!) group.moments.set(at, Math.max(much, group.moments.get(at) ?? 0));
    }
    return [...groups.values()].reduce((sum, { ms, rounds, length, moments }) => sum + busiest(inOrder(moments), ms, rounds, length), 0);
  };

  return {
    /** Whether a rule makes a part change more often than three times a second, with all its motions, and also with what all rules for that part say. */
    flashes(own: Speed, around: Speed = unsaid()): boolean {
      const ms = shortest(own.times ?? around.times) ?? UNSAID_MS;
      const jumps = largest(own.jumps ?? around.jumps) ?? 0;
      const rounds = largest(own.rounds ?? around.rounds) ?? (own.names ? 1 : Infinity);
      const ways = own.ways ?? around.ways ?? ['normal'];
      // of a list with names each has its own; of anything else the worst counts
      const of = <T>(list: T[] | null, at: number, worst: T): T => (list && own.names ? list[at % list.length]! : worst);
      const certain = <T>(mine: T[] | null, others: T[] | null): boolean => (own.names !== null && mine !== null) || new Set(mine ?? others).size <= 1;
      const alike = certain(own.times, around.times) && certain(own.delays, around.delays) && certain(own.ways, around.ways);
      // what runs already goes on when a state gives the part another list, and only what is new begins there
      const beginTogether = (names: readonly (string | null)[]): boolean => listsOf(around).every((list) => new Set(names.map((name) => name !== null && list.includes(name))).size <= 1);
      const tooMuch = (names: readonly (string | null)[]): boolean => {
        const motions = names
          .map((name, at): Motion => ({ name, ms: of(own.times, at, ms), delay: of(own.delays, at, 0), jumps: of(own.jumps, at, jumps), rounds: of(own.rounds, at, rounds), way: of(own.ways, at, ways[0]!), held: own.names !== null && isHeld(own, at) }))
          .filter((motion) => motion.name !== 'none' && motion.ms > 0 && motion.rounds > 0);
        const each = motions.map((motion) => ({ motion, much: own.names && own.ways ? alone(motion) : Math.max(...ways.map((way) => alone({ ...motion, way }))) }));
        if (each.some(({ much }) => much > MOST)) return true;
        // beside another one, what is held or only turns is not one flash more
        const seen = each.filter(({ motion: { name, held } }) => !held && (name === null || !keyframes.get(name)?.turns));
        if (seen.reduce((sum, { much }) => sum + much, 0) <= MOST) return false;
        return !alike || !beginTogether(seen.map(({ motion }) => motion.name)) || inStep(seen.map(({ motion }) => motion)) > MOST;
      };
      // without names it is about what moves the part otherwise: the dashboard, or one of the lists around
      return own.names ? tooMuch(own.names) : tooMuch([null]) || listsOf(around).some(tooMuch);
    },
    /** Whether it keeps moving, or filters while it moves. */
    keepsOn(own: Speed, around: Speed = unsaid()): boolean {
      const rounds = own.rounds ?? [1];
      const long = (ms: number, at: number): boolean => ms * rounds[at % rounds.length]! > RUNNING_MS;
      return rounds.some((many) => many > MOST_ROUNDS) || (own.times ?? around.times ?? []).some(long) || (own.names ?? []).some((name) => keyframes.get(name)?.filters);
    },
  };
}

/**
 * The dashboard can hold every motion; own CSS can only hold it as well. With `ends` it holds only what goes round and round:
 * what ends by itself goes on however long that takes, for held at its first picture what comes in would not be there at all.
 */
export function playState(own: Speed, ends = false): string {
  const { rounds, held } = own;
  const few = (at: number): boolean => ends && rounds !== null && rounds[at % rounds.length]! <= MOST_ROUNDS;
  const states = Array.from({ length: Math.max(held?.length ?? 1, rounds?.length ?? 1) }, (_, at) => (isHeld(own, at) ? 'paused' : few(at) ? 'running' : 'var(--own-play,running)'));
  return `animation-play-state:${states.every((state) => state === states[0]) ? states[0]! : states.join(',')}`;
}
