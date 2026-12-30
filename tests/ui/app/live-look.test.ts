// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Follow } from '../../../src/theme/live-doc';
import { dangerStandsOut } from '../../../src/theme/legible';
import type { LiveValue } from '../../../src/theme/live-file';
import * as liveModule from '../../../src/theme/live';
import { BUILT_IN } from '../../../src/theme/look';
import { computeLook, styleOf } from '../../../src/theme/styles';
import { livePage, type LivePlan } from '../../../src/ui/app/live-look';
import { HOUR, MINUTE, SECOND, at, lamp, page, read, sunny, type Step } from '../../helpers/live-page';

vi.mock('../../../src/theme/live', async (real) => {
  const all = await real<typeof liveModule>();
  return { ...all, liveStep: vi.fn(all.liveStep) };
});
const { lampSeed, liveStep, mixGround } = liveModule;
/** How often a look was worked out. */
const worked = (): number => vi.mocked(liveStep).mock.calls.length;

const SKY: LiveValue = { source: 'sky', colours: { night: '#2b4c8c', morning: '#e08a4f', day: '#5aa9e6', evening: '#a4588c' } };
const skyFollow: Follow = { value: SKY, lamp: null, place: 'house' };
const lampFollow = (deviceId = 'lamp-1'): Follow => ({ value: { source: 'lamp', colours: {}, slot: 'lamp' }, lamp: { deviceId }, place: 'house' });

const style = (id: string): LivePlan['style'] => styleOf(BUILT_IN.find((file) => file.id === id)!);
const planOf = (more: Partial<LivePlan> = {}): LivePlan => ({
  key: 'a', style: style('rustig'), settings: { seed: '#3b6939', mode: 'light', density: 'comfortable' }, dark: false, follow: skyFollow, values: {}, onPage: [], calm: false, ...more,
});

/** Passes the time while the weather is heard every ten minutes, as the page does. */
function pass(on: ReturnType<typeof page>, until: string): void {
  while (on.now() < at(until)) {
    on.wait(Math.min(10 * MINUTE, at(until) - on.now()));
    on.hear();
  }
}

const gaps = (steps: readonly Step[]): number[] => steps.slice(1).map((step, i) => at(step.at) - at(steps[i]!.at));

