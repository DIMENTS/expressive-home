// The light of the screen of a wall tablet, where the kiosk app Fully Kiosk lets a page reach it: dimmed while the rest
// screen is there, nearly off at night, and as it was once somebody is there again. A web page alone cannot.

/** How bright the rest screen is: a part of the brightness, or not dimmed. */
export type RestBrightness = 'none' | 50 | 25 | 10;
/** The screen at night: nearly off, or as the rest screen of the day. */
export type NightScreen = 'dim' | 'none';
/** A trial of switching the screen off on this device: when, and whether it came back as it should. */
export interface OffTried { at: number; ok: boolean }
export interface ScreenSettings {
  rest: RestBrightness;
  night: NightScreen;
  /**
   * Off at night, instead of nearly off. It is kept beside nearly off, so that a page that does not know it does that,
   * and it counts only once a trial on this device worked.
   */
  off: boolean;
  /** While it is off, woken by motion. */
  motion: boolean;
  offTried: OffTried | null;
}

/** Nothing is dimmed until it is chosen: a tablet that had the kiosk app before stays as it was. */
export const defaultScreen = (): ScreenSettings => ({ rest: 'none', night: 'none', off: false, motion: false, offTried: null });

/** Whether the screen goes off at night: chosen beside nearly off, and tried on this device with success. */
export const offAtNight = (settings: ScreenSettings): boolean => settings.night === 'dim' && settings.off && settings.offTried?.ok === true;
export const REST_BRIGHTNESS: readonly RestBrightness[] = ['none', 50, 25, 10];
export const NIGHT_SCREENS: readonly NightScreen[] = ['dim', 'none'];

/** In the steps of Fully, 0 to 255; nearly off is the lowest step that still shows something. */
export const SCREEN_LEVELS = { 50: 128, 25: 64, 10: 26, dim: 1 } as const;
/** What Fully takes for "the brightness the tablet itself chooses". */
const OWN_CHOICE = -1;

/**
 * What the dashboard asks of Fully Kiosk; it gives a page more, which is not used. Switching the screen off and on, and
 * hearing that it came on, only with Off chosen and tried.
 */
export interface FullyScreen {
  getScreenBrightness(): number;
  setScreenBrightness(level: number): void;
  getScreenOn?(): boolean;
  /** With the page kept running, it goes on as it does with the screen on. */
  turnScreenOff?(keepAlive: boolean): void;
  turnScreenOn?(): void;
  /** Has Fully run the code in the page when the event happens. */
  bind?(event: string, code: string): void;
}

/** Whether Fully can switch the screen off and on, and tell whether it is on. */
export const canSwitch = (fully: FullyScreen | null): boolean =>
  typeof fully?.getScreenOn === 'function' && typeof fully.turnScreenOff === 'function' && typeof fully.turnScreenOn === 'function';

/** Fully Kiosk with its JavaScript interface on, or null: anything else gets nothing of this. */
export function fullyOf(target: Window): FullyScreen | null {
  try {
    const fully = (target as unknown as { fully?: Partial<FullyScreen> }).fully;
    return typeof fully?.getScreenBrightness === 'function' && typeof fully.setScreenBrightness === 'function' ? fully as FullyScreen : null;
  } catch {
    return null;
  }
}

/** What the screen should be: a brightness, or as it was (null); and on or off. */
export interface ScreenWanted { level: number | null; on: boolean }

/** What has a say in whether the screen is off. */
export interface OffNow {
  /** It can be switched off here: a page of the app on the hub, with Fully that can switch. */
  can: boolean;
  /** Something keeps it on a while: it was just woken, or a message just came. */
  lit: boolean;
  /** A trial of switching it off is going on: off whatever is shown, but not with danger. */
  trying: boolean;
}
const NOT_OFF: OffNow = { can: false, lit: false, trying: false };

const restLevel = (rest: RestBrightness): number | null => (rest === 'none' ? null : SCREEN_LEVELS[rest]);

/**
 * What the screen should be now. Having a look dims as the real thing would. Danger at night lights it as the rest screen
 * of the day, so the alarm can be seen; so does somebody who uses it at night, who is not dazzled. Off only at night on
 * the rest screen, with Off chosen and tried, without an alarm and while nothing keeps it lit; having a look is never
 * dark. While off it keeps the brightness of very dim, which it has when anything else switches it on.
 */
export function screenWanted(shown: 'none' | 'rest' | 'preview', look: 'day' | 'night', settings: ScreenSettings, danger: boolean, off: OffNow = NOT_OFF): ScreenWanted {
  const day = restLevel(settings.rest);
  let level: number | null;
  // used at night: a quarter at the most, whatever the rest screen of the day is
  if (shown === 'none') level = look === 'night' && settings.night === 'dim' ? day ?? SCREEN_LEVELS[25] : null;
  else if (look === 'day' || settings.night === 'none' || (shown === 'rest' && danger)) level = day;
  else level = SCREEN_LEVELS.dim;
  const dark = (off.trying && !danger) || (shown === 'rest' && look === 'night' && !danger && !off.lit && offAtNight(settings));
  return { level, on: !(off.can && dark) };
}

/** Where the brightness of before is kept, so that it comes back also after the page loaded anew while dimmed. */
export interface KeptBrightness { get(): string | null; set(value: string | null): void }

/** The clock of the page, for what the screen does by itself while it is off. */
export interface ScreenClock { now(): number; setTimeout(fn: () => void, ms: number): unknown; clearTimeout(handle: unknown): void }

