// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { DeviceTileSpec } from '../../../src/dashboard/types';
import type { Device } from '../../../src/homey/types';
import { createTranslate } from '../../../src/i18n';
import { overlap, type Rect } from '../../../src/plan/geometry';
import type { PlanSpot } from '../../../src/plan/types';
import { MhPlanAlarms } from '../../../src/ui/parts/plan-alarms';
import '../../../src/ui/screens/plan-section';
import { cap, device } from '../../helpers/build';
import { guards } from '../../helpers/devices';
import { renderedText } from '../../helpers/deep';
import { fakeFiles, filesContext } from '../../helpers/files';
import { DOWN, HOUSE, LAMPS, SPOTS, UP, house, lampTile, planSection, planned, smoke, smokeTile, type PlanWay } from '../../helpers/plan-section';
import { aFloor, aSpot } from '../../helpers/plans';

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const dot = (x: number, y: number, floor = 'f-in'): PlanSpot[] => [aSpot({ x, y, look: 'dot', floor })];
/** Two lamps that stand 40 apart, and two that stand far from them. */
const NEAR = { ...SPOTS, 't-b': dot(140, 100) };
const near = () => planned(LAMPS.map((id) => lampTile(id)), NEAR);
/** The house with a smoke detector on one of its floors. */
const alarmed = (x: number, y: number, floor = 'f-in') => planned([...LAMPS.map((id) => lampTile(id)), smokeTile('smoke')], { ...SPOTS, 't-smoke': [aSpot({ x, y, floor })] });
const HOT = [...HOUSE, smoke('smoke', 'Rookmelder', true)];
const calm = [...HOUSE, smoke('smoke', 'Rookmelder')];
const ONLY = 't-smoke@0';
/** There is a dashboard that the room opens. */
const boards = (openBoard = vi.fn()): PlanWay['context'] => (ctx) => ({ ...ctx, widgets: { ...ctx.widgets, boards: () => [{ id: 'd-2', name: 'Woonkamer' }], openBoard } }) as unknown as typeof ctx;

