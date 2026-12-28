import { afterEach, expect, test, vi } from 'vitest';
import { canSwitch, createScreen, defaultScreen, fullyOf, screenWanted, SCREEN_LEVELS, type FullyScreen, type ScreenSettings } from '../../src/wall/screen';

afterEach(() => { vi.useRealTimers(); });

const SETTINGS: ScreenSettings = { ...defaultScreen(), rest: 25, night: 'dim' };

function fakeFully(brightness = 180) {
  const calls: string[] = [];
  const fully: FullyScreen = {
    getScreenBrightness: vi.fn(() => brightness),
    setScreenBrightness: vi.fn((level: number) => { calls.push(`level ${level}`); }),
  };
  return { fully, calls };
}

function memory(start: string | null = null) {
  let value = start;
  return { get: () => value, set: (next: string | null) => { value = next; }, peek: () => value };
}

test('nothing is dimmed until it is chosen, so a tablet that had Fully before stays as it was', () => {
  expect(defaultScreen()).toEqual({ rest: 'none', night: 'none', off: false, motion: false, offTried: null });
  expect(screenWanted('rest', 'day', defaultScreen(), false)).toEqual({ level: null, on: true });
  expect(screenWanted('rest', 'night', defaultScreen(), false)).toEqual({ level: null, on: true });
});

test('what the screen should be: dimmed at rest, nearly off at night, as it was when nobody rests it', () => {
  expect(screenWanted('none', 'day', SETTINGS, false)).toEqual({ level: null, on: true });
  expect(screenWanted('rest', 'day', SETTINGS, false)).toEqual({ level: SCREEN_LEVELS[25], on: true });
  expect(screenWanted('rest', 'night', SETTINGS, false)).toEqual({ level: SCREEN_LEVELS.dim, on: true });
  // not dimming the night: as the rest screen of the day
  expect(screenWanted('rest', 'night', { ...defaultScreen(), rest: 50, night: 'none' }, false)).toEqual({ level: SCREEN_LEVELS[50], on: true });
  expect(screenWanted('rest', 'day', { ...defaultScreen(), rest: 'none', night: 'dim' }, false)).toEqual({ level: null, on: true });
  // used at night: as bright as the rest screen of the day, not as bright as by day
  expect(screenWanted('none', 'night', SETTINGS, false)).toEqual({ level: SCREEN_LEVELS[25], on: true });
});

test('danger at night lights the screen as the rest screen of the day; having a look dims as the real thing', () => {
  expect(screenWanted('rest', 'night', { ...defaultScreen(), rest: 10, night: 'dim' }, true)).toEqual({ level: SCREEN_LEVELS[10], on: true });
  expect(screenWanted('preview', 'night', SETTINGS, false)).toEqual({ level: SCREEN_LEVELS.dim, on: true });
  expect(screenWanted('preview', 'day', SETTINGS, false)).toEqual({ level: SCREEN_LEVELS[25], on: true });
});

test('the screen remembers the brightness of before, dims, and gives it back once', () => {
  const { fully, calls } = fakeFully(180);
  const kept = memory();
  const screen = createScreen({ fully, kept });
  screen.apply({ level: 64, on: true });
  screen.apply({ level: 64, on: true });
  expect([calls, kept.peek()]).toEqual([['level 64'], '180']);
  screen.apply({ level: 1, on: true });
  screen.apply({ level: null, on: true });
  expect(calls).toEqual(['level 64', 'level 1', 'level 180']);
  expect(kept.peek()).toBeNull();
  screen.apply({ level: null, on: true });
  expect(calls).toHaveLength(3);
});

test('a brightness of before that is not above what the dashboard dims to is none: then the tablet chooses its own', () => {
  const { fully, calls } = fakeFully(64);
  const screen = createScreen({ fully, kept: memory() });
  screen.apply({ level: 64, on: true });
  screen.apply({ level: null, on: true });
  expect(calls).toEqual(['level 64', 'level -1']);
});

test('after the page loaded anew while dimmed, the brightness of before still comes back', () => {
  const { fully, calls } = fakeFully(64);
  const screen = createScreen({ fully, kept: memory('180') });
  screen.apply({ level: 64, on: true });
  screen.apply({ level: null, on: true });
  expect(calls.at(-1)).toBe('level 180');
  // and woken up at once after loading
  const again = fakeFully(64);
  createScreen({ fully: again.fully, kept: memory('200') }).apply({ level: null, on: true });
  expect(again.calls).toEqual(['level 200']);
});