/** What Fully runs in the page when the screen comes on: one fixed function of it, never text of anybody else. */
const SCREEN_ON_HOOK = '__ehScreenOn';
const SCREEN_ON_CODE = `typeof window.${SCREEN_ON_HOOK}==='function'&&window.${SCREEN_ON_HOOK}()`;
/** A screenOn this soon after the dashboard switched it on itself is its own. */
const OWN_ON_MS = 2000;
/** While it is off, how often it looks whether it came on without a word. */
const LOOK_MS = 60_000;

const pageClock: ScreenClock = { now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>) };

/**
 * Tells Fully only what changed. Every call is best effort: an old version, a tablet that does not allow it or a missing
 * licence of Fully throws, and then nothing else happens. The screen is switched on only when the dashboard switched it
 * off itself; that it came on otherwise (the power button, Fully itself) means somebody is there, and is told.
 */
export function createScreen(deps: { fully: FullyScreen | null; kept: KeptBrightness; target?: object; clock?: ScreenClock; woken?: () => void }) {
  const { fully, kept } = deps;
  const target = (deps.target ?? globalThis) as Record<string, unknown>;
  const clock = deps.clock ?? pageClock;
  const safely = <T>(call: () => T): T | undefined => { try { return call(); } catch { return undefined; } };
  const isLevel = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= OWN_CHOICE && value <= 255;
  const stored = Number(safely(() => kept.get()) ?? Number.NaN);
  /** The brightness of before, as long as the dashboard changed it. */
  let before: number | null = isLevel(stored) ? stored : null;
  /** What it told last. */
  let level: number | null = null;
  /** Whether what the tablet had at the start was looked at. */
  let looked = before !== null;
  const OWN_LEVELS: readonly number[] = Object.values(SCREEN_LEVELS);
  /** Whether the dashboard switched the screen off, and it did not come on since. */
  let off = false;
  /** Fully would not switch it off; asked again only once it was to be on in between. */
  let refused = false;
  /** When the dashboard switched it on itself. */
  let ownOn = Number.NEGATIVE_INFINITY;
  let looking: unknown = null;

  function stopLooking(): void {
    if (looking !== null) clock.clearTimeout(looking);
    looking = null;
  }

  /** It came on, and not by the dashboard: somebody is there. */
  function cameOn(): void {
    if (clock.now() - ownOn < OWN_ON_MS) return;
    off = false;
    stopLooking();
    deps.woken?.();
  }

  function lookAgain(): void {
    stopLooking();
    looking = clock.setTimeout(() => {
      looking = null;
      if (!off) return;
      if (safely(() => fully!.getScreenOn!()) === true) cameOn();
      else lookAgain();
    }, LOOK_MS);
  }

  function setLevel(wanted: number | null): void {
    if (!fully) return;
    if (!looked && wanted === null) {
      looked = true;
      // dimmed by a page before whose brightness of before was lost (storage wiped, another address): the tablet chooses again
      const now = safely(() => fully.getScreenBrightness());
      if (isLevel(now) && OWN_LEVELS.includes(now)) safely(() => fully.setScreenBrightness(OWN_CHOICE));
      return;
    }
    looked = true;
    if (wanted === null) {
      if (before === null) return;
      const back = before;
      safely(() => fully.setScreenBrightness(back));
      [before, level] = [null, null];
      safely(() => kept.set(null));
      return;
    }
    if (before === null) {
      // exactly one of the dashboard's own levels may be left by a page before: then the tablet chooses
      const now = safely(() => fully.getScreenBrightness());
      before = isLevel(now) && !OWN_LEVELS.includes(now) ? now : OWN_CHOICE;
      safely(() => kept.set(String(before)));
    }
    // never brighter than it was
    const next = before >= 0 ? Math.min(wanted, before) : wanted;
    const first = level === null;
    if (next !== level && !(first && next === before)) safely(() => fully.setScreenBrightness(next));
    level = next;
  }

  return {
    /** Whether the dashboard has the screen off. */
    get off() { return off; },
    apply(wanted: ScreenWanted): void {
      setLevel(wanted.level);
      if (wanted.on) refused = false;
      if (!fully || wanted.on === !off || refused) return;
      if (wanted.on) {
        off = false;
        stopLooking();
        ownOn = clock.now();
        safely(() => fully.turnScreenOn!());
        return;
      }
      if (!canSwitch(fully)) return;
      // what comes on after this is not the dashboard's own switching on, however soon after it
      ownOn = Number.NEGATIVE_INFINITY;
      // anew every time: a binding that something else took over is ours again
      target[SCREEN_ON_HOOK] = cameOn;
      if (typeof fully.bind === 'function') safely(() => fully.bind!('screenOn', SCREEN_ON_CODE));
      let done = false;
      safely(() => { fully.turnScreenOff!(true); done = true; });
      refused = !done;
      if (!done) return;
      off = true;
      lookAgain();
    },
    /** Whether the screen is on, where Fully can tell. */
    isOn(): boolean | null {
      if (!canSwitch(fully)) return null;
      const on = safely(() => fully!.getScreenOn!());
      return typeof on === 'boolean' ? on : null;
    },
    stop(): void {
      stopLooking();
      if (target[SCREEN_ON_HOOK] === cameOn) delete target[SCREEN_ON_HOOK];
    },
  };
}