describe('what is drawn', () => {
  test('the floor as large as there is room for, with a button for every point, the names of its rooms and its stairs', async () => {
    const plan = await planSection({ context: boards() });
    const stage = plan.all('.stage')[0]!;
    expect([stage.style.getPropertyValue('--_w'), stage.style.getPropertyValue('--_h')]).toEqual(['1000px', '400px']);
    expect(plan.points().map((point) => plan.touch(point)?.getAttribute('aria-label'))).toEqual(['Lamp a, lamp, aan, 50 procent, Woonkamer', 'Lamp b, lamp, aan, 50 procent, Woonkamer', 'Lamp c, lamp, aan, 50 procent, Woonkamer', 'Lamp d, lamp, aan, 50 procent, Woonkamer']);
    expect(plan.touch(plan.place('r-1'))?.getAttribute('aria-label')).toBe('Woonkamer, kamer, 4 lampen aan, openen');
    expect(plan.touch(plan.place('i-up'))?.getAttribute('aria-label')).toBe('Naar Boven, verdieping');
    const group = plan.all('[role="group"]')[0]!;
    expect(group.getAttribute('aria-label')).toBe('Huis, plattegrond, Beneden');
    expect(plan.all(`#${group.getAttribute('aria-describedby')}`)[0]!.textContent).toBe('Ga met de pijltjes van punt naar punt.');
  });

  test('it stands in the order in which it is read', async () => {
    const plan = await planSection();
    expect(plan.all('.things > [data-id]').map((one) => one.dataset['id'])).toEqual(['t-a@0', 't-b@0', 'r-1', 'r-2', 't-c@0', 't-d@0', 'i-up']);
  });

  test('a photo under the rooms, and the doors that are open, are for the drawing', async () => {
    const contact = device({ id: 'contact', name: 'Voordeur', caps: [cap('alarm_contact', { type: 'boolean', value: false })] });
    const floor = { ...DOWN, doors: [{ id: 'o-1', kind: 'door' as const, x1: 700, y1: 100, x2: 700, y2: 160, hinge: 'start' as const, side: 1 as const, contact: { deviceId: 'contact', capabilityId: 'alarm_contact' } }] };
    const plan = await planSection({ section: planned([], {}, { floors: [floor] }), devices: [contact] });
    expect([...plan.drawing().doors]).toEqual([]);
    await plan.say('contact', 'alarm_contact', true);
    expect([...plan.drawing().doors]).toEqual(['o-1']);
  });

  test('a door whose contact cannot be reached is not drawn as one that is shut', async () => {
    const contact = (partial: Partial<Device>): Device => device({ id: 'contact', name: 'Voordeur', caps: [cap('alarm_contact', { type: 'boolean', value: true })], ...partial });
    const door = { kind: 'door' as const, x1: 700, y1: 100, x2: 700, y2: 160, hinge: 'start' as const, side: 1 as const };
    const of = { contact: { deviceId: 'contact', capabilityId: 'alarm_contact' } };
    const floor = { ...DOWN, doors: [{ ...door, id: 'o-1', ...of }, { ...door, id: 'o-2' }] };
    const unsure = async (devices: Device[]) => [...(await planSection({ section: planned([], {}, { floors: [floor] }), devices })).drawing().unsure];
    // one without a contact never says anything, and was drawn as it is
    expect([await unsure([contact({})]), await unsure([contact({ available: false })]), await unsure([])]).toEqual([[], ['o-1'], ['o-1']]);
  });

  test('a door that a contact draws is told to a screen reader as well, unless its contact has a point of its own there', async () => {
    const contact = device({ id: 'contact', name: 'Voordeur', caps: [cap('alarm_contact', { type: 'boolean', value: false })] });
    const floor = { ...DOWN, doors: [{ id: 'o-1', kind: 'door' as const, x1: 700, y1: 100, x2: 700, y2: 160, hinge: 'start' as const, side: 1 as const, contact: { deviceId: 'contact', capabilityId: 'alarm_contact' } }] };
    const plan = await planSection({ section: planned([], {}, { floors: [floor] }), devices: [contact] });
    const heard = () => plan.all('.things > .unseen').map((one) => one.textContent);
    expect(heard()).toEqual(['Voordeur · Dicht']);
    await plan.say('contact', 'alarm_contact', true);
    expect(heard()).toEqual(['Voordeur · Open']);
    const tile = { kind: 'generic', id: 't-contact', deviceId: 'contact', size: 'single', capabilityId: 'alarm_contact', showCapabilityTitle: false } as DeviceTileSpec;
    const pointed = await planSection({ section: planned([tile], { 't-contact': dot(650, 130) }, { floors: [floor] }), devices: [contact] });
    expect(pointed.all('.things > .unseen')).toEqual([]);
  });

  test('what changes on the hub is drawn, and only that', async () => {
    const plan = await planSection();
    const [first, second] = plan.points();
    const [was, other] = [first!.view, second!.view];
    await plan.say('a', 'onoff', false);
    expect([plan.points()[0], first!.view === was, first!.view!.tone, second!.view === other]).toEqual([first, false, 'off', true]);
  });

  test('what a lock was told is seen at its point, and so is that there is no connection', async () => {
    const lock = { ...guards.lock };
    const tile = { kind: 'guard', id: 't-lock', deviceId: lock.id, size: 'single' } as DeviceTileSpec;
    const plan = await planSection({ section: planned([tile], { 't-lock': [aSpot({ x: 300, y: 200 })] }), devices: [lock] });
    const drawn = vi.spyOn(plan.points()[0]!, 'requestUpdate');
    plan.store.apply({ type: 'capability', deviceId: lock.id, capabilityId: 'locked', value: true, at: null });
    plan.flush();
    await plan.settled();
    expect(drawn).toHaveBeenCalled();
    plan.state.route = null;
    await plan.set({ ctx: { ...plan.ctx } });
    expect(plan.points()[0]!.stale).toBe(true);
  });

  test('a name goes where there is room for it, the words of a real state as well, and never over a point', async () => {
    const tile = { kind: 'guard', id: 't-lock', deviceId: guards.lock.id, size: 'single' } as DeviceTileSpec;
    const plan = await planSection({ section: planned([lampTile('a'), tile], { 't-a': [aSpot({ x: 200, y: 200, look: 'dot', text: 'name' })], 't-lock': [aSpot({ x: 500, y: 200, text: 'name' })] }), devices: [HOUSE[0]!, guards.lock] });
    const { names } = plan.drawing();
    expect([...names.keys()].sort()).toEqual(['i-up', 'r-1', 'r-2', 't-a@0', 't-lock@0']);
    const word = plan.point('t-lock@0').word!;
    expect(word.y).toBeGreaterThan(200);
    // the name of the lock stands under the words
    expect(names.get('t-lock@0')!.y).toBeGreaterThanOrEqual(word.y + word.h);
    const touched: Rect[] = [[200, 200], [500, 200]].map(([x, y]) => ({ x: x! - 24, y: y! - 24, w: 48, h: 48 }));
    expect(touched.some((touch) => overlap(touch, names.get('r-1')!))).toBe(false);
    // a room is opened by its name, where that is
    expect(plan.place('r-1').place).toEqual(names.get('r-1'));
    expect(plan.place('i-up').place).not.toBeNull();
  });

  test('what is touched of a value is the pill that the drawing has', async () => {
    const warm = device({ id: 'warm', name: 'Woonkamer', caps: [cap('measure_temperature', { value: 22.4, units: '°C' })] });
    const tile = { kind: 'sensor', id: 't-warm', deviceId: 'warm', size: 'single', capabilityId: 'measure_temperature', showCapabilityTitle: false } as DeviceTileSpec;
    const plan = await planSection({ section: planned([tile], { 't-warm': [aSpot({ x: 10, y: 200, look: 'value' })] }), devices: [warm] });
    // at the edge that moves along
    expect(plan.point('t-warm@0').pill).toEqual({ x: 0, y: 184, w: 90, h: 32 });
  });

  test('places are looked for again with another size, floor, language or alarm, and not for a lamp that changes', async () => {
    const plan = await planSection({ section: alarmed(850, 80), devices: calm });
    const looks = vi.spyOn(plan.drawing(), 'sizes');
    await plan.say('a', 'onoff', false);
    expect(looks).not.toHaveBeenCalled();
    for (const change of [() => plan.resize({ w: 800, h: 400 }), () => plan.set({ ctx: { ...plan.ctx, t: createTranslate('en') } }), () => plan.say('smoke', 'alarm_smoke', true)]) {
      looks.mockClear();
      await change();
      expect(looks).toHaveBeenCalled();
    }
  });

  test('it stops looking and listening when it leaves the page, and is right when it is back', async () => {
    const plan = await planSection();
    expect(plan.size.watching()).toBe(1);
    plan.element.remove();
    expect(plan.size.watching()).toBe(0);
    await plan.say('a', 'onoff', false);
    document.body.append(plan.element);
    await plan.settled();
    expect([plan.size.watching(), plan.point('t-a@0').view!.tone]).toEqual([1, 'off']);
  });

  test('nobody sees it under the rest screen: nothing moves then and its photo is let go of', async () => {
    const motion = device({ id: 'motion', name: 'Hal', caps: [cap('alarm_motion', { type: 'boolean', value: true })] });
    const tile = { kind: 'generic', id: 't-motion', deviceId: 'motion', size: 'single', capabilityId: 'alarm_motion' } as DeviceTileSpec;
    const plan = await planSection({ section: planned([tile], { 't-motion': [aSpot()] }), devices: [motion] });
    expect([plan.points()[0]!.view!.pulse, plan.points()[0]!.quiet, plan.drawing().away]).toEqual([true, false, false]);
    await plan.set({ still: true });
    expect([plan.points()[0]!.quiet, plan.drawing().away]).toEqual([true, true]);
  });
});

describe('a shape that takes the colour of a device', () => {
  const area = { x: 700, y: 0, w: 300, h: 400 };
  const hall = (value = true) => device({ id: 'motion', name: 'Hal', caps: [cap('alarm_motion', { type: 'boolean', value })] });
  const hallTile = { kind: 'generic', id: 't-motion', deviceId: 'motion', size: 'single', capabilityId: 'alarm_motion' } as DeviceTileSpec;
  const inHall = (more: Partial<PlanWay> = {}) => planSection({ section: planned([lampTile('a'), hallTile], { 't-a': dot(100, 100), 't-motion': [aSpot({ x: 850, y: 200, look: 'area', area })] }), devices: [HOUSE[0]!, hall()], ...more });
  const drawn = (plan: Awaited<ReturnType<typeof planSection>>, selector: string): number => plan.drawing().shadowRoot!.querySelectorAll(selector).length;

  test('beats where there is movement, and is only filled where nothing moves', async () => {
    const plan = await inHall();
    expect([drawn(plan, '.area'), drawn(plan, '.beat')]).toEqual([1, 1]);
    // under the rest screen
    await plan.set({ still: true });
    expect([drawn(plan, '.area'), drawn(plan, '.beat')]).toEqual([1, 0]);
    await plan.set({ still: false });
    expect(drawn(plan, '.beat')).toBe(1);
    await plan.set({ ctx: { ...plan.ctx, box: { calm: true } } as typeof plan.ctx });
    expect([drawn(plan, '.area'), drawn(plan, '.beat')]).toEqual([1, 0]);
    await plan.say('motion', 'alarm_motion', false);
    expect(drawn(plan, '.area')).toBe(0);
  });

  test('is empty in an alarm, which has its label in the layer of the alarms', async () => {
    const hot = smoke('smoke', 'Rookmelder', true);
    const plan = await planSection({ section: planned([smokeTile('smoke')], { 't-smoke': [aSpot({ x: 850, y: 200, look: 'area', area })] }), devices: [hot] });
    expect([drawn(plan, '.area'), plan.labels().length, plan.touch(plan.points()[0])?.getAttribute('aria-label')]).toEqual([0, 1, expect.stringContaining('Rook')]);
  });
});

