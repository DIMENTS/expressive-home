import type { Device } from '../../homey/types';
import { liveLampName } from '../../theme/bases';
import { resolveMode } from '../../theme/engine';
import type { Follow } from '../../theme/live-doc';
import { LIVE_MOMENTS, type LiveSource, type LiveTheme, type LiveValue } from '../../theme/live-file';
import { seasonAt, shareOf, weatherAt, type Blend } from '../../theme/live-sources';
import { fixedStep, followedIn, lampOnPage, lampSeed, lampStand, lampValue, liveStep, mixGround, seedBetween, sourceKey, withMoment, type LampStand, type LivePart, type LiveStep, type StepBegun, type StepInput } from '../../theme/live';
import type { ValueLayer } from '../../theme/look';
import { NO_SKY, skyAt, skyTurn, type SkyMemory } from '../../theme/sky';
import { computeLook, type Style } from '../../theme/styles';
import type { ShownSettings } from '../../theme/types';
import type { ReadState } from '../../widgets/live-reads';
import { WEATHER_AGE, weatherAge, type Weather } from '../../widgets/weather';

// When a look that follows the sky or something of the house may change, and to what: seldom, never under a finger, and
// worked out while the device has nothing else to do. A step goes to the page and nowhere else: it is kept in no store and
// in no state of the app, so nobody ever takes a colour of the moment for one that was chosen.

export interface LivePlan {
  /** Of everything the fixed look comes from, what is followed, and what `reads` goes by: with another key everything starts anew. */
  key: string;
  style: Style;
  settings: ShownSettings;
  /** Whether the device asks for dark. */
  dark: boolean;
  /** What the base colour follows. */
  follow: Follow | null;
  /** What the values of the look follow, by their name without dashes. */
  values: Readonly<Record<string, LiveValue>>;
  /** The values that the page itself has a say in, by their name without dashes: where a photo begins they are not said again (`overPhotoTokens`). */
  onPage: readonly string[];
  /** Whether the device draws sparingly. */
  calm: boolean;
  /** The seasons are those of the southern half of the world. */
  south?: true;
  /** The places of lights whose colour is on the page under a name of its own, for own CSS to read. */
  lamps?: readonly string[];
  /** What a theme that is being made follows: none of it does so by itself, only what is tried out is shown. */
  draft?: LiveTheme;
  /** What else has to read beside the letters of the dashboard itself. */
  reads?(tokens: Record<string, string>): boolean;
}

/** What lies on the page in place of the fixed look; `id` names the colours of the moment, the same for the same colours. */
export interface LiveShown { id: string; tokens: Record<string, string>; seed: string }

/** What a house has now in the places of the theme on the page. Asked for whatever is followed, and for nothing else. */
export interface HouseFacts {
  /** The light in a place; undefined when it is not there. */
  lamp(slot: string): Device | undefined;
  /** A number of the device in a place, as a text with values compares it; null when it is not known. */
  read(slot: string, prop: string): number | null;
  /** What the house has left of its solar power, in W, as the hero shows it; null when it is not known. */
  net(): number | null;
}

/** One moment of one value of a theme that is being made. */
export interface Trial { layer: ValueLayer; name: string; moment: string }

export interface LiveDeps {
  now(): number;
  /** Without a house only the sky is followed, and the lamp of the base colour. */
  house?: HouseFacts;
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  /** Calls once when there is nothing else to do; returns how to call that off. */
  idle(run: () => void): () => void;
  visible(): boolean;
  /** Calls when the page comes in sight again; returns how to stop, as the next one does. */
  onVisible(run: () => void): () => void;
  /** Whether there is a finger, or a button of the mouse, on the page. */
  touched(): boolean;
  /** Calls when the last one is up. */
  onRelease(run: () => void): () => void;
  /** Calls once when what was just put on the page is drawn. */
  drawn(run: () => void): void;
  /** Whether the ground of the page may fade: not with less movement, nor with a photo or a drawing behind the page. */
  fades(): boolean;
  /** Puts a step on the page; null is the fixed look. */
  apply(shown: LiveShown | null, fade: boolean): void;
}