test('Fully that refuses breaks nothing; without Fully nothing is asked', () => {
  const { fully } = fakeFully();
  fully.setScreenBrightness = () => { throw new Error('no permission'); };
  const screen = createScreen({ fully, kept: memory() });
  expect(() => { screen.apply({ level: 64, on: true }); screen.apply({ level: null, on: true }); }).not.toThrow();
  const none = createScreen({ fully: null, kept: memory() });
  expect(() => none.apply({ level: 64, on: true })).not.toThrow();
});

test('Fully is there only with the functions the dashboard uses', () => {
  const { fully } = fakeFully();
  expect(fullyOf({ fully } as never)).toBe(fully);
  expect(fullyOf({} as never)).toBeNull();
  expect(fullyOf({ fully: { setScreenBrightness: () => {} } } as never)).toBeNull();
  expect(fullyOf({ get fully() { throw new Error('x'); } } as never)).toBeNull();
});

// ----- after the independent check -----

test('a brightness of before below the dashboard\'s own is kept, and the screen is never dimmed upwards', () => {
  const { fully, calls } = fakeFully(100);
  const screen = createScreen({ fully, kept: memory() });
  screen.apply({ level: SCREEN_LEVELS[50], on: true });
  screen.apply({ level: null, on: true });
  expect(calls).toEqual(['level 100']);
  const dimmer = fakeFully(100);
  const other = createScreen({ fully: dimmer.fully, kept: memory() });
  other.apply({ level: SCREEN_LEVELS[25], on: true });
  other.apply({ level: null, on: true });
  expect(dimmer.calls).toEqual(['level 64', 'level 100']);
});

test('what is exactly one of the dashboard\'s own levels, without anything kept, is given back to the tablet once', () => {
  const left = fakeFully(SCREEN_LEVELS.dim);
  const screen = createScreen({ fully: left.fully, kept: memory() });
  screen.apply({ level: null, on: true });
  screen.apply({ level: null, on: true });
  expect(left.calls).toEqual(['level -1']);
  const own = fakeFully(90);
  createScreen({ fully: own.fully, kept: memory() }).apply({ level: null, on: true });
  expect(own.calls).toEqual([]);
});

test('used at night with no dimmed rest screen chosen, it is a quarter, never the full brightness', () => {
  expect(screenWanted('none', 'night', { ...defaultScreen(), rest: 'none', night: 'dim' }, false)).toEqual({ level: SCREEN_LEVELS[25], on: true });
});

// ----- the screen off at night -----

const OFF: ScreenSettings = { ...defaultScreen(), rest: 25, night: 'dim', off: true, offTried: { at: 1, ok: true } };
const CAN = { can: true, lit: false, trying: false };

/** Fully Kiosk that can switch the screen too; what was bound runs in the page when it happens, as Fully does. */
function switchingFully(brightness = 180) {
  const calls: string[] = [];
  const bound = new Map<string, string>();
  const target: Record<string, unknown> = {};
  let on = true;
  const fire = (event: string): void => { const code = bound.get(event); if (code !== undefined) new Function('window', code)(target); };
  const fully: FullyScreen = {
    getScreenBrightness: () => brightness,
    setScreenBrightness: (level: number) => { calls.push(`level ${level}`); },
    getScreenOn: () => { calls.push('ask'); return on; },
    turnScreenOff: (keepAlive: boolean) => { calls.push(`off ${keepAlive}`); on = false; },
    turnScreenOn: () => { calls.push('on'); on = true; fire('screenOn'); },
    bind: (event: string, code: string) => { calls.push(`bind ${event}`); bound.set(event, code); },
  };
  return {
    fully, calls, target,
    /** The power button of the tablet. */
    press: () => { on = true; fire('screenOn'); },
    /** Fully switched it itself, and told nobody. */
    set: (next: boolean) => { on = next; },
  };
}

function switching(f: ReturnType<typeof switchingFully>, woken: () => void = () => {}) {
  return createScreen({ fully: f.fully, kept: memory(), target: f.target, woken, clock: { now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>) } });
}