describe('a text on the floor', () => {
  const [down, up] = [{ ...DOWN, texts: [{ id: 'x-2', x: 640, y: 350, text: 'Kelderluik' }, { id: 'x-1', x: 400, y: 200, text: 'Vide' }, { id: 'x-3', x: 10, y: 10, text: ' ' }] }, { ...UP, texts: [{ id: 'x-4', x: 300, y: 200, text: 'Vliering' }] }];
  const section = planned([lampTile('a'), lampTile('d')], { 't-a': dot(100, 100), 't-d': dot(500, 300) }, { floors: [down, up] });

  test('is there for a screen reader too, in the order in which it is read: no button, no stop, and none of another floor', async () => {
    const plan = await planSection({ section });
    const heard = () => plan.all('.things > *').flatMap((one) => (one.localName === 'mh-plan-drawing' ? [] : [one.dataset['id'] ?? one.textContent!]));
    expect(heard()).toEqual(['t-a@0', 'r-1', 'Vide', 'r-2', 't-d@0', 'i-up', 'Kelderluik']);
    const texts = plan.all('.things > .unseen');
    expect(texts.map((one) => [one.localName, one.getAttributeNames()])).toEqual([['span', ['class']], ['span', ['class']]]);
    expect(plan.all('.things > .unseen, .things > .unseen *').some((one) => one.closest('[aria-hidden="true"]') !== null)).toBe(false);
    // the eye has it from the drawing, which nobody hears
    expect([...plan.drawing().shadowRoot!.querySelectorAll('.label.text')].map((one) => one.textContent!.trim())).toEqual(['Kelderluik', 'Vide', '']);
    expect(plan.drawing().shadowRoot!.querySelector('.outer')!.getAttribute('aria-hidden')).toBe('true');
    await plan.set({ floor: 'f-up' });
    expect(heard()).toEqual(['Vliering', 'i-down']);
  });

  test('is passed by the arrows', async () => {
    const plan = await planSection({ section });
    await plan.focus('t-a@0');
    await plan.press('End');
    expect(plan.at()).toBe('i-up');
  });
});