export interface LiveLook {
  /** What is followed from now on, shown at once as far as it is known; null: nothing, so the fixed look. */
  plan(next: LivePlan | null): void;
  /** The weather as it was read, and whether it was dark as that was kept (`keptSunOf`). */
  weather(state: ReadState<Weather>, kept: boolean | null): void;
  /** The lamp that the base colour follows, each time something of it changes; undefined when it is not there. */
  lamp(device: Device | undefined): void;
  /** Something of the house changed: what is followed of it is asked for anew. */
  changed(): void;
  /** Shows one moment of a theme that is being made, at once and until null; it stays while that theme changes. */
  trial(what: Trial | null): void;
  /** What lies on the page now; null is the fixed look. */
  shown(): LiveShown | null;
  /** Ends everything and leaves the page as it is. */
  stop(): void;
}

const MINUTE = 60_000;
/** The least time between two steps of the sky, of the weather, and of all lamps and numbers together. */
const SKY_MS = 5 * MINUTE;
const WEATHER_MS = 60 * MINUTE;
const HOUSE_MS = 10_000;
/** So long a lamp or a number has to stay what it is before it counts. */
const STILL_MS = 2000;
/** A step that takes longer makes all of them rarer, until one is faster again. */
const SLOW_MS = 100;
/** So long is worked at a time on what is still to come, and then on to the end of what was being tried: a picture may be waiting. */
const BIT_MS = 16;
const SLOW_GAP_MS = MINUTE;
const CALM_GAP_MS = 15 * MINUTE;
/** A lamp or a number that changes more often than this in that time is left alone for a while. */
const MOST_CHANGES = 6;
const CHANGES_MS = 2 * MINUTE;
const QUIET_MS = 5 * MINUTE;
/** So often is looked, also when nothing is to come: the sky has to be asked for at least once an hour, and it shows a clock that jumped. */
const LOOK_MS = 30 * MINUTE;
/** A clock that went on, or back, by more than this did not simply tick. */
const JUMP_MS = 60 * MINUTE;
/** So many colours of lamps are remembered. */
const LAMP_COLOURS = 8;
/** In so many steps goes one moment of the sky to the next, one season to the next, and the low colour of a number to the high one. */
const SKY_PARTS = 9;
const SEASON_PARTS = 14;
const NUMBER_PARTS = 20;

/** What is shown of a source: what lies between two moments, or the colour of a lamp. */
type Shown = Blend | LampStand;
/** The same of every source by its key; one that is not in it gives nothing, so the fixed colours. */
type Stand = Readonly<Record<string, Shown>>;

/** Something of the house that has to stand still first: what it is, since when, and what it was when it last stood still. */
interface Watch {
  there: boolean; stand: Shown | null; since: number; still: Shown | null;
  /** When it changed of late, and until when it is left alone. */
  changes: number[]; quiet: number;
}

interface Source {
  key: string;
  /** In how many steps it goes from one moment to the next. */
  parts: number;
  /** The least time between two of its steps. */
  gap: number;
  /** When its last step was. */
  at: number;
  /** It did not count yet, so the first time is no step: no wait and no fade. */
  free: boolean;
  /** Only of a lamp or a number, and how to ask for what it is now: undefined while it is not there. */
  watch?: Watch;
  ask?(): Shown | null | undefined;
}

const unheard = (since: number): Watch => ({ there: false, stand: null, since, still: null, changes: [], quiet: -Infinity });
const sourceOf = (key: string, gap: number, parts: number): Source => ({ key, gap, parts, at: -Infinity, free: true });

const textOf = ({ key, parts }: Pick<Source, 'key' | 'parts'>, shown: Shown | null | undefined): string => {
  if (!shown) return '';
  if ('hue' in shown) return `${key} ${shown.hue} ${shown.strength}`;
  return `${key} ${shown.share === 0 ? shown.from : `${shown.from}>${shown.to} ${Math.round(shown.share * parts)}`}`;
};