test('off only at night, with Off chosen and tried, on the night image, without an alarm, and not just woken', () => {
  expect(screenWanted('rest', 'night', OFF, false, CAN)).toEqual({ level: SCREEN_LEVELS.dim, on: false });
  // anything else keeps it on, as bright as very dim would have it
  expect(screenWanted('rest', 'day', OFF, false, CAN)).toEqual({ level: SCREEN_LEVELS[25], on: true });
  expect(screenWanted('none', 'night', OFF, false, CAN)).toEqual({ level: SCREEN_LEVELS[25], on: true });
  expect(screenWanted('rest', 'night', OFF, true, CAN)).toEqual({ level: SCREEN_LEVELS[25], on: true });
  expect(screenWanted('rest', 'night', OFF, false, { ...CAN, lit: true })).toEqual({ level: SCREEN_LEVELS.dim, on: true });
  // having a look at the night is never dark: who looks would stand in the dark at once
  expect(screenWanted('preview', 'night', OFF, false, CAN)).toEqual({ level: SCREEN_LEVELS.dim, on: true });
  // where it cannot be switched off, without a trial that worked, or without Off: very dim
  expect(screenWanted('rest', 'night', OFF, false, { ...CAN, can: false })).toEqual({ level: SCREEN_LEVELS.dim, on: true });
  expect(screenWanted('rest', 'night', { ...OFF, offTried: { at: 1, ok: false } }, false, CAN)).toEqual({ level: SCREEN_LEVELS.dim, on: true });
  expect(screenWanted('rest', 'night', { ...OFF, off: false }, false, CAN)).toEqual({ level: SCREEN_LEVELS.dim, on: true });
  expect(screenWanted('rest', 'night', OFF, false)).toEqual({ level: SCREEN_LEVELS.dim, on: true });
});

test('a trial is off whatever is shown, but only where the screen can be switched off', () => {
  expect(screenWanted('none', 'day', defaultScreen(), false, { ...CAN, trying: true })).toEqual({ level: null, on: false });
  expect(screenWanted('none', 'day', defaultScreen(), false, { ...CAN, can: false, trying: true })).toEqual({ level: null, on: true });
  // an alarm at night is seen, trial or not
  expect(screenWanted('none', 'night', defaultScreen(), true, { ...CAN, trying: true }).on).toBe(true);
});

test('Fully can switch the screen only with all three of its handlings', () => {
  const { fully } = switchingFully();
  expect(canSwitch(fully)).toBe(true);
  for (const name of ['getScreenOn', 'turnScreenOff', 'turnScreenOn'] as const) expect(canSwitch({ ...fully, [name]: undefined })).toBe(false);
  expect(canSwitch(fakeFully().fully)).toBe(false);
  expect(canSwitch(null)).toBe(false);
});

test('without Off the dashboard asks nothing new of Fully: only the brightness, as before', () => {
  const f = switchingFully();
  const screen = switching(f);
  for (const level of [64, 1, null, 64, null]) screen.apply({ level, on: true });
  expect(f.calls.every((call) => call.startsWith('level '))).toBe(true);
  expect(screen.off).toBe(false);
});

test('off: first the brightness, then off with the page kept running; on: first the brightness, then on; only what changes', () => {
  const f = switchingFully(180);
  const screen = switching(f);
  screen.apply({ level: 1, on: false });
  screen.apply({ level: 1, on: false });
  expect(f.calls).toEqual(['level 1', 'bind screenOn', 'off true']);
  expect(screen.off).toBe(true);
  screen.apply({ level: 64, on: true });
  screen.apply({ level: 64, on: true });
  expect(f.calls.slice(3)).toEqual(['level 64', 'on']);
  expect(screen.off).toBe(false);
});

test('it switches on only what it switched off itself', () => {
  const f = switchingFully();
  const screen = switching(f);
  screen.apply({ level: 64, on: true });
  // Fully switched it off by its own timer
  f.set(false);
  screen.apply({ level: 64, on: true });
  screen.apply({ level: null, on: true });
  expect(f.calls.filter((call) => !call.startsWith('level '))).toEqual([]);
});