describe('a text of somebody\'s own at a point', () => {
  const warm = device({ id: 'warm', name: 'Buiten', caps: [cap('measure_temperature', { value: 21.4, units: '°C' }), cap('measure_humidity', { value: 48, units: '%' })] });
  const warmTile = { kind: 'sensor', id: 't-warm', deviceId: 'warm', size: 'single', capabilityId: 'measure_temperature', showCapabilityTitle: false } as DeviceTileSpec;
  const inside = (more: Partial<PlanSpot> = {}, others: Record<string, PlanSpot[]> = {}) => planSection({
    section: planned([warmTile, ...Object.keys(others).map((id) => lampTile(id.slice(2)))], { 't-warm': [aSpot({ x: 300, y: 200, label: { text: 'Vocht {measure_humidity}' }, ...more })], ...others }), devices: [warm, ...HOUSE],
  });
  type Plan = Awaited<ReturnType<typeof planSection>>;
  const label = (plan: Plan, id = 't-warm@0'): HTMLElement => [...plan.drawing().shadowRoot!.querySelectorAll<HTMLElement>('.label')].find(({ dataset }) => dataset['id'] === id)!;
  const wide = (plan: Plan, w: number): void => { Object.defineProperty(label(plan), 'offsetWidth', { configurable: true, value: w }); };

  test('stands where its name would, and is heard after what the tile says, at once when it changes', async () => {
    const plan = await inside();
    expect([label(plan).textContent!.trim(), label(plan).classList.contains('unplaced')]).toEqual(['Vocht 48%', false]);
    expect(plan.touch(plan.points()[0])!.getAttribute('aria-label')).toBe('Buiten, 21,4 °C, Woonkamer, Vocht 48%');
    // a value that its tile does not show
    await plan.say('warm', 'measure_humidity', 50);
    expect([label(plan).textContent!.trim(), plan.touch(plan.points()[0])!.getAttribute('aria-label')]).toEqual(['Vocht 50%', 'Buiten, 21,4 °C, Woonkamer, Vocht 50%']);
  });

  test('gets another place only when it does not fit the one it has, or can fit where it did not', async () => {
    const plan = await inside();
    const looks = vi.spyOn(plan.drawing(), 'stands');
    const looked = async (w: number, humidity: number): Promise<[number, number | null]> => {
      looks.mockClear();
      wide(plan, w);
      await plan.say('warm', 'measure_humidity', humidity);
      return [looks.mock.calls.length, plan.drawing().names.get('t-warm@0')?.w ?? null];
    };
    expect(await looked(70, 49)).toEqual([0, 70]);
    expect(await looked(60, 5)).toEqual([0, 70]);
    expect(await looked(90, 51)).toEqual([1, 90]);
    expect(await looked(80, 52)).toEqual([0, 90]);
    // wider than the plan
    expect(await looked(1200, 53)).toEqual([1, null]);
    expect(await looked(1300, 54)).toEqual([0, null]);
    expect(await looked(100, 55)).toEqual([1, 100]);
  });

  test('gets a place once it says something, also where nothing stood there when places were looked for', async () => {
    const plan = await inside({ text: 'none', label: { text: '{if measure_humidity > 60}te vochtig{end}' } });
    const under = (): [string, boolean] | null => { const own = label(plan); return own ? [own.textContent!.trim(), !own.classList.contains('unplaced')] : null; };
    expect(under()).toBeNull();
    const looks = vi.spyOn(plan.drawing(), 'stands');
    await plan.say('warm', 'measure_humidity', 70);
    expect([under(), looks.mock.calls.length]).toEqual([['te vochtig', true], 1]);
    // it comes back to the place it has
    await plan.say('warm', 'measure_humidity', 50);
    expect(under()).toBeNull();
    await plan.say('warm', 'measure_humidity', 71);
    expect([under(), looks.mock.calls.length]).toEqual([['te vochtig', true], 1]);
    // that place is gone when it was empty as they were looked for again
    await plan.say('warm', 'measure_humidity', 50);
    await plan.resize({ w: 800, h: 400 });
    expect(under()).toBeNull();
    await plan.say('warm', 'measure_humidity', 72);
    expect(under()).toEqual(['te vochtig', true]);
  });

  test('gets a place when it came while the plan was hidden, as soon as that is there again', async () => {
    const plan = await inside({ text: 'none', label: { text: '{if measure_humidity > 60}te vochtig{end}' } });
    await plan.resize({ w: 0, h: 0 });
    const hidden = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(0);
    await plan.say('warm', 'measure_humidity', 70);
    hidden.mockImplementation(() => 70);
    await plan.resize({ w: 1000, h: 400 });
    expect([label(plan).textContent!.trim(), label(plan).classList.contains('unplaced')]).toEqual(['te vochtig', false]);
    const looks = vi.spyOn(plan.drawing(), 'stands');
    await plan.resize({ w: 1000, h: 400 });
    expect(looks).not.toHaveBeenCalled();
  });

  test('gets a place also when the plan was taken off the page while places were looked for', async () => {
    const plan = await inside();
    plan.size.resize({ w: 800, h: 400 });
    // the plan is drawn by now, and what stands on it is not
    await Promise.resolve();
    plan.element.remove();
    await plan.settled();
    document.body.append(plan.element);
    await plan.settled();
    // 70 wide, around where its point is now
    expect(plan.drawing().names.get('t-warm@0')).toMatchObject({ x: 240 - 35, w: 70 });
    wide(plan, 90);
    await plan.say('warm', 'measure_humidity', 51);
    expect(plan.drawing().names.get('t-warm@0')).toMatchObject({ x: 240 - 45, w: 90 });
  });

  test('is there from the start without looking for places twice', async () => {
    const looks = vi.spyOn(MhPlanAlarms.prototype, 'taken');
    const counted = async (spot: Partial<PlanSpot>): Promise<number> => { looks.mockClear(); await inside(spot); document.body.replaceChildren(); return looks.mock.calls.length; };
    const without = await counted({ label: undefined });
    expect(without).toBeGreaterThan(0);
    expect(await counted({})).toBe(without);
    expect(await counted({ text: 'none' })).toBe(without);
  });

  test('is only heard for as long as it is so, also when it changed while another floor was shown', async () => {
    const lock = { ...guards.lock, capabilities: { ...guards.lock.capabilities, locked: { ...guards.lock.capabilities['locked']!, value: true } } };
    const tile = { kind: 'guard', id: 't-lock', deviceId: lock.id, size: 'single' } as DeviceTileSpec;
    const plan = await planSection({ section: planned([tile], { 't-lock': [aSpot({ x: 300, y: 200, label: { text: '{if locked}Alles dicht{end}' } })] }), devices: [lock] });
    const heard = () => plan.touch(plan.point('t-lock@0'))!.getAttribute('aria-label');
    const shut = `${lock.name}, Op slot, Woonkamer, Alles dicht`;
    expect(heard()).toBe(shut);
    await plan.set({ floor: 'f-up' });
    await plan.set({ floor: 'f-in' });
    expect(heard()).toBe(shut);
    await plan.set({ floor: 'f-up' });
    await plan.say(lock.id, 'locked', false);
    await plan.set({ floor: 'f-in' });
    expect([heard(), label(plan, 't-lock@0').textContent!.trim()]).toEqual([`${lock.name}, Van slot, Woonkamer`, lock.name]);
  });

  test('gets another place when somebody writes another one, or takes it away', async () => {
    const plan = await inside();
    const { section } = plan.element;
    for (const spot of [{ label: { text: 'Iets anders' } }, {}]) {
      const looks = vi.spyOn(plan.drawing(), 'stands').mockClear();
      await plan.set({ section: { ...section!, plan: { ...section!.plan!, spots: { 't-warm': [aSpot({ x: 300, y: 200, ...spot })] } } } });
      expect(looks).toHaveBeenCalledTimes(1);
    }
    expect([label(plan).textContent!.trim(), plan.touch(plan.points()[0])!.getAttribute('aria-label')]).toEqual(['Buiten', 'Buiten, 21,4 °C, Woonkamer']);
  });

  test('stands under the word of a lock that is open; where that has no room neither is there, nor its photo, and the icon stays', async () => {
    const lock = { ...guards.lock, capabilities: { ...guards.lock.capabilities, locked: { ...guards.lock.capabilities['locked']!, value: false } } };
    const tile = { kind: 'guard', id: 't-lock', deviceId: lock.id, size: 'single', photo: 'asset:deur' } as DeviceTileSpec;
    const spots = { 't-lock': [aSpot({ x: 300, y: 200, text: 'none', label: { text: 'Op slot' } })] };
    const files: PlanWay['context'] = (ctx) => ({ ...ctx, files: filesContext(fakeFiles([{ name: 'deur' }])) });
    const free = await planSection({ section: planned([tile], spots), devices: [lock], context: files });
    const seen = (plan: Plan) => {
      const [point, own] = [plan.point('t-lock@0').shadowRoot!, label(plan, 't-lock@0')];
      const words = point.querySelector('.words')!;
      return { icon: point.querySelector('.face mh-icon')!.getAttribute('name'), word: words.textContent!.trim(), shown: !words.classList.contains('unplaced'), photo: words.querySelector('mh-photo') !== null, own: own.textContent!.trim(), under: !own.classList.contains('unplaced') };
    };
    expect(seen(free)).toEqual({ icon: 'lock_open', word: 'Van slot', shown: true, photo: true, own: 'Op slot', under: true });
    expect(free.drawing().names.get('t-lock@0')!.y).toBeGreaterThanOrEqual(free.point('t-lock@0').word!.y + free.point('t-lock@0').word!.h);
    document.body.replaceChildren();
    const full = await planSection({ section: planned([tile, lampTile('a'), lampTile('b')], { ...spots, 't-a': dot(300, 260), 't-b': dot(300, 140) }), devices: [lock, ...HOUSE], context: files });
    expect(seen(full)).toEqual({ icon: 'lock_open', word: 'Van slot', shown: false, photo: true, own: 'Op slot', under: false });
    expect(full.bundles()).toEqual([]);
  });
});

