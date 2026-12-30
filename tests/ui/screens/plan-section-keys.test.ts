// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { DeviceTileSpec } from '../../../src/dashboard/types';
import type { PlanSpot } from '../../../src/plan/types';
import '../../../src/ui/screens/plan-section';
import { cap, device } from '../../helpers/build';
import { inside } from '../../helpers/mount';
import { DOWN, HOUSE, LAMPS, SPOTS, house, lampTile, planSection, planned, smoke, smokeTile } from '../../helpers/plan-section';
import { aSpot } from '../../helpers/plans';

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

type Plan = Awaited<ReturnType<typeof planSection>>;
/** The room can be opened, so its name is a button. */
const context: NonNullable<NonNullable<Parameters<typeof planSection>[0]>['context']> = (ctx) =>
  ({ ...ctx, widgets: { ...ctx.widgets, boards: () => [{ id: 'd-2', name: 'Woonkamer' }], openBoard: vi.fn() } }) as unknown as typeof ctx;
const lamps = (spots: Record<string, PlanSpot[]> = SPOTS, more: DeviceTileSpec[] = []) => planned([...LAMPS.map((id) => lampTile(id)), ...more], spots);

/** Everything the Tab key comes to on the drawing, by its id. */
const stops = (plan: Plan): (string | undefined)[] => [
  ...plan.all('.things > [data-id]').flatMap((one) => {
    const buttons = one.localName === 'button' ? [one] : [...one.shadowRoot!.querySelectorAll<HTMLElement>('button')];
    return buttons.filter((button) => button.getAttribute('tabindex') !== '-1').map((button) => (button.classList.contains('more') ? `${one.dataset['id']} more` : one.dataset['id']));
  }),
  ...plan.labels().filter((label) => inside(label, 'button').tabIndex !== -1 && label.getAttribute('tabindex') !== '-1').map((label) => label.dataset['mark']),
];