function withStand(stand: Stand, key: string, shown: Shown | null): Stand {
  const { [key]: _old, ...rest } = stand;
  return shown ? { ...rest, [key]: shown } : rest;
}

const whole = (moment: string): Blend => ({ from: moment, to: moment, share: 0 });
/** The nearest of so many steps from the one to the other. */
function inParts({ from, to, share }: Blend, parts: number): Blend {
  const step = Math.round(share * parts);
  return step === 0 ? whole(from) : step === parts ? whole(to) : { from, to, share: step / parts };
}

/** The colour of a lamp; null when it is off or has none, undefined when it is not there. */
function lampNow(device: Device | undefined): LampStand | null | undefined {
  const stand = lampStand(device);
  return typeof stand !== 'string' ? stand : device && null;
}

/** Whether anything of the page follows this: the base colour goes by the sky or a lamp only. */
export const follows = ({ follow, values, lamps = [] }: Pick<LivePlan, 'follow' | 'values' | 'lamps'>, source: LiveSource): boolean =>
  ((source === 'sky' || source === 'lamp') && follow?.value.source === source) || (source === 'lamp' && lamps.length > 0) || Object.values(values).some((value) => value.source === source);

export function createLiveLook(deps: LiveDeps): LiveLook {
  const { house } = deps;
  let plan: LivePlan | null = null;
  /** What the plan follows. */
  let sources: Source[] = [];
  let stops: (() => void)[] = [];
  let timer: unknown = null;
  let stopIdle: (() => void) | null = null;

  /** What lies on the page: the look, and the stand of each source it came from. */
  let on: LiveShown | null = null;
  let lies: Stand = {};
  /** When the last step was, of whatever source, and whether it took long. */
  let last = -Infinity;
  let slow = false;
  /** Of the step whose drawing is waited for. */
  let measuring: object | null = null;
  /** When was last looked at what counts. */
  let seen: number | null = null;

  let weather: Weather | null = null;
  let kept: boolean | null = null;
  let sky: SkyMemory = NO_SKY;

  /** The lamp of the base colour, which is told of also while nothing follows it, and the device it is. */
  const lamp: Source & { watch: Watch } = { ...sourceOf('lamp', HOUSE_MS, 1), watch: unheard(0) };
  let lampId: string | null = null;
  /** The colours the lamps had last, the newest first. */
  let past: { key: string; stand: Shown }[] = [];

  let tried: Trial | null = null;

  /** The looks that have been worked out for this plan, and its fixed look. */
  const ready = new Map<string, LiveShown | null>();
  let fixed: Record<string, string> | null = null;
  /** The one that is being worked out in spare time. */
  let begun: { id: string; live: ReturnType<typeof partOf>; step?: StepBegun } | null = null;

  const idOf = (stand: Stand): string => sources.map((source) => textOf(source, stand[source.key])).filter((text) => text !== '').join(' ');

  /** What of a plan can be followed here. */
  function within(given: LivePlan): LivePlan {
    if (house) return given;
    const { lamps: _none, values, ...rest } = given;
    return { ...rest, values: Object.fromEntries(Object.entries(values).filter(([, { source }]) => source === 'sky')) };
  }

  /** The sources of a plan, in the order in which they stand in the name of a look. */
  function sourcesOf(next: LivePlan): Source[] {
    const { follow, values, lamps = [] } = next;
    const all = Object.values(values);
    const places = new Set([...lamps, ...all.flatMap(({ source, slot }) => (source === 'lamp' && slot !== undefined ? [slot] : []))]);
    const numbers = new Map(all.filter(({ source }) => source === 'value').map((value) => [sourceKey(value), value]));
    const clocks = [['sky', SKY_MS, SKY_PARTS], ['weather', WEATHER_MS, 1], ['season', 0, SEASON_PARTS]] as const;
    const watched = (key: string, parts: number, ask: Source['ask']): Source => ({ ...sourceOf(key, HOUSE_MS, parts), watch: unheard(deps.now()), ask });
    return [
      ...clocks.filter(([source]) => follows(next, source)).map(([source, gap, parts]) => sourceOf(source, gap, parts)),
      ...(follow?.value.source === 'lamp' ? [lamp] : []),
      ...[...places].map((slot) => watched(`lamp ${slot}`, 1, () => lampNow(house!.lamp(slot)))),
      ...[...numbers].map(([key, { slot, prop, from, to }]) => watched(key, NUMBER_PARTS, () => {
        const share = shareOf(slot === undefined ? house!.net() : house!.read(slot, prop!), from!, to!);
        return share === null ? undefined : inParts({ from: 'low', to: 'high', share }, NUMBER_PARTS);
      })),
    ];
  }

  /** The colours of a stand, and whether a lamp has a part in them; null when all of them are the fixed ones. */
  function partOf({ follow, values, style, settings, dark }: LivePlan, stand: Stand): { live: LivePart; lamp: boolean } | null {
    const { value } = follow ?? {};
    const base = value && (value.source === 'sky' || value.source === 'lamp') ? stand[value.source] : undefined;
    const seed = !base ? [] : 'hue' in base ? [[lampSeed(base), 1] as const] : seedBetween(value!, base);
    const moving = Object.entries(values).flatMap(([name, of]) => {
      const shown = stand[sourceKey(of)];
      return shown && ('hue' in shown || [shown.from, shown.to].some((moment) => Object.hasOwn(of.colours, moment))) ? [{ name, per: of.colours, shown }] : [];
    });
    if (seed.length === 0 && moving.length === 0) return null;
    const byLamp = [base, ...moving.map(({ shown }) => shown)].some((shown) => shown !== undefined && 'hue' in shown);
    if (moving.length === 0) return { live: { seed }, lamp: byLamp };
    const bare = seed.length > 0 ? computeLook(style, settings, dark, { seed }) : (fixed ??= computeLook(style, settings, dark));
    return {
      live: {
        seed,
        values: Object.fromEntries(moving.map(({ name, per, shown }) => {
          const still = bare[`--${name}`]!;
          if ('hue' in shown) return [name, lampValue(name, shown, bare)];
          const at = (moment: string): string => (Object.hasOwn(per, moment) ? per[moment]! : still);
          return [name, mixGround(at(shown.from), at(shown.to), shown.share, bare)];
        })),
      },
      lamp: byLamp,
    };
  }

  const inputOf = ({ style, settings, dark, reads }: LivePlan, part: { live: LivePart; lamp: boolean }): StepInput => ({ style, settings, dark, ...part, ...(reads ? { reads } : {}) });
  const keep = (now: LivePlan, stand: Stand, step: LiveStep | null): void => {
    const id = idOf(stand);
    ready.set(id, named(now, stand, step && { id, tokens: step.tokens, seed: step.seed }));
  };

  /** The look of a stand, worked out once. */
  function lookOf(now: LivePlan, stand: Stand): LiveShown | null {
    const id = idOf(stand);
    if (!ready.has(id)) {
      const part = partOf(now, stand);
      keep(now, stand, part && liveStep(inputOf(now, part)));
    }
    return ready.get(id)!;
  }

  /** Works on the look of a stand for a moment; where that is not enough it goes on from there the next time. */
  function goOnWith(now: LivePlan, stand: Stand): void {
    const id = idOf(stand);
    const until = deps.now() + BIT_MS;
    if (begun?.id !== id) begun = { id, live: partOf(now, stand) };
    begun.step = { ...begun.step, enough: () => deps.now() >= until };
    const step = begun.live && liveStep(inputOf(now, begun.live), begun.step);
    if (step === undefined) return;
    begun = null;
    keep(now, stand, step);
  }

  /** The look with the colours of lamps that own CSS reads by their names, which are there also while everything else is fixed. */
  function named({ style, settings, dark, lamps = [] }: LivePlan, stand: Stand, shown: LiveShown | null): LiveShown | null {
    if (lamps.length === 0) return shown;
    const { id, tokens, seed } = shown ?? { id: idOf(stand) || 'fixed', ...fixedStep({ style, settings, dark }) };
    const colours = lamps.map((slot) => {
      const now = stand[`lamp ${slot}`];
      return [liveLampName(slot), lampOnPage(now && 'hue' in now ? now : null, tokens)];
    });
    return { id, tokens: { ...tokens, ...Object.fromEntries(colours) }, seed };
  }

  /** Whether a lamp or a number was heard of, and is the one that is followed. */
  const known = (source: Source): boolean => source.watch?.there === true && (source !== lamp || lampId === plan?.follow?.lamp?.deviceId);

  /** What a value has a colour for; null is the fixed look, whatever the moment is. */
  const coloured = ({ values }: LivePlan, source: LiveSource, blend: Blend | null): Blend | null =>
    (blend && Object.values(values).some((value) => value.source === source && [blend.from, blend.to].some((moment) => Object.hasOwn(value.colours, moment))) ? blend : null);

  /** The midnight at which the day of this moment began, or one so many days later. */
  function midnight(now: number, later = 0): Date {
    const day = new Date(now);
    return new Date(day.getFullYear(), day.getMonth(), day.getDate() + later);
  }
  const seasonOn = (current: LivePlan, day: Date): Blend | null => coloured(current, 'season', inParts(seasonAt(day, current.south === true), SEASON_PARTS));

  /** What the sky, the weather or the season gives now, whether that is sure, and when it can be another. */
  function byClock(key: string, current: LivePlan, now: number): { stand: Blend | null; heard: boolean; times: number[] } {
    if (key === 'season') return { stand: seasonOn(current, midnight(now)), heard: true, times: [midnight(now, 1).getTime()] };
    const heard = weatherAge(weather, now) === 'fresh';
    const read = weather?.at ?? now;
    if (key === 'weather') return { stand: coloured(current, 'weather', weatherAt(weather, now)), heard, times: [read + WEATHER_AGE.goneMs] };
    const { stand, memory } = skyAt(weather, kept, now, sky);
    sky = memory;
    return { stand, heard, times: [...(memory.turn ? skyTurn(memory.turn).map(({ at }) => at) : []), read + WEATHER_AGE.oldMs] };
  }

  /** What is likely to be shown next: what the lamps and numbers are now, the last colours of the lamps, and what lies ahead of the rest. */
  function ahead(now: LivePlan): Stand[] {
    const time = deps.now();
    const heard = sources.filter(known);
    const clocks: Record<string, () => (Shown | null)[]> = {
      sky: () => (sky.turn ? skyTurn(sky.turn).filter(({ at }) => at > time).map(({ stand }) => stand) : []),
      weather: () => LIVE_MOMENTS.weather.flatMap((moment) => coloured(now, 'weather', whole(moment)) ?? []),
      season: () => [seasonOn(now, midnight(time, 1))],
    };
    return [
      ...heard.map(({ key, watch }) => withStand(lies, key, watch!.stand)),
      ...past.filter(({ key }) => heard.some((source) => source.key === key)).map(({ key, stand }) => withStand(lies, key, stand)),
      ...sources.flatMap(({ key }) => (clocks[key]?.() ?? []).map((stand) => withStand(lies, key, stand))),
    ];
  }

  /** Works out what is likely to come, one look at a time and that bit by bit where it takes long, each when there is nothing else to do. */
  function prepare(): void {
    if (stopIdle || !plan || !deps.visible() || deps.touched()) return;
    const next = ahead(plan);
    if (next.some((stand) => !ready.has(idOf(stand)))) {
      stopIdle = deps.idle(() => {
        stopIdle = null;
        const missing = plan && deps.visible() && !deps.touched() ? ahead(plan).find((stand) => !ready.has(idOf(stand))) : undefined;
        if (missing) goOnWith(plan!, missing);
        prepare();
      });
      return;
    }
    const wanted = new Set([lies, ...next].map(idOf));
    for (const id of ready.keys()) if (!wanted.has(id)) ready.delete(id);
  }

  /** Takes in what a lamp or a number is now, undefined when it is not there; whether that is news. */
  function hear(source: Source, said: Shown | null | undefined, now: number): boolean {
    const watch = source.watch!;
    const other = textOf(source, said) !== textOf(source, watch.stand);
    if (!other && (watch.there || said === undefined)) return false;
    if (other) Object.assign(watch, { stand: said ?? null, since: now });
    watch.there ||= said !== undefined;
    return true;
  }

  /** Asks the house for everything that is followed of it; whether any of it is news. */
  const askHouse = (now: number): boolean => sources.filter((source) => source.ask && hear(source, source.ask(), now)).length > 0;

  /** Counts what a lamp or a number is now, once it stood still. */
  function settle(source: Source, now: number): void {
    const { key, free } = source;
    const watch = source.watch!;
    if (textOf(source, watch.stand) === textOf(source, watch.still) || (!free && now - watch.since < STILL_MS)) return;
    watch.still = watch.stand;
    const { stand } = watch;
    if (stand && 'hue' in stand) past = [{ key, stand }, ...past.filter((one) => one.key !== key || textOf(source, one.stand) !== textOf(source, stand))].slice(0, LAMP_COLOURS);
    if (free || now < watch.quiet) return;
    watch.changes = [...watch.changes.filter((at) => at > now - CHANGES_MS), now];
    if (watch.changes.length <= MOST_CHANGES) return;
    watch.changes = [];
    watch.quiet = now + QUIET_MS;
  }

  /** The clock is another one than was thought: nothing waits for a time that was. */
  function setRight(now: number): void {
    const jumped = seen !== null && Math.abs(now - seen) > JUMP_MS;
    seen = now;
    last = Math.min(last, now);
    for (const source of sources) {
      const { watch } = source;
      if (jumped) source.free = true;
      source.at = Math.min(source.at, now);
      if (!watch) continue;
      watch.since = Math.min(watch.since, now);
      watch.quiet = jumped ? -Infinity : Math.min(watch.quiet, now + QUIET_MS);
      watch.changes = jumped ? [] : watch.changes.filter((at) => at <= now);
    }
  }

  /** From when a source may be shown anew. */
  function from({ free, watch, at, gap }: Source, calm: boolean): number {
    if (free) return -Infinity;
    const before = watch ? Math.max(...sources.flatMap((source) => (source.watch ? [source.at] : []))) : at;
    return Math.max(before + gap, last + (calm ? CALM_GAP_MS : slow ? SLOW_GAP_MS : 0), watch?.quiet ?? -Infinity);
  }

  function step(now: LivePlan, next: Stand, began: number): void {
    const changed = sources.filter((source) => textOf(source, next[source.key]) !== textOf(source, lies[source.key]));
    const [before, first] = [on, changed.length === 0 || changed.some(({ free }) => free)];
    on = lookOf(now, next);
    lies = next;
    if (before === null && on === null) return;
    if (!first) {
      for (const source of changed) source.at = began;
      last = began;
    }
    // over tiles of glass every frame of a fade would be blurred anew
    deps.apply(on, !first && !now.calm && now.style.base !== 'glas' && deps.fades());
    const mine = (measuring = {});
    deps.drawn(() => {
      if (measuring !== mine) return;
      measuring = null;
      slow = deps.now() - began > SLOW_MS;
    });
  }

  /** Shows what counts now as far as that may be, and waits for the first moment that something else may. `anyway`: also under a finger. */
  function look(anyway = false): void {
    if (timer !== null) deps.clearTimeout(timer);
    timer = null;
    if (!plan || plan.draft || !deps.visible()) return;
    const [current, now] = [plan, deps.now()];
    setRight(now);
    askHouse(now);
    const times = [now + LOOK_MS];
    let next = lies;
    const sure: (() => void)[] = [];
    for (const source of sources) {
      const { key, watch } = source;
      let wanted: Shown | null = null;
      let heard = false;
      if (!watch) {
        const said = byClock(key, current, now);
        [wanted, heard] = [said.stand, said.heard];
        times.push(...said.times);
      } else if (known(source)) {
        settle(source, now);
        const still = textOf(source, watch.stand) === textOf(source, watch.still);
        [wanted, heard] = [still ? watch.stand : lies[key] ?? null, true];
        if (!still) times.push(watch.since + STILL_MS);
      }
      if (heard) sure.push(() => { if (textOf(source, wanted) === textOf(source, lies[key])) source.free = false; });
      if (textOf(source, wanted) === textOf(source, lies[key])) continue;
      const may = from(source, current.calm);
      if (may <= now) next = withStand(next, key, wanted);
      else times.push(may);
    }
    // the names of lamps are there from the first moment on, whatever they are
    const due = idOf(next) !== idOf(lies) || (on === null && (current.lamps?.length ?? 0) > 0);
    if (due && (anyway || !deps.touched())) step(current, next, now);
    for (const counted of sure) counted();
    timer = deps.setTimeout(() => { timer = null; look(); }, Math.min(...times.filter((at) => at > now)) - now);
    prepare();
  }

  /** The look with the one moment that is tried out and what comes with it, and all else of it fixed. */
  function triedOut({ draft, style, settings, dark, reads }: LivePlan): LiveShown | null {
    if (!draft || !tried) return null;
    const { layer, name, moment } = tried;
    const followed = followedIn(draft, style, resolveMode(settings.mode, dark));
    // of another layer than the one that counts nothing is to be seen
    if (!Object.hasOwn(followed, name) || followed[name] !== draft[layer]?.[name]) return null;
    if (!Object.hasOwn(followed[name]!.colours, moment)) return null;
    const values = withMoment(followed, name, moment);
    const step = liveStep({ style, settings, dark, live: { values }, ...(reads ? { reads } : {}) });
    return step && { id: ['trial', ...Object.entries(values).flat()].join(' '), tokens: step.tokens, seed: step.seed };
  }

  function lay(next: LiveShown | null): void {
    const before = on;
    on = next;
    if (before !== null || next !== null) deps.apply(next, false);
  }

  function stop(): void {
    plan = null;
    tried = null;
    for (const end of stops) end();
    stops = [];
    if (timer !== null) deps.clearTimeout(timer);
    timer = null;
    stopIdle?.();
    stopIdle = null;
    measuring = null;
    forget();
  }

  /** The page has the fixed look, and nothing that was worked out counts any more. */
  function forget(): void {
    on = null;
    lies = {};
    last = -Infinity;
    sources = [];
    Object.assign(lamp, { at: -Infinity, free: true });
    past = past.filter(({ key }) => key === lamp.key);
    ready.clear();
    begun = null;
    fixed = null;
  }

  return {
    plan(given) {
      const next = given && within(given);
      if (next && plan?.key === next.key) {
        const other = plan.calm !== next.calm;
        plan = next;
        if (other) look();
        return;
      }
      const before = on;
      const following = next && !next.draft ? sourcesOf(next) : [];
      if (next && (next.draft || following.length > 0)) {
        forget();
        if (!plan) stops = [deps.onVisible(() => { measuring = null; look(); }), deps.onRelease(() => look())];
        [plan, sources] = [next, following];
        look(true);
        if (next.draft) {
          on = before;
          lay(triedOut(next));
          return;
        }
        tried = null;
      } else stop();
      if (before !== null && on === null) deps.apply(null, false);
    },
    weather(state, dark) {
      weather = state.value;
      kept = dark;
      look();
    },
    lamp(device) {
      const now = deps.now();
      if (device && device.id !== lampId) {
        lampId = device.id;
        lamp.watch = unheard(now);
        past = past.filter(({ key }) => key !== lamp.key);
      }
      // how bright it is, for one, makes no difference here
      if (hear(lamp, lampNow(device), now)) look();
    },
    changed() {
      if (plan && deps.visible() && askHouse(deps.now())) look();
    },
    trial(what) {
      tried = what;
      if (plan?.draft) lay(triedOut(plan));
    },
    shown: () => on,
    stop,
  };
}