describe('floors', () => {
  test('the stairs ask for the other floor, and that comes at once with the keyboard at the stairs back', async () => {
    const plan = await planSection();
    await plan.focus('i-up');
    await plan.press('Enter');
    plan.touch(plan.place('i-up'))!.click();
    expect(plan.floors).toEqual([{ id: 'f-up' }]);
    await plan.set({ floor: 'f-up' });
    expect([plan.drawing().floor!.id, plan.points().length, plan.at()]).toEqual(['f-up', 0, 'i-down']);
    expect(plan.all('.stage')[0]!.style.getPropertyValue('--_w')).toBe('800px');
  });

  test('another floor is seen whole again, also when it is just as large', async () => {
    const plan = await planSection({ section: planned(LAMPS.map((id) => lampTile(id)), SPOTS, { floors: [DOWN, { ...UP, h: 400 }] }) });
    await plan.set({ phone: true });
    await plan.tap(plan.zooms()[1]);
    expect(plan.drawing().sight.zoom).toBe(1.5);
    await plan.set({ floor: 'f-up' });
    expect(plan.drawing().sight).toEqual({ zoom: 1, dx: 0, dy: 0 });
  });

  test('of a floor that is gone the first is shown', async () => {
    const plan = await planSection({ props: { floor: 'f-gone' } });
    expect(plan.drawing().floor!.id).toBe('f-in');
  });

  test('it comes in with the motion of the app, but never does so with the alarms, nor the first time', async () => {
    const plan = await planSection();
    expect(plan.all('.window')[0]!.classList.contains('comes')).toBe(false);
    await plan.set({ floor: 'f-up' });
    expect([plan.all('.window')[0]!.classList.contains('comes'), plan.layer().closest('.window')]).toEqual([true, null]);
  });
});

describe('a tap', () => {
  test('on a point does what its tile does, and arranging it asks for the menu of the tile', async () => {
    const plan = await planSection();
    await plan.tap(plan.touch(plan.point('t-a@0')));
    expect(plan.actions.toggle).toHaveBeenCalledTimes(1);
    const menus: unknown[] = [];
    document.body.addEventListener('tile-menu', (event) => menus.push((event as CustomEvent).detail));
    await plan.set({ editing: true });
    await plan.tap(plan.touch(plan.point('t-a@0')));
    expect([menus, plan.actions.toggle.mock.calls.length]).toEqual([[{ tileId: 't-a' }], 1]);
  });

  test('on the floor of a room opens it only when that was chosen, and not while it is arranged', async () => {
    const openBoard = vi.fn();
    const floor = { ...DOWN, rooms: [{ ...DOWN.rooms[0]!, floorTap: true as const }, DOWN.rooms[1]!] };
    const plan = await planSection({ section: planned([], {}, { floors: [floor] }), context: boards(openBoard) });
    const stage = plan.all('.stage')[0]!;
    vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 100, 1000, 400));
    const at = (x: number, y: number) => stage.dispatchEvent(new MouseEvent('click', { clientX: 20 + x, clientY: 100 + y, bubbles: true, composed: true }));
    at(800, 200);
    expect(openBoard).not.toHaveBeenCalled();
    at(300, 200);
    expect(openBoard).toHaveBeenCalledWith('d-2');
    await plan.set({ editing: true });
    at(300, 200);
    expect(openBoard).toHaveBeenCalledTimes(1);
  });
});

describe('an alarm', () => {
  test('stands in a layer of its own over the drawing, with its label beside its red mark', async () => {
    const plan = await planSection({ section: alarmed(850, 80), devices: HOT });
    const layer = plan.layer();
    expect(layer.closest('.window')).toBeNull();
    expect(plan.labels().map((label) => renderedText(label).trim())).toEqual(['Rookmelder · Rook']);
    expect(layer.places).toHaveLength(1);
    const [place] = layer.places;
    const touches = [...plan.points().filter(({ view }) => view!.id !== ONLY).map(({ view }) => ({ x: view!.x - 24, y: view!.y - 24, w: 48, h: 48 }))];
    expect(touches.some((touch) => overlap(place!.at, touch))).toBe(false);
    // and the names give way to it
    expect([...plan.drawing().names.values()].some((name) => overlap(place!.at, name))).toBe(false);
  });

  test('keeps clear of the icon of a real state above its own mark', async () => {
    const lock = { ...guards.lock, capabilityOrder: [...guards.lock.capabilityOrder, 'alarm_tamper'], capabilities: { ...guards.lock.capabilities, alarm_tamper: cap('alarm_tamper', { type: 'boolean', value: true }) } };
    const tile = { kind: 'guard', id: 't-lock', deviceId: lock.id, size: 'single' } as DeviceTileSpec;
    // against the right edge its label has room above it only
    const plan = await planSection({ section: planned([tile], { 't-lock': [aSpot({ x: 80, y: 90 })] }, { floors: [aFloor('f-in', { w: 160, h: 130 })] }), devices: [lock], room: { w: 160, h: 130 } });
    const [place] = plan.layer().places;
    // 11 of the mark with its ring, 2 between and the 20 of the icon
    const icon = { x: 80 - 11, y: 90 - 33, w: 22, h: 22 };
    expect(plan.point('t-lock@0').view!.tone).toBe('alarm');
    expect(overlap(place!.at, icon)).toBe(false);
  });

  test('for which there is no room stands below the drawing, and that room is kept free', async () => {
    const floor = aFloor('f-in', { w: 160, h: 60 });
    const plan = await planSection({ section: planned([smokeTile('smoke')], { 't-smoke': [aSpot({ x: 80, y: 30 })] }, { floors: [floor] }), devices: HOT, room: { w: 160, h: 60 } });
    const [place] = plan.layer().places;
    expect(place!.where).toBe('below');
    expect(plan.all('.stage')[0]!.style.getPropertyValue('--_below')).toBe(`${place!.at.y + place!.at.h - 60}px`);
    await plan.say('smoke', 'alarm_smoke', false);
    expect(plan.all('.stage')[0]!.style.getPropertyValue('--_below')).toBe('0px');
  });

  test('the room of the labels below it goes with them, and once they are back it stays while the same alarms go on: a drawing that is as large as what is left would become smaller and larger by turns', async () => {
    const [small, large] = [{ w: 160, h: 60 }, { w: 640, h: 240 }];
    const plan = await planSection({ section: planned([smokeTile('smoke')], { 't-smoke': [aSpot({ x: 80, y: 30 })] }, { floors: [aFloor('f-in', small)] }), devices: HOT, room: small });
    const room = () => [plan.all('.stage')[0]!.style.getPropertyValue('--_below'), plan.element.style.getPropertyValue('--_free')];
    const [below] = room();
    expect([below === '0px', room()]).toEqual([false, [below, below]]);
    await plan.resize(large);
    expect(room()).toEqual(['0px', '0px']);
    await plan.resize(small);
    expect(room()).toEqual([below, below]);
    await plan.resize(large);
    expect(room()).toEqual(['0px', below]);
    await plan.say('smoke', 'alarm_smoke', false);
    expect(room()).toEqual(['0px', '0px']);
    await plan.say('smoke', 'alarm_smoke', true);
    expect(room()).toEqual(['0px', '0px']);
  });

  test('is never in a bundle', async () => {
    const plan = await planSection({ section: planned([...LAMPS.map((id) => lampTile(id)), smokeTile('smoke')], { ...NEAR, 't-smoke': [aSpot({ x: 120, y: 110 })] }), devices: calm });
    expect(plan.bundles().map((bundle) => bundle.textContent!.trim())).toEqual(['3']);
    await plan.say('smoke', 'alarm_smoke', true);
    expect(plan.bundles().map((bundle) => bundle.textContent!.trim())).toEqual(['2']);
    expect(plan.point(ONLY).classList.contains('bundled')).toBe(false);
  });

  test('out of sight has a label at the edge, that slides there and brings the keyboard to its own', async () => {
    const plan = await planSection({ section: alarmed(950, 380), devices: HOT });
    await plan.set({ phone: true });
    for (let i = 0; i < 4; i += 1) await plan.tap(plan.zooms()[1]);
    await plan.focus('t-a@0');
    expect([plan.labels().length, plan.edges().length]).toEqual([0, 1]);
    const asked: unknown[] = [];
    document.body.addEventListener('plan-go', (event) => asked.push(event));
    plan.edges()[0]!.click();
    await plan.settled();
    expect([plan.edges().length, plan.at(), plan.drawing().sight.zoom]).toEqual([0, `${ONLY} smoke/alarm_smoke`, 4]);
    // whatever is around the plan has nothing to do with that
    expect(asked).toEqual([]);
  });

  test('on another floor changes nothing of what is seen', async () => {
    const plan = await planSection({ section: alarmed(850, 80, 'f-up'), devices: calm });
    await plan.say('smoke', 'alarm_smoke', true);
    expect([plan.drawing().floor!.id, plan.labels().length, plan.edges().length, plan.floors]).toEqual(['f-in', 0, 0, []]);
  });

  test('says of what tile it can be seen, and tells when that is another', async () => {
    const plan = await planSection({ section: alarmed(950, 380), devices: HOT });
    expect([...plan.element.alarmPlaces()]).toEqual([['t-smoke', plan.labels()[0]]]);
    const told = plan.sights.length;
    await plan.set({ phone: true });
    for (let i = 0; i < 4; i += 1) await plan.tap(plan.zooms()[1]);
    await plan.focus('t-a@0');
    expect([[...plan.element.alarmPlaces()], plan.sights.length > told]).toEqual([[], true]);
    const then = plan.sights.length;
    await plan.say('a', 'onoff', false);
    expect(plan.sights.length).toBe(then);
  });
});