beforeEach(() => { vi.mocked(liveStep).mockClear(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

test('a sunrise is eighteen steps, five minutes apart, and outside it there is none', () => {
  const on = page('05:00');
  on.live.plan(planOf());
  expect(on.steps).toEqual([]);
  on.hear();
  expect(on.steps.map(({ at: time, id, fade }) => [time, id, fade])).toEqual([['05:00:00', 'sky night', false]]);
  pass(on, '12:00');
  const steps = on.steps.slice(1);
  expect(steps).toHaveLength(18);
  expect([steps[0]!.at, steps[8]!.at, steps[17]!.at]).toEqual(['06:50:00', '07:30:00', '08:15:00']);
  expect(gaps(steps).every((gap) => gap === 5 * MINUTE)).toBe(true);
  expect([steps[0]!.id, steps[8]!.id, steps[9]!.id, steps[17]!.id]).toEqual(['sky night>morning 1', 'sky morning', 'sky morning>day 1', 'sky day']);
  expect(steps.every((step) => step.fade)).toBe(true);
  expect(on.live.shown()).toBe(steps[17]!.shown);
  // each step is what the colours of that moment give
  const plan = planOf();
  const day = liveStep({ ...plan, live: { seed: SKY.colours['day']! } })!;
  expect(on.live.shown()).toMatchObject({ tokens: day.tokens, seed: day.seed });
  expect(on.timers.size).toBe(1);
});

test('a moment without a colour of its own is the fixed look', () => {
  const on = page('07:26');
  const { day: _day, ...rest } = SKY.colours;
  on.live.plan(planOf({ follow: { ...skyFollow, value: { ...SKY, colours: rest } } }));
  on.hear();
  pass(on, '12:00');
  expect(on.ids().slice(-3)).toEqual(['sky morning>day 7', 'sky morning>day 8', null]);
  expect(on.live.shown()).toBeNull();
  pass(on, '17:00');
  expect(on.ids().at(-1)).toBe('sky day>evening 3');
  expect(on.steps.at(-1)!.fade).toBe(true);
});

test('a step that cannot be read is the fixed look', () => {
  const on = page('07:30');
  on.hear();
  on.live.plan(planOf({ reads: () => false }));
  expect([on.steps, on.live.shown()]).toEqual([[], null]);
  pass(on, '08:30');
  expect(on.steps).toEqual([]);
});

test('a value of a theme goes along with the sky; a moment it has no colour for has the value of that look', () => {
  const NIGHT = 'linear-gradient(180deg, #0b1d45 0%, #23304f 100%)';
  const values: LivePlan['values'] = { 'page-bg': { source: 'sky', colours: { night: NIGHT, morning: '#f2c9ae' } }, 'tile-bg': { source: 'weather', colours: { sun: '#ffffff' } } };
  const settings = { seed: '#3b6939', mode: 'dark', density: 'comfortable' } as const;
  const on = page('06:00');
  on.live.plan(planOf({ follow: null, values, settings, dark: true }));
  on.hear();
  expect(on.live.shown()!.tokens['--page-bg']).toBe(NIGHT);
  const fixed = computeLook(style('rustig'), settings, true);
  expect(on.live.shown()!.tokens['--tile-bg']).toBe(fixed['--tile-bg']);
  expect(on.live.shown()!.tokens['--c-primary']).toBe(fixed['--c-primary']);

  const both = page('07:55');
  both.live.plan(planOf({ values }));
  both.hear();
  pass(both, '08:10');
  const { style: base, settings: light } = planOf();
  const live = liveStep({ style: base, settings: light, dark: false, live: { seed: [['#e08a4f', 1 / 9], ['#5aa9e6', 8 / 9]] } })!.tokens;
  expect(both.live.shown()!.id).toBe('sky morning>day 8');
  expect(both.live.shown()!.tokens['--page-bg']).toBe(mixGround('#f2c9ae', live['--page-bg']!, 8 / 9, live));
  pass(both, '08:20');
  expect(both.live.shown()!.tokens['--page-bg']).toBe(live['--page-bg']);
});

test('a red lamp makes no tile look like an alarm: neither one that is on nor a flow', () => {
  for (const id of ['rustig', 'uitbundig']) {
    const on = page('12:00');
    on.live.plan(planOf({ style: style(id), follow: lampFollow() }));
    on.live.lamp(lamp(345));
    const { tokens } = on.live.shown()!;
    expect(tokens['--c-primary']).not.toBe(computeLook(style(id), planOf().settings, false)['--c-primary']);
    for (const tile of ['--tile-on-bg', '--flow-bg']) expect(dangerStandsOut({ ...tokens, '--tile-bg': tokens[tile]! }), `${id} ${tile}`).toBe(true);
  }
});

test('a lamp counts when it stood still for two seconds, and at most every ten seconds', () => {
  const on = page('12:00');
  on.live.plan(planOf({ follow: lampFollow() }));
  expect(on.steps).toEqual([]);
  on.live.lamp(lamp(270));
  expect(on.steps).toMatchObject([{ at: '12:00:00', id: 'lamp 270 2', fade: false }]);
  expect(on.live.shown()!.seed).toBe(lampSeed({ hue: 270, strength: 2 }));
  // brighter or fuller within the same step, or a degree further: nothing to do
  on.wait(MINUTE);
  on.live.lamp(lamp(272, { saturation: 0.9 }));
  on.wait(MINUTE);
  expect(on.steps).toHaveLength(1);
  on.to('12:03');
  // along a colour wheel
  for (const hue of [240, 210, 180, 150, 120]) { on.live.lamp(lamp(hue)); on.wait(1500); }
  expect(on.steps).toHaveLength(1);
  on.wait(SECOND);
  expect(on.steps.slice(1)).toMatchObject([{ at: '12:03:08', id: 'lamp 120 2', fade: true }]);
  // the next one waits for its ten seconds, and one that came to nothing is none
  on.live.lamp(lamp(30));
  on.to('12:03:17');
  expect(on.steps).toHaveLength(2);
  on.to('12:03:18');
  expect(on.steps.slice(2)).toMatchObject([{ at: '12:03:18', id: 'lamp 30 2' }]);
  on.wait(MINUTE);
  on.live.lamp(lamp(60));
  on.wait(SECOND);
  on.live.lamp(lamp(30));
  on.wait(MINUTE);
  expect(on.steps).toHaveLength(3);
  // a lamp that was the same for hours changes like any other
  on.to('19:00');
  on.live.lamp(lamp(90));
  expect(on.steps).toHaveLength(3);
  on.wait(MINUTE);
  expect(on.steps.slice(3)).toMatchObject([{ at: '19:00:02', id: 'lamp 90 2', fade: true }]);
});

test('while a lamp moves nothing is shown of what it was in between', () => {
  const on = page('12:00');
  on.live.plan(planOf({ follow: lampFollow() }));
  on.live.lamp(lamp(270));
  on.wait(MINUTE);
  on.live.lamp(lamp(120));
  on.wait(3 * SECOND);
  on.live.lamp(lamp(30));
  on.wait(8 * SECOND);
  // a second before the one of before may be shown
  on.live.lamp(lamp(60));
  on.wait(MINUTE);
  expect(on.ids()).toEqual(['lamp 270 2', 'lamp 120 2', 'lamp 60 2']);
  expect(on.steps.at(-1)!.at).toBe('12:01:13');
});

test('after a slow step a lamp counts at most once a minute, until a step is faster again', () => {
  const on = page('12:00');
  on.live.plan(planOf({ follow: lampFollow() }));
  on.live.lamp(lamp(0));
  on.wait(MINUTE);
  on.frame(101);
  on.live.lamp(lamp(30));
  on.wait(12 * SECOND);
  on.frame(100);
  on.live.lamp(lamp(60));
  on.wait(MINUTE);
  on.live.lamp(lamp(90));
  on.wait(MINUTE);
  expect(on.steps.map((step) => [step.at, step.id])).toEqual([['12:00:00', 'lamp 0 2'], ['12:01:02', 'lamp 30 2'], ['12:02:02', 'lamp 60 2'], ['12:02:14', 'lamp 90 2']]);
});

test('six changes of a lamp in two minutes are followed; at the seventh it is quiet for five minutes, and then what is there counts', () => {
  const on = page('12:00');
  on.live.plan(planOf({ follow: lampFollow() }));
  on.live.lamp(lamp(0));
  on.wait(10 * MINUTE);
  for (let i = 1; i <= 7; i += 1) { on.live.lamp(lamp(i * 15)); on.wait(15 * SECOND); }
  expect(on.ids()).toEqual([0, 15, 30, 45, 60, 75, 90].map((hue) => `lamp ${hue} 2`));
  // it goes on all the while
  for (let i = 8; i <= 26; i += 1) { on.live.lamp(lamp(i * 15)); on.wait(15 * SECOND); }
  expect(on.steps).toHaveLength(7);
  // quiet began at the seventh, two seconds after 12:11:30
  on.to('12:16:31');
  expect(on.steps).toHaveLength(7);
  on.to('12:16:32');
  expect(on.steps.slice(7)).toMatchObject([{ at: '12:16:32', id: 'lamp 30 2' }]);
  // and it starts counting anew
  for (let i = 1; i <= 6; i += 1) { on.live.lamp(lamp(i * 15)); on.wait(15 * SECOND); }
  expect(on.steps).toHaveLength(14);
  // seven changes with time in between are no flicker
  on.wait(10 * MINUTE);
  const before = on.steps.length;
  for (let i = 1; i <= 9; i += 1) { on.live.lamp(lamp(180 + i * 15)); on.wait(25 * SECOND); }
  expect(on.steps).toHaveLength(before + 9);
});

test('a page that draws sparingly has at most a step every quarter of an hour, also of the sky, and never fades', () => {
  const on = page('06:00');
  on.live.plan(planOf({ calm: true }));
  on.hear();
  pass(on, '12:00');
  expect(on.times().slice(1)).toEqual(['06:50:00', '07:05:00', '07:20:00', '07:35:00', '07:50:00', '08:05:00', '08:20:00']);
  expect(on.ids().at(-1)).toBe('sky day');
  expect(on.steps.some((step) => step.fade)).toBe(false);

  const other = page('12:00');
  other.live.plan(planOf({ follow: lampFollow(), calm: true }));
  other.live.lamp(lamp(0));
  for (let i = 1; i <= 40; i += 1) { other.live.lamp(lamp(i * 15)); other.wait(MINUTE); }
  expect(Math.min(...gaps(other.steps.slice(1)))).toBeGreaterThanOrEqual(15 * MINUTE);
  expect(other.steps).toHaveLength(4);
});

test('nothing happens under a finger; when the last one is up the newest counts at once', () => {
  const on = page('06:40');
  on.live.plan(planOf());
  on.hear();
  on.down();
  on.down();
  pass(on, '07:03');
  on.up();
  expect(on.steps).toHaveLength(1);
  on.up();
  expect(on.steps.slice(1)).toMatchObject([{ at: '07:03:00', id: 'sky night>morning 3', fade: true }]);
  // still no more than one in five minutes
  pass(on, '07:20');
  expect(on.times().slice(2)).toEqual(['07:08:00', '07:13:00', '07:18:00']);
  // a finger without anything to do for it does nothing
  on.down();
  on.up();
  expect(on.steps).toHaveLength(5);

  const other = page('12:00');
  other.live.plan(planOf({ follow: lampFollow() }));
  other.live.lamp(lamp(0));
  other.wait(MINUTE);
  other.down();
  for (const hue of [30, 60, 90]) { other.live.lamp(lamp(hue)); other.wait(5 * SECOND); }
  other.live.lamp(lamp(120));
  other.wait(SECOND);
  other.up();
  // that one has not stood still yet
  expect(other.steps).toHaveLength(1);
  other.wait(SECOND);
  expect(other.steps.slice(1)).toMatchObject([{ id: 'lamp 120 2' }]);
});

test('another look is shown at once, also under a finger: the page changes anyway', () => {
  const on = page('07:30');
  on.hear();
  on.down();
  on.live.plan(planOf());
  expect(on.steps).toMatchObject([{ id: 'sky morning', fade: false }]);
  on.live.plan(planOf({ key: 'b', settings: { seed: '#8b4a2b', mode: 'dark', density: 'comfortable' } }));
  expect(on.steps.slice(1)).toMatchObject([{ id: 'sky morning', fade: false }]);
  expect(on.steps[1]!.shown!.tokens['--c-surface']).not.toBe(on.steps[0]!.shown!.tokens['--c-surface']);
});

test('a page out of sight does nothing, and back in sight it has what counts then in one go', () => {
  const on = page('06:00');
  on.live.plan(planOf());
  on.hear();
  on.rest();
  on.see(false);
  pass(on, '06:55');
  expect([on.steps.length, on.timers.size, on.rest()]).toEqual([1, 0, 0]);
  on.see(true);
  expect(on.steps.slice(1)).toMatchObject([{ at: '06:55:00', id: 'sky night>morning 2', fade: true }]);
  // away for more than an hour: no fade
  on.see(false);
  pass(on, '08:30');
  on.see(true);
  expect(on.steps.slice(2)).toMatchObject([{ at: '08:30:00', id: 'sky day', fade: false }]);
  // a lamp that changed meanwhile, however often
  const other = page('12:00');
  other.live.plan(planOf({ follow: lampFollow() }));
  other.live.lamp(lamp(0));
  other.see(false);
  for (let i = 1; i <= 12; i += 1) { other.live.lamp(lamp(i * 15)); other.wait(5 * SECOND); }
  expect([other.steps.length, other.timers.size]).toEqual([1, 0]);
  other.see(true);
  expect(other.steps.slice(1)).toMatchObject([{ id: 'lamp 180 2' }]);
});

test('a step that was put on the page just before it went out of sight says nothing about how fast it is', () => {
  const on = page('12:00');
  on.live.plan(planOf({ follow: lampFollow() }));
  on.live.lamp(lamp(0));
  on.wait(MINUTE);
  on.frame(20 * SECOND);
  on.live.lamp(lamp(30));
  on.wait(2 * SECOND);
  on.see(false);
  on.wait(15 * SECOND);
  on.see(true);
  on.wait(13 * SECOND);
  on.live.lamp(lamp(60));
  on.wait(MINUTE);
  expect(on.steps.map((step) => [step.at, step.id])).toEqual([['12:00:00', 'lamp 0 2'], ['12:01:02', 'lamp 30 2'], ['12:01:32', 'lamp 60 2']]);
});

test('a clock that jumps by more than an hour gives what counts then, without a fade or a wait', () => {
  const on = page('07:00');
  on.live.plan(planOf());
  on.hear();
  pass(on, '07:10');
  on.put('17:30');
  on.hear();
  expect(on.steps.at(-1)).toMatchObject({ at: '17:30:00', id: 'sky evening', fade: false });
  // back, after which nothing waits for a time that was
  on.put('07:16');
  on.hear();
  expect(on.steps.at(-1)).toMatchObject({ at: '07:16:00', id: 'sky night>morning 6', fade: false });
  pass(on, '07:21');
  expect(on.steps.at(-1)).toMatchObject({ at: '07:20:00', id: 'sky night>morning 7', fade: true });
  // a little back, as when the clock is set right
  on.put('07:16');
  on.hear();
  pass(on, '07:42');
  expect(on.steps.at(-1)).toMatchObject({ at: '07:40:00', id: 'sky morning>day 2' });

  const other = page('12:00');
  other.live.plan(planOf({ follow: lampFollow() }));
  other.live.lamp(lamp(0));
  other.wait(MINUTE);
  other.live.lamp(lamp(30));
  other.wait(5 * SECOND);
  other.put('09:00');
  other.live.lamp(lamp(60));
  expect(other.steps.at(-1)).toMatchObject({ at: '09:00:00', id: 'lamp 60 2', fade: false });
  // half an hour back, just after a step
  other.wait(MINUTE);
  other.live.lamp(lamp(90));
  other.wait(5 * SECOND);
  other.put('08:31');
  other.live.lamp(lamp(120));
  other.wait(MINUTE);
  expect(other.steps.at(-1)).toMatchObject({ at: '08:31:10', id: 'lamp 120 2', fade: true });
  // and once more before a change has stood still
  other.live.lamp(lamp(150));
  other.wait(SECOND);
  other.put('08:01');
  other.wait(15 * SECOND);
  expect(other.steps.at(-1)).toMatchObject({ id: 'lamp 150 2' });
});

test('the steps of the sunrise that comes are worked out beforehand, one at a time, when there is nothing else to do', () => {
  const on = page('06:30');
  on.live.plan(planOf());
  on.hear();
  expect(worked()).toBe(1);
  expect(on.rest(1)).toBe(1);
  expect(worked()).toBe(2);
  // not under a finger, and not again when it is up
  on.down();
  expect(on.rest()).toBe(1);
  expect(worked()).toBe(2);
  on.up();
  expect(on.rest()).toBe(17);
  expect(worked()).toBe(19);
  pass(on, '08:30');
  expect(on.steps).toHaveLength(19);
  expect(worked()).toBe(19);
  // another look, colour, or light and dark: what was worked out is of no use
  on.live.plan(planOf({ key: 'b' }));
  expect(worked()).toBe(20);
  // the evening is too far away for the weather to know
  expect(on.rest()).toBe(0);
});

test('a step that is drawn back is worked out beforehand a few tries at a time, and comes out as it does on the spot', () => {
  const day = computeLook(style('rustig'), planOf().settings, false)['--c-primary-container']!;
  let [tries, ms] = [0, 0];
  const on = page('06:40');
  // no further from the fixed look than the red of its colour allows
  const reads = (tokens: Record<string, string>): boolean => {
    tries += 1;
    ms += 10;
    on.put(`06:40:${ms / 1000}`);
    return parseInt(tokens['--c-primary-container']!.slice(1, 3), 16) - parseInt(day.slice(1, 3), 16) < 12;
  };
  on.live.plan(planOf({ reads }));
  on.hear();
  let pieces = 0;
  for (;;) {
    tries = 0;
    if (on.rest(1) === 0) break;
    pieces += 1;
    expect(tries).toBeLessThanOrEqual(2);
  }
  expect(pieces).toBeGreaterThan(18);
  // all of it is there when its time comes
  on.put('06:40');
  tries = 0;
  pass(on, '08:30');
  expect(tries).toBe(0);
  const [middle] = on.steps.filter(({ id }) => id === 'sky morning');
  const there = liveStep({ ...planOf(), reads, live: { seed: [[SKY.colours['morning']!, 1]] } })!;
  expect(there.pulled).toBeGreaterThan(0);
  expect(middle!.shown!.tokens).toEqual(there.tokens);
});

test('what was begun beforehand is of no use to another plan, and no use when its time has come before it is done', () => {
  let [ms, busy] = [0, true];
  const on = page('06:40');
  const never = (): boolean => { if (busy) on.put(`06:40:${(ms += 10) / 1000}`); return false; };
  on.live.plan(planOf({ reads: never }));
  on.hear();
  on.rest(2);
  on.live.plan(planOf({ key: 'b' }));
  on.hear();
  on.rest();
  pass(on, '06:50');
  expect(on.steps.at(-1)!.id).toBe('sky night>morning 1');
  on.put('06:40');
  on.live.plan(planOf({ key: 'c', reads: never }));
  on.rest(2);
  // from here on it takes no time
  busy = false;
  pass(on, '07:05');
  expect(on.live.shown()).toBeNull();
});

test('a step nobody worked out beforehand is worked out on the spot', () => {
  const on = page('06:30');
  on.live.plan(planOf());
  on.hear();
  on.to('06:50');
  expect(on.steps).toHaveLength(2);
  expect(worked()).toBe(2);
  expect(on.steps[1]!.shown!.id).toBe('sky night>morning 1');
});

test('the last eight colours of a lamp are kept, and worked out again for another look', () => {
  const on = page('12:00');
  on.live.plan(planOf({ follow: lampFollow() }));
  const show = (hue: number): void => { on.live.lamp(lamp(hue)); on.wait(MINUTE); };
  for (let i = 0; i < 9; i += 1) show(i * 30);
  expect(worked()).toBe(9);
  on.rest();
  for (const hue of [30, 120, 210]) show(hue);
  expect(worked()).toBe(9);
  // the first of the nine was forgotten
  show(0);
  expect(worked()).toBe(10);
  // a colour is worked out while it waits to stand still
  on.live.lamp(lamp(345));
  on.rest();
  expect(worked()).toBe(11);
  on.wait(MINUTE);
  expect(on.ids().at(-1)).toBe('lamp 345 2');
  expect(worked()).toBe(11);
  on.live.plan(planOf({ key: 'b', follow: lampFollow(), dark: true }));
  expect(worked()).toBe(12);
  expect(on.rest()).toBe(7);
  expect(worked()).toBe(19);
});

test('without a plan the fixed look is back at once, and nothing goes on; the same plan again does nothing', () => {
  const on = page('07:00');
  on.live.plan(planOf());
  on.hear();
  expect([on.timers.size, on.listeners(), on.spare.size]).toEqual([1, 2, 1]);
  on.live.plan(planOf());
  expect(on.steps).toHaveLength(1);
  on.live.plan(null);
  expect(on.steps.slice(1)).toMatchObject([{ id: null, fade: false }]);
  expect([on.timers.size, on.listeners(), on.spare.size, on.live.shown()]).toEqual([0, 0, 0, null]);
  on.live.plan(null);
  on.hear();
  on.live.lamp(lamp(270));
  on.wait(HOUR);
  expect([on.steps.length, on.timers.size, on.spare.size]).toEqual([2, 0, 0]);
  // a plan that has nothing to follow here is none
  on.live.plan(planOf({ follow: null, values: { 'page-bg': { source: 'season', colours: { summer: '#ffffff' } } } }));
  expect([on.steps.length, on.timers.size, on.listeners()]).toEqual([2, 0, 0]);
  // what was heard meanwhile counts for the next one
  on.live.plan(planOf({ key: 'b' }));
  expect(on.steps.slice(2)).toMatchObject([{ id: 'sky morning>day 6', fade: false }]);
  // the app leaves the page: that is nobody's to change any more
  on.live.stop();
  expect([on.steps.length, on.timers.size, on.listeners(), on.spare.size, on.live.shown()]).toEqual([3, 0, 0, 0, null]);
});

test('drawing sparingly can be turned on and off while the look stays the same', () => {
  const on = page('06:40');
  on.live.plan(planOf({ calm: true }));
  on.hear();
  pass(on, '06:52');
  expect(on.times()).toEqual(['06:40:00', '06:50:00']);
  on.live.plan(planOf({ calm: false }));
  pass(on, '07:01');
  expect(on.times().slice(2)).toEqual(['06:55:00', '07:00:00']);

  const other = page('12:00');
  other.live.plan(planOf({ follow: lampFollow(), calm: true }));
  other.live.lamp(lamp(0));
  for (const hue of [30, 60]) { other.wait(MINUTE); other.live.lamp(lamp(hue)); }
  other.wait(MINUTE);
  expect(other.steps).toHaveLength(2);
  other.live.plan(planOf({ follow: lampFollow(), calm: false }));
  expect(other.steps.slice(2)).toMatchObject([{ at: '12:03:00', id: 'lamp 60 2' }]);
});

test('another plan without anything to show gives the fixed look', () => {
  const on = page('07:30');
  on.live.plan(planOf());
  on.hear();
  on.live.plan(planOf({ key: 'b', follow: lampFollow() }));
  expect(on.steps.slice(1)).toMatchObject([{ id: null, fade: false }]);
});

test('a lamp that is not the one of the plan never shows its colour', () => {
  const on = page('12:00');
  on.live.plan(planOf({ follow: lampFollow() }));
  on.live.lamp(lamp(270));
  on.live.plan(planOf({ key: 'b', follow: lampFollow('lamp-2') }));
  expect(on.ids()).toEqual(['lamp 270 2', null]);
  on.live.lamp(lamp(90, { id: 'lamp-2' }));
  expect(on.steps.slice(2)).toMatchObject([{ id: 'lamp 90 2', fade: false }]);
  // nobody chose which lamp it is in this house
  on.live.plan(planOf({ key: 'c', follow: { ...lampFollow(), lamp: null } }));
  expect(on.ids().slice(3)).toEqual([null]);
});

test('without its source the look is fixed: a lamp that is off, white or gone, and weather that is too old', () => {
  for (const gone of [undefined, lamp(270, { on: false }), lamp(270, { saturation: 0.1 }), lamp(270, { available: false }), lamp(null)]) {
    const on = page('12:00');
    on.live.plan(planOf({ follow: lampFollow() }));
    on.live.lamp(lamp(270));
    on.wait(MINUTE);
    on.live.lamp(gone);
    expect(on.steps).toHaveLength(1);
    on.wait(2 * SECOND);
    expect(on.steps.slice(1)).toMatchObject([{ id: null, fade: true }]);
    expect(on.live.shown()).toBeNull();
  }

  const on = page('07:10');
  on.live.plan(planOf());
  on.hear();
  // the hub does not answer any more: the change goes on until its weather is an hour and a half old
  on.to('08:39');
  expect(on.ids().at(-1)).toBe('sky day');
  on.to('08:40');
  expect(on.steps.at(-1)).toMatchObject({ at: '08:40:00', id: null });

  // as long as light and dark still count from before, so do the colours of day and night
  const kept = page('07:10');
  kept.live.plan(planOf());
  kept.live.weather(read(null, kept.now()), true);
  expect(kept.steps).toMatchObject([{ id: 'sky night', fade: false }]);
  // and the first weather is no step: it counts at once
  kept.wait(SECOND);
  kept.hear(true);
  expect(kept.steps.slice(1)).toMatchObject([{ id: 'sky night>morning 5', fade: false }]);
});

test('a base colour that follows a lamp and a background that follows the sky each keep to their own measure', () => {
  const on = page('06:40');
  on.live.plan(planOf({ follow: lampFollow(), values: { 'page-bg': { source: 'sky', colours: { night: '#dfe6f2', morning: '#f6e3d6' } } } }));
  on.live.lamp(lamp(270));
  on.hear();
  expect(on.ids()).toEqual(['lamp 270 2', 'sky night lamp 270 2']);
  on.to('06:50:30');
  on.live.lamp(lamp(120));
  on.to('06:51');
  expect(on.steps.slice(2).map((step) => [step.at, step.id])).toEqual([['06:50:00', 'sky night>morning 1 lamp 270 2'], ['06:50:32', 'sky night>morning 1 lamp 120 2']]);
  on.live.lamp(lamp(120, { on: false }));
  on.to('06:55');
  expect(on.ids().slice(4)).toEqual(['sky night>morning 1', 'sky night>morning 2']);
});

test('what fades: a step like any other, but not with less movement, over Glas, or a photo or drawing behind the page', () => {
  const step = (more: Partial<LivePlan>, fades = true): boolean => {
    const on = page('06:40');
    on.fades(fades);
    on.live.plan(planOf(more));
    on.hear();
    pass(on, '06:51');
    expect(on.steps).toHaveLength(2);
    expect(on.steps[0]!.fade).toBe(false);
    return on.steps[1]!.fade;
  };
  expect(step({})).toBe(true);
  expect(step({}, false)).toBe(false);
  expect(step({ calm: true })).toBe(false);
  expect(step({ style: style('glas') })).toBe(false);
  expect(step({ style: style('uitbundig') })).toBe(true);
});

test('a whole sunrise writes nothing: not in the browser and not on the hub', () => {
  const refuse = vi.fn(() => { throw new Error('full'); });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse);
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(refuse);
  vi.stubGlobal('fetch', refuse);
  const plan = planOf({ follow: lampFollow(), values: { 'page-bg': SKY } });
  const kept = JSON.stringify(plan);
  const on = page('06:40');
  on.live.plan(plan);
  on.live.lamp(lamp(270));
  on.hear();
  on.rest();
  pass(on, '07:20');
  on.live.lamp(lamp(120));
  pass(on, '09:00');
  on.live.plan(null);
  expect(on.steps.length).toBeGreaterThan(20);
  expect(refuse).not.toHaveBeenCalled();
  expect(JSON.stringify(plan)).toBe(kept);
});

const finger = (type: string, pointerId = 1, buttons = 1): void => { window.dispatchEvent(Object.assign(new Event(type), { pointerId, buttons })); };
const touch = (type: string, touches: number, on: EventTarget = window): void => { on.dispatchEvent(Object.assign(new Event(type, { bubbles: true, composed: true }), { touches: Array(touches).fill({}) })); };

test('the page knows of a finger or a button of the mouse until the last one is up', () => {
  vi.useFakeTimers();
  try {
    const here = livePage(window);
    const released = vi.fn();
    const stop = here.onRelease(released);
    expect(here.touched()).toBe(false);
    finger('pointerdown', 1);
    finger('pointerdown', 2);
    finger('pointerup', 1);
    vi.runAllTimers();
    expect([here.touched(), released.mock.calls.length]).toEqual([true, 0]);
    finger('pointercancel', 2);
    // the tap itself goes first
    expect([here.touched(), released.mock.calls.length]).toEqual([false, 0]);
    vi.runAllTimers();
    expect(released).toHaveBeenCalledTimes(1);
    // a mouse whose button came up where nobody heard it, such as over a menu of the browser
    finger('pointerdown', 7);
    finger('pointermove', 7, 1);
    expect(here.touched()).toBe(true);
    finger('pointermove', 7, 0);
    vi.runAllTimers();
    expect([here.touched(), released.mock.calls.length]).toEqual([false, 2]);
    stop();
    finger('pointerdown', 1);
    finger('pointerup', 1);
    vi.runAllTimers();
    expect(released).toHaveBeenCalledTimes(2);
    here.stop();
    finger('pointerdown', 1);
    expect(here.touched()).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

test('a finger that moves the page is there until it is up, also when what it began on is gone by then', () => {
  vi.useFakeTimers();
  try {
    const here = livePage(window);
    const released = vi.fn();
    here.onRelease(released);
    const tile = document.body.appendChild(document.createElement('div'));
    finger('pointerdown');
    touch('touchstart', 1, tile);
    // the browser takes the finger over to move the page
    finger('pointercancel');
    vi.runAllTimers();
    expect([here.touched(), released.mock.calls.length]).toEqual([true, 0]);
    touch('touchstart', 2, tile);
    touch('touchend', 1, tile);
    expect(here.touched()).toBe(true);
    touch('touchend', 0, tile);
    vi.runAllTimers();
    expect([here.touched(), released.mock.calls.length]).toEqual([false, 1]);
    touch('touchstart', 1, tile);
    touch('touchstart', 2, tile);
    tile.remove();
    touch('touchend', 1, tile);
    expect(here.touched()).toBe(true);
    touch('touchend', 0, tile);
    vi.runAllTimers();
    expect([here.touched(), released.mock.calls.length]).toEqual([false, 2]);
    document.body.append(tile);
    touch('touchstart', 1, tile);
    here.stop();
    touch('touchend', 0, tile);
    expect([here.touched(), vi.getTimerCount()]).toEqual([false, 0]);
  } finally {
    vi.useRealTimers();
  }
});

test('a finger that never comes up, because the page went out of sight, holds nothing back', () => {
  let state: DocumentVisibilityState = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => state);
  const show = (to: DocumentVisibilityState): void => { state = to; document.dispatchEvent(new Event('visibilitychange')); };
  const here = livePage(window);
  const seen = vi.fn();
  const stop = here.onVisible(seen);
  finger('pointerdown', 1);
  touch('touchstart', 1);
  expect([here.touched(), here.visible()]).toEqual([true, true]);
  show('hidden');
  expect([here.touched(), here.visible(), seen.mock.calls.length]).toEqual([false, false, 0]);
  show('visible');
  expect([here.visible(), seen.mock.calls.length]).toEqual([true, 1]);
  stop();
  show('hidden');
  show('visible');
  expect(seen).toHaveBeenCalledTimes(1);
  here.stop();
});

test('spare time is what the browser says it is, or a moment later in a browser that does not say; a step is drawn at the second frame', () => {
  vi.useFakeTimers();
  try {
    const here = livePage(window);
    const run = vi.fn();
    vi.stubGlobal('requestIdleCallback', undefined);
    here.idle(run);
    here.idle(run)();
    expect(run).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(run).toHaveBeenCalledTimes(1);

    const spare: (() => void)[] = [];
    const cancel = vi.fn();
    vi.stubGlobal('requestIdleCallback', (then: () => void) => spare.push(then));
    vi.stubGlobal('cancelIdleCallback', cancel);
    here.idle(run)();
    expect(cancel).toHaveBeenCalledWith(1);
    here.idle(run);
    spare[1]!();
    expect(run).toHaveBeenCalledTimes(2);

    const frames: (() => void)[] = [];
    vi.stubGlobal('requestAnimationFrame', (then: () => void) => frames.push(then));
    const drawn = vi.fn();
    here.drawn(drawn);
    frames[0]!();
    expect(drawn).not.toHaveBeenCalled();
    frames[1]!();
    expect(drawn).toHaveBeenCalledTimes(1);
    here.stop();
  } finally {
    vi.useRealTimers();
  }
});