describe('with the keyboard a plan', () => {
  test('is one stop for Tab, with the button for more after the point, and comes back to where one was', async () => {
    const plan = await planSection({ context });
    expect(stops(plan)).toEqual(['t-a@0', 't-a@0 more']);
    await plan.focus('t-a@0');
    await plan.press('ArrowRight');
    expect([plan.at(), stops(plan)]).toEqual(['t-b@0', ['t-b@0', 't-b@0 more']]);
    (document.activeElement as HTMLElement).blur();
    await plan.settled();
    expect(stops(plan)).toEqual(['t-b@0', 't-b@0 more']);
  });

  test('goes with the arrows to what lies that way, and with Home and End to the ends', async () => {
    const plan = await planSection({ context });
    await plan.focus('t-a@0');
    const went: (string | undefined)[] = [];
    for (const name of ['ArrowDown', 'ArrowRight', 'ArrowUp', 'Home', 'End', 'ArrowLeft']) {
      const event = await plan.press(name);
      expect(event.defaultPrevented).toBe(true);
      went.push(plan.at());
    }
    expect(went).toEqual(['t-c@0', 't-d@0', 't-b@0', 't-a@0', 'i-up', 't-d@0']);
  });

  test('has the names of rooms that open, the stairs and the labels of alarms among them, and no others', async () => {
    const plan = await planSection({ context, section: lamps({ ...SPOTS, 't-smoke': [aSpot({ x: 850, y: 80 })] }, [smokeTile('smoke')]), devices: [...HOUSE, smoke('smoke', 'Rookmelder', true)] });
    const seen = new Set<string | undefined>();
    await plan.focus('t-a@0');
    await plan.press('Home');
    const walk = async (depth: number): Promise<void> => {
      const from = plan.at();
      if (seen.has(from) || depth > 12) return;
      seen.add(from);
      for (const name of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']) {
        const label = plan.labels().find((one) => one.dataset['mark'] === from);
        if (label) { inside(label, 'button').focus(); await plan.settled(); } else await plan.focus(from!);
        await plan.press(name);
        await walk(depth + 1);
      }
    };
    await walk(0);
    expect([...seen].sort()).toEqual(['i-up', 'r-1', 't-a@0', 't-b@0', 't-c@0', 't-d@0', 't-smoke@0', 't-smoke@0 smoke/alarm_smoke']);
    // one stop, also when that is at an alarm
    const [label] = plan.labels();
    inside(label!, 'button').focus();
    await plan.settled();
    inside(label!, 'button').blur();
    await plan.settled();
    expect(stops(plan)).toEqual(['t-smoke@0 smoke/alarm_smoke']);
  });

  test('goes the way it is seen after a quarter turn', async () => {
    const plan = await planSection({ section: planned(LAMPS.map((id) => lampTile(id)), SPOTS, { floors: [{ ...DOWN, items: [] }] }), props: { phone: true }, room: { w: 340, h: 600 }, upright: true });
    await plan.focus('t-a@0');
    const went: (string | undefined)[] = [];
    // the plan lies on its right side: what was below is at the left, what was at the right is below
    for (const name of ['ArrowLeft', 'ArrowDown', 'ArrowRight', 'Home', 'End']) { await plan.press(name); went.push(plan.at()); }
    expect(went).toEqual(['t-c@0', 't-d@0', 't-b@0', 't-c@0', 't-b@0']);
  });

  test('leaves the arrows to the page where nothing lies that way, and with a key held', async () => {
    const plan = await planSection();
    await plan.focus('t-a@0');
    expect([(await plan.press('ArrowUp')).defaultPrevented, (await plan.press('ArrowRight', { ctrlKey: true })).defaultPrevented, plan.at()]).toEqual([false, false, 't-a@0']);
  });

  test('slides to a point that is out of sight', async () => {
    const plan = await planSection({ props: { phone: true } });
    await plan.focus('t-a@0');
    for (let i = 0; i < 4; i += 1) await plan.tap(plan.zooms()[1]);
    await plan.focus('t-d@0');
    const { sight, fit } = plan.drawing();
    expect([sight.zoom, 500 * sight.zoom + sight.dx, 300 * sight.zoom + sight.dy]).toEqual([4, fit!.box.w / 2, fit!.box.h / 2]);
    await plan.press('ArrowUp');
    expect([plan.at(), 100 * 4 + plan.drawing().sight.dy]).toEqual(['t-b@0', 200]);
  });

  test('goes over a bundle as one, and to the first point in it when that opens', async () => {
    const plan = await planSection({ section: lamps({ ...SPOTS, 't-b': [aSpot({ x: 140, y: 100, look: 'dot' })] }) });
    const bundle = plan.bundles()[0]!.dataset['id']!;
    await plan.focus('t-c@0');
    await plan.press('ArrowUp');
    expect(plan.at()).toBe(bundle);
    expect(stops(plan)).toEqual([bundle]);
    (document.activeElement!.shadowRoot!.activeElement as HTMLElement).click();
    await plan.settled();
    expect([plan.at(), plan.bundles().length]).toEqual(['t-a@0', 0]);
    // and back, when the point one was at is in one again
    await plan.press('Escape');
    expect(plan.at()).toBe(plan.bundles()[0]!.dataset['id']);
  });

  test('slides to a bundle that is out of sight too, and to that of a point that is read in one', async () => {
    const plan = await planSection({ section: lamps({ ...SPOTS, 't-d': [aSpot({ x: 502, y: 300, look: 'dot' })], 't-smoke': [aSpot({ x: 498, y: 300 })] }, [smokeTile('smoke')]), devices: [...HOUSE, smoke('smoke', 'Rookmelder')], props: { phone: true } });
    const bundle = plan.bundles()[0]!.dataset['id']!;
    const middle = () => { const { sight, fit } = plan.drawing(); return [500 * sight.zoom + sight.dx - fit!.box.w / 2, 300 * sight.zoom + sight.dy - fit!.box.h / 2, sight.zoom]; };
    for (const id of [bundle, 't-d@0']) {
      await plan.focus('t-a@0');
      for (let i = 0; i < 4; i += 1) await plan.tap(plan.zooms()[1]);
      await plan.focus('t-a@0');
      expect(middle()).not.toEqual([0, 0, 4]);
      await plan.focus(id);
      expect([id, middle(), plan.at()]).toEqual([id, [0, 0, 4], id]);
    }
  });

  test('leaves whoever is read a point in a bundle at that point, whatever changes', async () => {
    const lock = device({ id: 'lock', name: 'Voordeur', deviceClass: 'lock', caps: [cap('locked', { type: 'boolean', setable: true, value: true })] });
    const door = { kind: 'guard', id: 't-lock', deviceId: 'lock', size: 'single' } as DeviceTileSpec;
    const plan = await planSection({
      section: lamps({ ...SPOTS, 't-lock': [aSpot({ x: 130, y: 100 })], 't-smoke': [aSpot({ x: 850, y: 80 })] }, [door, smokeTile('smoke')]), devices: [...HOUSE, lock, smoke('smoke', 'Rookmelder')],
    });
    const held = async (id: string, change: () => Promise<void>): Promise<string | undefined> => { await plan.focus(id); await change(); return plan.at(); };
    expect(plan.bundles().map(({ textContent }) => textContent)).toEqual(['2']);
    expect(await held('t-lock@0', () => plan.say('lock', 'locked', false))).toBe('t-lock@0');
    expect(await held('t-a@0', () => plan.say('smoke', 'alarm_smoke', true))).toBe('t-a@0');
    expect(await held('t-lock@0', () => plan.resize({ w: 980, h: 392 }))).toBe('t-lock@0');
    // one that only now comes to lie in a bundle is seen as that
    expect([await held('t-c@0', () => plan.resize({ w: 160, h: 64 })), plan.bundles().length > 0]).toEqual([expect.stringContaining('bundle'), true]);
  });

  test('is whole again with Escape, and the next one is for what is around it', async () => {
    const plan = await planSection({ section: house(), props: { phone: true } });
    const heard: boolean[] = [];
    const around = (event: KeyboardEvent) => { if (event.key === 'Escape') heard.push(event.defaultPrevented); };
    window.addEventListener('keydown', around);
    await plan.focus('t-a@0');
    await plan.tap(plan.zooms()[1]);
    await plan.press('Escape');
    expect([plan.drawing().sight.zoom, heard.filter((prevented) => !prevented).length]).toEqual([1, 0]);
    await plan.press('Escape');
    window.removeEventListener('keydown', around);
    expect(heard.at(-1)).toBe(false);
    // also from the buttons below it
    await plan.tap(plan.zooms()[1]);
    plan.zooms()[1]!.focus();
    await plan.press('Escape');
    expect(plan.drawing().sight.zoom).toBe(1);
  });

  test('keeps its place while what it stands on changes', async () => {
    const plan = await planSection();
    await plan.focus('t-c@0');
    await plan.say('c', 'onoff', false);
    await plan.resize({ w: 700, h: 300 });
    expect(plan.at()).toBe('t-c@0');
  });
});