describe('zooming', () => {
  test('what stands too close to be touched apart is one bundle with its number, and stays there for a screen reader', async () => {
    const plan = await planSection({ section: near() });
    const [bundle] = plan.bundles();
    expect([plan.bundles().length, bundle!.textContent!.trim(), bundle!.getAttribute('aria-label')]).toEqual([1, '2', '2 apparaten: Lamp a, Lamp b; zoom in']);
    expect([...plan.drawing().bundled]).toEqual(['t-a@0', 't-b@0']);
    expect(plan.points().map((point) => point.classList.contains('bundled'))).toEqual([true, true, false, false]);
    const button = plan.touch(plan.point('t-a@0'))!;
    expect([button.closest('[hidden], [inert], [aria-hidden="true"]'), button.getAttribute('aria-label')]).toEqual([null, 'Lamp a, lamp, aan, 50 procent, Woonkamer']);
    // its name is not in the way of anything
    expect(plan.drawing().names.has('t-a@0')).toBe(false);
  });

  test('a tap on a bundle zooms in until its points can be touched, and the whole plan has it again', async () => {
    const plan = await planSection({ section: near() });
    await plan.tap(plan.bundles()[0]);
    expect([plan.bundles().length, plan.drawing().sight.zoom]).toEqual([0, 1.21]);
    expect(plan.all('.stage')[0]!.classList.contains('zoomed')).toBe(true);
    await plan.tap(plan.zooms()[2]);
    expect([plan.bundles().length, plan.drawing().sight.zoom, plan.all('.stage')[0]!.classList.contains('zoomed')]).toEqual([1, 1, false]);
  });

  test('when no zoom takes them apart a tap gives a menu with what is in it, and choosing one is a tap on it', async () => {
    const plan = await planSection({ section: planned(LAMPS.map((id) => lampTile(id)), { ...SPOTS, 't-b': dot(105, 100) }) });
    const [bundle] = plan.bundles();
    expect([bundle!.getAttribute('aria-label'), bundle!.getAttribute('aria-haspopup')]).toEqual(['2 apparaten: Lamp a, Lamp b; kies er een', 'menu']);
    const toggles: unknown[] = [];
    document.body.addEventListener('toggle', (event) => toggles.push((event as unknown as CustomEvent).detail));
    await plan.tap(bundle);
    const menu = plan.all<HTMLElement & { open: boolean; groups: { items: { id: string; label: string }[] }[] }>('mh-menu')[0]!;
    expect([plan.drawing().sight.zoom, menu.open, menu.groups[0]!.items.map(({ label }) => label), bundle!.getAttribute('aria-expanded'), toggles]).toEqual([1, true, ['Lamp a', 'Lamp b'], 'true', [{ open: true }]]);
    menu.dispatchEvent(new CustomEvent('select', { detail: { group: 'bundle', id: 't-b@0' }, bubbles: true, composed: true }));
    await plan.settled();
    expect(plan.actions.toggle.mock.calls.map(([spec]) => (spec as DeviceTileSpec).id)).toEqual(['t-b']);
    expect([plan.all('mh-menu').some((one) => (one as unknown as { open: boolean }).open), toggles.at(-1)]).toEqual([false, { open: false }]);
  });

  test('its buttons are always there on a phone, and elsewhere only with a bundle or while it is zoomed in', async () => {
    const plain = await planSection();
    expect(plain.zooms()).toHaveLength(0);
    await plain.set({ phone: true });
    expect(plain.zooms().map((button) => button.getAttribute('aria-label'))).toEqual(['Uitzoomen', 'Inzoomen', 'Passend']);
    await plain.tap(plain.zooms()[1]);
    await plain.set({ phone: false });
    expect(plain.zooms()).toHaveLength(3);
    // the button that made the plan whole again does not go from under the keyboard
    plain.zooms()[2]!.focus();
    plain.zooms()[2]!.click();
    await plain.settled();
    expect([plain.drawing().sight.zoom, plain.zooms().length]).toEqual([1, 3]);
    plain.zooms()[2]!.blur();
    await plain.settled();
    expect(plain.zooms()).toHaveLength(0);
    const bundled = await planSection({ section: near() });
    expect(bundled.zooms()).toHaveLength(3);
  });

  test('beside them stands what can be done', async () => {
    const plan = await planSection({ section: near(), props: { phone: true } });
    expect(plan.hint()).toBe('Knijp of tik op een bundel om in te zoomen');
    await plan.tap(plan.zooms()[1]);
    expect(plan.hint()).toBe('Woonkamer, 1,5× ingezoomd · sleep om te schuiven');
    const empty = await planSection({ section: planned([], {}, { floors: [aFloor()] }), props: { phone: true } });
    expect(empty.hint()).toBe('');
    await empty.tap(empty.zooms()[1]);
    expect(empty.hint()).toBe('1,5× ingezoomd · sleep om te schuiven');
  });

  test('what is drawn anew while the plan lies still asks nobody what would go along with it', async () => {
    const plan = await planSection({ props: { phone: true } });
    const goes = vi.spyOn(plan.layer(), 'goes');
    plan.element.requestUpdate();
    await plan.settled();
    expect(goes).not.toHaveBeenCalled();
    await plan.tap(plan.zooms()[1]);
    expect(goes).toHaveBeenCalled();
  });

  test('a finger that slides is no tap on what it came down on', async () => {
    const plan = await planSection({ props: { phone: true } });
    await plan.tap(plan.zooms()[1]);
    const told = plan.points().map((point) => vi.spyOn(point, 'slid'));
    const stage = plan.all('.stage')[0]!;
    const finger = (type: string, x: number) => stage.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: 200, pointerId: 1, isPrimary: true, button: 0, buttons: 1, pointerType: 'touch', bubbles: true, composed: true }));
    finger('pointerdown', 500);
    finger('pointermove', 440);
    expect(told.every((one) => one.mock.calls.length === 1)).toBe(true);
    // what stands on the plan goes along: all of it as one, in what holds the drawing and the points
    const holds = plan.all<HTMLElement>('.inner')[0]!;
    expect(holds.contains(plan.point('t-a@0')) && holds.contains(plan.all('mh-plan-drawing')[0]!)).toBe(true);
    expect(holds.style.transform).toMatch(/^translate\(/);
    finger('pointerup', 440);
    await plan.settled();
    expect([holds.style.transform, plan.point('t-a@0').style.transform]).toEqual(['', '']);
  });
});