test('the power button wakes it: told once, and the next wish to be off switches it off again', () => {
  const f = switchingFully();
  const woken = vi.fn();
  const screen = switching(f, woken);
  screen.apply({ level: 1, on: false });
  f.press();
  expect([woken.mock.calls.length, screen.off]).toEqual([1, false]);
  screen.apply({ level: 1, on: true });
  // nothing to switch on: it is on
  expect(f.calls.filter((call) => call === 'on')).toEqual([]);
  screen.apply({ level: 1, on: false });
  expect(f.calls.filter((call) => call.startsWith('off '))).toHaveLength(2);
});

test('its own switching on is no touch: a screenOn within two seconds of it is the dashboard itself', () => {
  vi.useFakeTimers();
  const f = switchingFully();
  const woken = vi.fn();
  const screen = switching(f, woken);
  screen.apply({ level: 1, on: false });
  screen.apply({ level: 1, on: true });
  vi.advanceTimersByTime(1500);
  f.press();
  expect(woken).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1000);
  // Fully switched it off and on itself: somebody is there
  f.press();
  expect(woken).toHaveBeenCalledTimes(1);
});

test('once the dashboard switched it off again, a screenOn is somebody, however soon after its own switching on', () => {
  vi.useFakeTimers();
  const f = switchingFully();
  const woken = vi.fn();
  const screen = switching(f, woken);
  screen.apply({ level: 1, on: false });
  // an alarm that was over at once
  screen.apply({ level: 1, on: true });
  vi.advanceTimersByTime(500);
  screen.apply({ level: 1, on: false });
  vi.advanceTimersByTime(500);
  f.press();
  expect([woken.mock.calls.length, screen.off]).toEqual([1, false]);
});

test('while it is off it looks once a minute whether it came on without a word, and stops looking when it is on', () => {
  vi.useFakeTimers();
  const f = switchingFully();
  // a binding that never comes
  f.fully.bind = () => {};
  const woken = vi.fn();
  const screen = switching(f, woken);
  screen.apply({ level: 1, on: false });
  vi.advanceTimersByTime(59_000);
  expect(f.calls.filter((call) => call === 'ask')).toEqual([]);
  vi.advanceTimersByTime(1000);
  expect([f.calls.filter((call) => call === 'ask').length, woken.mock.calls.length]).toEqual([1, 0]);
  f.set(true);
  vi.advanceTimersByTime(60_000);
  expect([woken.mock.calls.length, screen.off]).toEqual([1, false]);
  vi.advanceTimersByTime(10 * 60_000);
  expect(f.calls.filter((call) => call === 'ask')).toHaveLength(2);
  expect(vi.getTimerCount()).toBe(0);
});

test('it says whether the screen is on, where Fully can tell; stopped, it looks no more', () => {
  vi.useFakeTimers();
  const f = switchingFully();
  const screen = switching(f);
  expect(screen.isOn()).toBe(true);
  f.set(false);
  expect(screen.isOn()).toBe(false);
  expect(switching({ ...f, fully: { ...f.fully, getScreenOn: () => { throw new Error('x'); } } }).isOn()).toBeNull();
  expect(createScreen({ fully: fakeFully().fully, kept: memory() }).isOn()).toBeNull();
  expect(createScreen({ fully: null, kept: memory() }).isOn()).toBeNull();
  screen.apply({ level: 1, on: false });
  screen.stop();
  expect(vi.getTimerCount()).toBe(0);
  f.press();
  expect(f.target['__ehScreenOn']).toBeUndefined();
});

test('Fully that cannot switch breaks nothing, and a screen it did not switch off is not switched on', () => {
  const f = switchingFully();
  let tried = 0;
  f.fully.turnScreenOff = () => { tried += 1; throw new Error('no licence'); };
  const screen = switching(f);
  expect(() => screen.apply({ level: 1, on: false })).not.toThrow();
  // asked once, not at every drawing
  screen.apply({ level: 1, on: false });
  expect([screen.off, tried]).toEqual([false, 1]);
  screen.apply({ level: 64, on: true });
  expect(f.calls.filter((call) => call === 'on')).toEqual([]);
  // asked again the next time it should be off
  screen.apply({ level: 1, on: false });
  expect(tried).toBe(2);
  // without Fully, nothing at all
  expect(() => createScreen({ fully: null, kept: memory() }).apply({ level: 1, on: false })).not.toThrow();
});