/** How long is waited where a browser does not say when it has nothing to do. */
const SPARE_MS = 200;

export type LivePage = Omit<LiveDeps, 'fades' | 'apply'> & { stop(): void };

/** The browser as a live look sees it, until `stop`: its clock, its spare time, and the fingers on the page. */
export function livePage(win: Window & typeof globalThis): LivePage {
  const { document: doc } = win;
  const released = new Set<() => void>();
  const over = new AbortController();
  const options = { capture: true, passive: true, signal: over.signal } as const;
  /** The pointers that are down, and the fingers: a finger that moves the page is no pointer any more, but it is still there. */
  const down = new Set<number>();
  let fingers = 0;
  let telling: number | null = null;

  const touched = (): boolean => down.size > 0 || fingers > 0;
  const tell = (): void => {
    if (touched() || telling !== null) return;
    // the tap itself goes first
    telling = win.setTimeout(() => {
      telling = null;
      if (!touched()) for (const run of [...released]) run();
    });
  };
  const up = ({ pointerId }: PointerEvent): void => { if (down.delete(pointerId)) tell(); };
  const count = ({ touches }: TouchEvent): void => {
    if (over.signal.aborted) return;
    const before = fingers;
    fingers = touches.length;
    if (before > 0) tell();
  };
  win.addEventListener('pointerdown', ({ pointerId }) => { down.add(pointerId); }, options);
  // a button that came up where the page did not hear it, such as over a menu of the browser
  win.addEventListener('pointermove', (event) => { if (event.buttons === 0) up(event); }, options);
  for (const type of ['pointerup', 'pointercancel'] as const) win.addEventListener(type, up, options);
  win.addEventListener('touchstart', (event) => {
    count(event);
    // an element that is taken off the page meanwhile is the only one that hears the end of its touch
    const [target] = event.composedPath();
    for (const type of ['touchend', 'touchcancel']) target?.addEventListener(type, count as (event: Event) => void, { passive: true });
  }, options);
  for (const type of ['touchend', 'touchcancel'] as const) win.addEventListener(type, count, options);
  const inSight = (): boolean => doc.visibilityState !== 'hidden';
  doc.addEventListener('visibilitychange', () => {
    if (inSight()) return;
    down.clear();
    fingers = 0;
  }, options);

  return {
    now: () => Date.now(),
    setTimeout: (run, ms) => win.setTimeout(run, ms),
    clearTimeout: (handle) => { win.clearTimeout(handle as number); },
    idle(run) {
      if (typeof win.requestIdleCallback === 'function') {
        const handle = win.requestIdleCallback(() => run());
        return () => win.cancelIdleCallback(handle);
      }
      const handle = win.setTimeout(run, SPARE_MS);
      return () => win.clearTimeout(handle);
    },
    visible: inSight,
    onVisible(run) {
      const seen = (): void => { if (inSight()) run(); };
      doc.addEventListener('visibilitychange', seen);
      return () => doc.removeEventListener('visibilitychange', seen);
    },
    touched,
    onRelease(run) {
      released.add(run);
      return () => { released.delete(run); };
    },
    // the first frame draws it, the second one begins when that is done
    drawn(run) { win.requestAnimationFrame(() => { win.requestAnimationFrame(() => run()); }); },
    stop() {
      over.abort();
      if (telling !== null) win.clearTimeout(telling);
      telling = null;
      down.clear();
      fingers = 0;
      released.clear();
    },
  };
}