describe('as a panel', () => {
  test('a plan with room beside it takes the height of the buttons too, and those stand in that room', async () => {
    const near = planned(LAMPS.slice(0, 2).map((id) => lampTile(id)), { 't-a': [aSpot({ x: 200, y: 200, look: 'dot' })], 't-b': [aSpot({ x: 205, y: 200, look: 'dot' })] }, { floors: [aFloor('f-in', { w: 1000, h: 1000 })] });
    const aside = (plan: Awaited<ReturnType<typeof planSection>>) => [plan.drawing().fit!.box.h, plan.all('.under').map(({ classList }) => classList.contains('aside'))];
    expect(aside(await planSection({ section: near, props: { panel: true }, room: { w: 1000, h: 500 } }))).toEqual([560, [true]]);
    expect(aside(await planSection({ section: near, props: { panel: true }, room: { w: 760, h: 500 } }))).toEqual([500, [false]]);
    expect(aside(await planSection({ section: near, room: { w: 1000, h: 500 } }))).toEqual([500, [false]]);
    // without anything on it there is a line below it that says so
    expect((await planSection({ section: planned([], {}, { floors: [aFloor('f-in', { w: 1000, h: 1000 })] }), props: { panel: true }, room: { w: 1000, h: 500 } })).drawing().fit!.box.h).toBe(500);
  });
});

describe('a quarter turn', () => {
  const long = () => planned(LAMPS.map((id) => lampTile(id)), SPOTS, { floors: [DOWN] });

  test.each([
    ['on the page, from its top to the bar with the dashboards', 230, true, 554], ['anywhere else', 230, false, 600], ['with room to spare', 40, true, 600], ['so low that little would be left of it', 400, true, 600],
  ])('makes a plan as high as it can be seen as a whole: %s', async (_where, top, onPage, high) => {
    vi.stubGlobal('innerHeight', 860);
    vi.stubGlobal('scrollY', 100);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, top - 100, 340, 600));
    const plan = await planSection({ section: long(), props: { phone: true, onPage }, room: { w: 340, h: 600 }, upright: true });
    expect(plan.drawing().fit!.box.h).toBeCloseTo(high);
    // one that does not lie on its side is as wide as there is room
    const flat = await planSection({ section: long(), props: { phone: true, onPage }, room: { w: 340, h: 600 } });
    expect(flat.drawing().fit!.box.w).toBeCloseTo(340);
  });

  test('is only for a long plan on a phone that is upright', async () => {
    for (const [phone, upright, turned] of [[true, true, true], [true, false, false], [false, true, false]] as const) {
      const plan = await planSection({ section: long(), props: { phone }, room: { w: 340, h: 600 }, upright });
      expect([phone, upright, plan.drawing().fit!.turned]).toEqual([phone, upright, turned]);
      expect(plan.hint()).toBe(turned ? 'Een kwartslag gedraaid: zo past alles' : '');
      plan.element.remove();
    }
    const never = await planSection({ section: planned([], {}, { floors: [DOWN], turn: 'never' }), props: { phone: true }, room: { w: 340, h: 600 }, upright: true });
    expect(never.drawing().fit!.turned).toBe(false);
    const square = await planSection({ section: planned([], {}, { floors: [aFloor('f-in', { h: 700 })] }), props: { phone: true }, room: { w: 340, h: 600 }, upright: true });
    expect(square.drawing().fit!.turned).toBe(false);
  });

  test('goes with the phone, and it is read as it is seen then', async () => {
    const plan = await planSection({ section: long(), props: { phone: true }, room: { w: 340, h: 600 }, upright: true });
    const order = () => plan.points().map(({ view }) => view!.id);
    // the left of the plan is at the top, and its lower half at the left
    expect(order()).toEqual(['t-c@0', 't-a@0', 't-d@0', 't-b@0']);
    await plan.resize({ w: 700, h: 280 }, false);
    expect([plan.drawing().fit!.turned, order()]).toEqual([false, ['t-a@0', 't-b@0', 't-c@0', 't-d@0']]);
  });

  test('leaves only the number of a value', async () => {
    const warm = device({ id: 'warm', name: 'Woonkamer', caps: [cap('measure_temperature', { value: 22.4, units: '°C' }), cap('measure_humidity', { value: 33, units: '%' })] });
    const tile = { kind: 'multi', id: 't-warm', deviceId: 'warm', size: 'double', capabilityIds: ['measure_temperature', 'measure_humidity'] } as unknown as DeviceTileSpec;
    const section = planned([tile], { 't-warm': [aSpot({ look: 'value' })] }, { floors: [DOWN] });
    for (const [upright, more] of [[true, 0], [false, 1]] as const) {
      const plan = await planSection({ section, devices: [warm], props: { phone: true }, room: { w: 340, h: 600 }, upright });
      expect(plan.drawing().shadowRoot!.querySelectorAll('.pill .more')).toHaveLength(more);
      plan.element.remove();
    }
  });
});

test('over a photo what is said under the drawing, and the button beside that, each bring a small ground; an empty hint has none', async () => {
  const plan = await planSection({ section: planned([lampTile('a')], {}), props: { canPlan: true } });
  expect(plan.element.hasAttribute('over-photo')).toBe(false);
  await plan.set({ overPhoto: true });
  expect(plan.element.hasAttribute('over-photo')).toBe(true);
  const css = [(customElements.get('mh-plan-section') as unknown as { styles: unknown }).styles].flat(Infinity as 1).map((sheet) => String((sheet as { cssText?: string }).cssText ?? '')).join(' ').replace(/\/\*.*?\*\//gs, '').replace(/\s+/g, ' ');
  expect(css).toContain(':host([over-photo]) p:not(:empty), :host([over-photo]) .empty > mh-button { background: var(--photo-text-bg); box-shadow: inset 0 0 0 var(--photo-edge-width) var(--photo-edge); }');
  // what stands there: a hint without words has no ground to show
  const under = (one: typeof plan) => one.all('p, .empty > mh-button').map(({ localName, className, textContent }) => [`${localName}.${className}`, textContent!.trim() !== '']);
  expect(under(plan)).toEqual([['p.', true], ['mh-button.', true]]);
  expect(under(await planSection({ section: near(), props: { overPhoto: true, phone: true } }))).toEqual([['p.hint', true]]);
  expect(under(await planSection({ section: planned([], {}, { floors: [aFloor()] }), props: { overPhoto: true, phone: true } }))).toEqual([['p.', true], ['p.hint', false]]);
});

describe('without anything on it', () => {
  test('it says so, with the way to change that only for who can', async () => {
    const empty = () => planned([lampTile('a')], {});
    const plan = await planSection({ section: empty() });
    expect([plan.all('.empty')[0]!.textContent!.trim(), plan.all('.empty mh-button').length]).toEqual(['Nog geen apparaten op de plattegrond', 0]);
    await plan.set({ canPlan: true });
    const [button] = plan.all('.empty mh-button');
    expect(button!.textContent!.trim()).toBe('Bewerken');
    button!.click();
    expect(plan.asked).toEqual([{ sectionId: 'own:plan' }]);
    // on a plan with something on another floor it is only that floor that has none
    const other = await planSection({ section: planned([lampTile('a')], { 't-a': dot(100, 100, 'f-up') }) });
    expect(other.all('.empty')).toHaveLength(0);
    expect((await planSection({ section: house() })).all('.empty')).toHaveLength(0);
  });
});

describe('the tabs of the floors', () => {
  const tabs = async (section = house(), devices = HOUSE) => {
    const plan = await planSection({ section, devices });
    const element = document.createElement('mh-plan-tabs');
    Object.assign(element, { section, ctx: plan.ctx, floor: '' });
    document.body.append(element);
    await plan.settled();
    await element.updateComplete;
    const all = () => [...element.shadowRoot!.querySelectorAll<HTMLElement>('[role="tab"]')];
    return { ...plan, element, tabs: all, said: () => all().map((tab) => tab.getAttribute('aria-label') ?? tab.textContent!.trim()) };
  };

  test('are there with more than one floor, by its name or else its number', async () => {
    const { element, tabs: all, said } = await tabs(planned([], {}, { floors: [DOWN, { ...UP, name: '' }] }));
    expect([element.shadowRoot!.querySelector('[role="tablist"]')!.getAttribute('aria-label'), said(), all().map((tab) => tab.getAttribute('aria-selected'))]).toEqual(['Verdiepingen', ['Beneden', 'Verdieping 2'], ['true', 'false']]);
    const one = await tabs(planned([], {}, { floors: [DOWN] }));
    expect(one.tabs()).toHaveLength(0);
  });

  test('ask for a floor with a tap and with the arrows', async () => {
    const plan = await tabs();
    plan.tabs()[1]!.click();
    expect(plan.floors).toEqual([{ id: 'f-up' }]);
    plan.tabs()[0]!.focus();
    await plan.press('ArrowRight');
    expect([plan.floors.at(-1), plan.element.shadowRoot!.activeElement]).toEqual([{ id: 'f-up' }, plan.tabs()[1]]);
    expect(plan.tabs().map((tab) => tab.getAttribute('tabindex'))).toEqual(['0', '-1']);
  });

  test('have a red dot for each floor with an alarm, and say how many', async () => {
    const section = planned([smokeTile('smoke'), smokeTile('other')], { 't-smoke': [aSpot({ floor: 'f-up' })], 't-other': [aSpot({ floor: 'f-up' })] });
    const plan = await tabs(section, [smoke('smoke', 'Rookmelder'), smoke('other', 'Zolder')]);
    const dots = () => plan.tabs().map((tab) => tab.querySelectorAll('.alarm').length);
    expect([plan.said(), dots()]).toEqual([['Beneden', 'Boven'], [0, 0]]);
    await plan.say('smoke', 'alarm_smoke', true);
    await plan.element.updateComplete;
    expect([plan.said(), dots()]).toEqual([['Beneden', 'Boven, 1 alarm'], [0, 1]]);
    await plan.say('other', 'alarm_smoke', true);
    await plan.element.updateComplete;
    expect(plan.said()).toEqual(['Beneden', 'Boven, 2 alarmen']);
  });
});
