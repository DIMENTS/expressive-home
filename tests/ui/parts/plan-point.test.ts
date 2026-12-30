// @vitest-environment happy-dom
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { DeviceTileSpec, TileSpec } from '../../../src/dashboard/types';
import type { Device } from '../../../src/homey/types';
import { ROOMS_ID, roomBoardId } from '../../../src/layout/types';
import { fitOf, type Rect, type Sight } from '../../../src/plan/geometry';
import type { PlanSpot } from '../../../src/plan/types';
import type { BoxContext, UiContext } from '../../../src/ui/app/context';
import { PlanModel, type PointView, type RoomView, type WayView } from '../../../src/ui/model/plan-view';
import { lampColour } from '../../../src/ui/parts/plan-glow';
import { openRoom, type MhPlanPlace, type MhPlanPoint } from '../../../src/ui/parts/plan-point';
import '../../../src/ui/parts/plan-point';
import { cap, device } from '../../helpers/build';
import { guards } from '../../helpers/devices';
import { fakeFiles, filesContext } from '../../helpers/files';
import { inside, key, mount, record, settle } from '../../helpers/mount';
import { goneIn, plannedSection, pointIn } from '../../helpers/plan-points';
import { aFloor } from '../../helpers/plans';
import { fakeContext } from '../../helpers/ui-context';

beforeEach(() => { document.body.replaceChildren(); });

const flag = (id: string, value: boolean | null, setable = false) => cap(id, { type: 'boolean', value, setable });
const lamp = (on = true, partial: Partial<Device> = {}): Device => device({
  id: 'lamp', name: 'Leeslamp', deviceClass: 'light',
  caps: [flag('onoff', on, true), cap('dim', { min: 0, max: 1, setable: true, value: 0.4 }), cap('light_temperature', { min: 0, max: 1, value: 0.25 })], ...partial,
});
const lampTile = (partial: Partial<DeviceTileSpec> = {}): DeviceTileSpec => ({ kind: 'light', id: 't-lamp', deviceId: 'lamp', size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim', ...partial }) as DeviceTileSpec;
const plug = (on: boolean, partial: Partial<Device> = {}): Device => device({ id: 'plug', name: 'Pomp', deviceClass: 'socket', caps: [flag('onoff', on, true)], ...partial });
const plugTile = (partial: Partial<DeviceTileSpec> = {}): DeviceTileSpec => ({ kind: 'switch', id: 't-plug', deviceId: 'plug', size: 'single', onoffCapabilityId: 'onoff', detailCapabilityId: null, ...partial }) as DeviceTileSpec;
const lockTile = (partial: Partial<DeviceTileSpec> = {}): DeviceTileSpec => ({ kind: 'guard', id: 't-lock', deviceId: guards.lock.id, size: 'single', ...partial }) as DeviceTileSpec;
const flagTile = (d: Device, capabilityId: string): DeviceTileSpec => ({ kind: 'generic', id: `t-${d.id}`, deviceId: d.id, size: 'single', capabilityId }) as DeviceTileSpec;
const warmth = (value = 22.4): Device => device({ id: 'warm', name: 'Woonkamer', caps: [cap('measure_temperature', { value, units: '°C' })] });
const warmTile: DeviceTileSpec = { kind: 'sensor', id: 't-warm', deviceId: 'warm', size: 'single', capabilityId: 'measure_temperature', showCapabilityTitle: false };
/** The same device with a battery that is almost flat. */
const low = (d: Device): Device => ({ ...d, capabilityOrder: [...d.capabilityOrder, 'measure_battery'], capabilities: { ...d.capabilities, measure_battery: cap('measure_battery', { value: 5 }) } });
const motion = (value: boolean): Device => device({ id: 'motion', name: 'Hal', caps: [flag('alarm_motion', value)] });

/** The floor of the tests on a box twice as small as its units: 1000 by 400 in 500 by 200. */
const FIT = fitOf({ w: 1000, h: 400 }, { w: 500, h: 200 }, false);
const TURNED = fitOf({ w: 1000, h: 400 }, { w: 200, h: 500 }, true);

const put = (ctx: UiContext, view: PointView, props: Partial<MhPlanPoint> = {}): Promise<MhPlanPoint> => mount<MhPlanPoint>('mh-plan-point', { ctx, view, fit: FIT, ...props });
/** The point of one device, in a house with only that. */
const one = (d: Device, spec: DeviceTileSpec, spot: Partial<PlanSpot> = {}, props: Partial<MhPlanPoint> = {}): Promise<MhPlanPoint> => { const { ctx } = fakeContext([d]); return put(ctx, pointIn(ctx, spec, spot), props); };
const button = (point: Element): HTMLElement => inside(point, 'button.touch');
const face = (point: Element): HTMLElement => inside(point, '.face');
const has = (point: Element, selector: string): boolean => point.shadowRoot!.querySelector(selector) !== null;
const given = (element: HTMLElement, ...names: string[]): string[] => names.map((name) => element.style.getPropertyValue(name));

/** What the rules of a part say, without the comments. */
const css = (tag = 'mh-plan-point'): string => {
  const flat = (styles: unknown): string => (Array.isArray(styles) ? styles.map(flat).join('\n') : String((styles as { cssText?: string }).cssText ?? ''));
  return flat((customElements.get(tag) as unknown as { styles: unknown }).styles).replace(/\/\*[\s\S]*?\*\//g, '');
};
/** What every rule with exactly this selector says. */
const rule = (selector: string, tag?: string): string => [...css(tag).matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, name]) => name!.trim() === selector).map(([, , says]) => says!.replace(/\s+/g, ' ').trim()).join(' ');

describe('a lamp', () => {
  test('that is on is a dot in the colour of its glow, within a ring of two lines', async () => {
    const point = await one(lamp(), lampTile(), { look: 'dot' });
    expect(face(point).className.split(' ')).toEqual(expect.arrayContaining(['dot', 'on', 'normal']));
    expect(given(face(point), '--_colour')).toEqual([lampColour(point.view!.light!.colour)]);
    // one line has too little contrast on one glow or another; of two that differ this much one always stands out
    expect(rule('.dot.on')).toContain('border: var(--plan-dot-edge) solid var(--plan-room)');
    expect(rule('.dot.on')).toContain('box-shadow: 0 0 0 var(--plan-dot-ring) var(--plan-ring)');
    expect(rule('.dot.on')).toContain('var(--_colour');
  });

  test('that is off is a hollow one, and one that needs attention still says which of the two it is', async () => {
    const off = await one(lamp(false), lampTile(), { look: 'dot' });
    expect([face(off).classList.contains('on'), rule('.dot')]).toEqual([false, expect.stringContaining('background: var(--plan-room)')]);
    const flat = (on: boolean): Device => low(lamp(on));
    for (const on of [true, false]) {
      const point = await one(flat(on), lampTile(), { look: 'dot' });
      expect([point.view!.tone, face(point).classList.contains('on'), has(point, '.sign-of-attention')]).toEqual(['warn', on, true]);
    }
  });

  test('that is a strip is a line as long as it is, and is touched over its whole length', async () => {
    const point = await one(lamp(), lampTile(), { look: 'dot', strip: { length: 300, turn: 0 } });
    expect([face(point).classList.contains('strip'), face(point).classList.contains('upright'), given(point, '--_long')]).toEqual([true, false, ['150px']]);
    expect(rule('.strip.face')).toContain('width: var(--_long); height: var(--plan-strip)');
    expect(rule('.strip.face.upright')).toBe('width: var(--plan-strip); height: var(--_long);');
    // what is touched is as large as what is in it, and never smaller than a finger needs: it has no width of its own to be smaller than its strip
    expect(rule('.box')).toBe('display: grid; min-width: var(--target-min); min-height: var(--target-min);');
    expect(css()).not.toContain('.box.strip');
    // as long as it is drawn while the plan is zoomed in, and on its side with it
    const zoomed: Sight = { zoom: 2, dx: 0, dy: 0 };
    point.sight = zoomed;
    await settle(point);
    expect(given(point, '--_long')).toEqual(['300px']);
    Object.assign(point, { sight: { zoom: 1, dx: 0, dy: 0 }, fit: TURNED });
    await settle(point);
    expect([face(point).classList.contains('upright'), given(point, '--_long')]).toEqual([true, ['150px']]);
    const upright = await one(lamp(), lampTile(), { look: 'dot', strip: { length: 300, turn: 90 } });
    expect(face(upright).classList.contains('upright')).toBe(true);
  });
});

describe('a point beside a shape that takes its colour', () => {
  const area = { x: 400, y: 100, w: 300, h: 200 };
  const garage: DeviceTileSpec = { ...lockTile(), id: 't-garage', deviceId: guards.garage.id } as DeviceTileSpec;
  const alarm: DeviceTileSpec = { ...lockTile(), id: 't-alarm', deviceId: guards.alarm.id } as DeviceTileSpec;
  const contact = (value: boolean): Device => device({ id: 'contact', name: 'Raam', caps: [flag('alarm_contact', value)] });

  test('of a lamp is a small dot, also of a strip, that is touched and heard as ever', async () => {
    const [plain, point] = [await one(lamp(), lampTile(), { look: 'dot' }), await one(lamp(), lampTile(), { look: 'area', area, size: 'large', strip: { length: 300, turn: 0 } })];
    expect(face(point).className.split(' ')).toEqual(['face', 'dot', 'small', 'on']);
    expect(given(face(point), '--_colour')).toEqual([lampColour(point.view!.light!.colour)]);
    expect([given(point, '--_long'), button(point).getAttribute('aria-label')]).toEqual([[''], button(plain).getAttribute('aria-label')]);
    expect(has(point, '.more')).toBe(true);
  });

  test.each<[name: string, d: Device, spec: DeviceTileSpec, icon: string, word: string]>([
    ['a lock', guards.lock, lockTile(), 'lock', 'Op slot'],
    ['a garage door', guards.garage, garage, 'garage_home', 'Dicht'],
    ['a house alarm', guards.alarm, alarm, 'shield', 'Uit'],
    ['a contact that is open', contact(true), flagTile(contact(true), 'alarm_contact'), 'door_open', 'Open'],
    ['movement', motion(true), flagTile(motion(true), 'alarm_motion'), 'sensors', 'Beweging'],
  ])('of %s keeps the icon and the word of how it is', async (_name, d, spec, icon, word) => {
    const point = await one(d, spec, { look: 'area', area });
    expect([face(point).classList.contains('real'), inside(point, '.face mh-icon').getAttribute('name'), inside(point, '.words').textContent!.trim()]).toEqual([true, icon, word]);
  });

  test('has no ring for movement: the shape says that, but not in an alarm', async () => {
    const ring = async (d: Device, spot: Partial<PlanSpot>): Promise<boolean> => has(await one(d, flagTile(d, 'alarm_motion'), spot), '.pulse');
    expect([await ring(motion(true), {}), await ring(motion(true), { look: 'area', area })]).toEqual([true, false]);
    const { ctx } = fakeContext([motion(true)]);
    const view: PointView = { ...pointIn(ctx, flagTile(motion(true), 'alarm_motion'), { look: 'area', area }), tone: 'alarm' };
    expect([view.pulse, has(await put(ctx, view), '.pulse')]).toEqual([true, true]);
  });
});

describe('where it stands', () => {
  test('is on its place in the box of the drawing, from which everything of it is reckoned', async () => {
    const point = await one(lamp(), lampTile(), { look: 'dot', x: 300, y: 100 });
    expect(given(point, '--_x', '--_y')).toEqual(['150px', '50px']);
    point.sight = { zoom: 2, dx: -40, dy: -10 };
    await settle(point);
    expect(given(point, '--_x', '--_y')).toEqual(['260px', '90px']);
    // no size of its own: its corner is its place, also for what moves it along with the plan
    expect(rule(':host')).toMatch(/position: absolute; left: var\(--_x\); top: var\(--_y\); width: 0; height: 0/);
  });

  test('is not seen before anybody knows where that is', async () => {
    const point = await one(lamp(), lampTile(), { look: 'dot' }, { fit: null });
    expect(point.shadowRoot!.querySelector('button')).toBeNull();
  });
});

describe('what is touched', () => {
  test('is a real button of 48 by 48, however small what is seen of it, with the words a screen reader hears', async () => {
    for (const size of ['small', undefined, 'large'] as const) {
      const point = await one(plug(true), plugTile(), { ...(size ? { size } : {}) });
      expect([button(point).tagName, button(point).getAttribute('aria-label'), face(point).classList.contains(size ?? 'normal')]).toEqual(['BUTTON', 'Pomp, Aan, Woonkamer', true]);
    }
    expect(rule('.box')).toContain('min-width: var(--target-min); min-height: var(--target-min)');
    expect(rule('.touch')).toContain('place-self: stretch');
    // the corners too, which are not seen
    for (const tag of ['mh-plan-point', 'mh-plan-place']) expect(rule('.touch', tag)).not.toContain('border-radius');
    expect(rule('.touch:focus-visible .face')).toContain('outline: var(--focus-width) solid var(--focus-color)');
    // holding it selects no text
    expect(rule('.touch')).toContain('-webkit-user-select: none; user-select: none');
    // the size only says how large what is seen is
    expect([rule('.sign.small'), rule('.sign.large'), rule('.dot.small'), rule('.dot.large')]).toEqual([
      expect.stringContaining('--_size: var(--plan-icon-small)'), expect.stringContaining('--_size: var(--plan-icon-large)'), expect.stringContaining('--_size: var(--plan-dot-small)'), expect.stringContaining('--_size: var(--plan-dot-large)'),
    ]);
    expect(css()).not.toMatch(/\.box\.(small|large)/);
  });

  test('is heard with the text of somebody\'s own after all that its tile says, and not while the dashboard is arranged', async () => {
    const point = await one(warmth(), warmTile, { look: 'value' }, { own: '22,4 °C, vocht 48%' });
    expect(button(point).getAttribute('aria-label')).toBe('Woonkamer, 22,4 °C, Woonkamer, 22,4 °C, vocht 48%');
    point.own = '';
    await settle(point);
    expect(button(point).getAttribute('aria-label')).toBe(point.view!.said);
    Object.assign(point, { own: 'Vocht 48%', editing: true });
    await settle(point);
    expect(button(point).getAttribute('aria-label')).toBe('Woonkamer, menu openen');
  });

  test('says whether it is on where a tap switches it, and not where a tap does something else', async () => {
    const pressed = async (d: Device, spec: DeviceTileSpec): Promise<string | null> => button(await one(d, spec)).getAttribute('aria-pressed');
    expect([await pressed(plug(true), plugTile()), await pressed(plug(false), plugTile()), await pressed(plug(true), plugTile({ tap: { do: 'open' } })), await pressed(guards.lock, lockTile())]).toEqual(['true', 'false', null, null]);
  });

  test('of a value is its whole pill, where the drawing put that', async () => {
    const point = await one(warmth(), warmTile, { look: 'value', x: 20, y: 200 });
    expect([face(point).className, button(point).querySelector('mh-icon'), given(inside(point, '.box'), '--_across', '--_down')]).toEqual(['face pill', null, ['0px', '0px']]);
    point.pill = { x: 0, y: 84, w: 120, h: 32 };
    await settle(point);
    // its place is at 10, 100: beside the edge the pill is not around it
    expect(given(inside(point, '.box'), '--_across', '--_down', '--_wide', '--_high')).toEqual(['50px', '0px', '120px', '32px']);
    expect(rule('.box, .words, .name')).toContain('translate: calc(var(--_across, 0px) - 50%) calc(var(--_down, 0px) - 50%)');
    expect(rule('.pill.face')).toContain('width: var(--_wide, 0px); height: var(--_high, 0px)');
  });

  test('comes to the Tab key only where the whole plan has its stop', async () => {
    const point = await one(plug(true), plugTile());
    const stops = (): (string | null)[] => ['.touch', '.more'].map((selector) => inside(point, selector).getAttribute('tabindex'));
    expect(stops()).toEqual([null, null]);
    point.stop = false;
    await settle(point);
    expect(stops()).toEqual(['-1', '-1']);
    point.focus();
    expect(point.shadowRoot!.activeElement).toBe(button(point));
  });

  test('does what a tap on it does for who chose it from a list', async () => {
    const point = await one(plug(true), plugTile());
    point.activate();
    expect(point.ctx!.actions.toggle).toHaveBeenCalledTimes(1);
    const menus = record<{ tileId: string }>(point, 'tile-menu');
    point.editing = true;
    await settle(point);
    point.activate();
    expect([menus, vi.mocked(point.ctx!.actions.toggle).mock.calls.length]).toEqual([[{ tileId: point.view!.tileId }], 1]);
  });

  test('is found by who looks for places, with how large the words are and how far below its place it can be seen', async () => {
    const sized = (element: HTMLElement, w: number, h: number): void => { Object.defineProperty(element, 'offsetWidth', { value: w }); Object.defineProperty(element, 'offsetHeight', { value: h }); };
    const point = await one(guards.lock, lockTile(), { x: 300, y: 100 });
    sized(inside(point, '.box'), 48, 48);
    sized(inside(point, '.seen'), 36, 36);
    sized(inside(point, '.words'), 70, 21);
    expect(point.stands()).toEqual({ touch: { x: 126, y: 26, w: 48, h: 48 }, foot: 18, real: { w: 70, h: 21 } });
    const value = await one(warmth(), warmTile, { look: 'value', x: 20, y: 200 }, { pill: { x: 0, y: 84, w: 120, h: 32 } });
    sized(inside(value, '.box'), 120, 48);
    sized(inside(value, '.seen'), 120, 32);
    expect(value.stands()).toEqual({ touch: { x: 0, y: 76, w: 120, h: 48 }, foot: 16, real: null });
    value.fit = null;
    await settle(value);
    expect(value.stands()).toBeNull();
    // the ring around a lamp is seen too: a name under it keeps clear of that
    expect([rule('.dot'), rule('.dot.on'), rule('.strip.face'), rule('.strip.face.on')]).toEqual([
      expect.stringContaining('margin: var(--plan-dot-edge)'), expect.stringContaining('margin: var(--plan-dot-ring)'), expect.stringContaining('margin: var(--plan-dot-edge)'), expect.stringContaining('margin: calc(var(--plan-dot-edge) + var(--plan-dot-ring))'),
    ]);
  });
});

describe('the state that is always the real one', () => {
  const words = (point: Element): HTMLElement => inside(point, '.words');
  const WORD: Rect = { x: 220, y: 124, w: 70, h: 21 };

  test('is there by icon and word, whatever it was asked to look like, in letters no theme can change', async () => {
    for (const spot of [{ look: 'icon' }, { look: 'dot', text: 'none' }, { look: 'value', size: 'small', text: 'value' }] as const) {
      const point = await one(guards.lock, lockTile({ icon: 'star' }), spot, { word: WORD });
      const { real } = point.view!;
      expect([spot.look, face(point).className]).toEqual([spot.look, 'face sign real']);
      expect([face(point).querySelector('mh-icon')!.getAttribute('name'), words(point).textContent!.trim(), words(point).classList.contains('unplaced')]).toEqual([real!.icon, real!.text, false]);
      expect(real!.text).toBe('Op slot');
    }
    expect(rule('.words')).toContain('font-family: var(--font-family-safe)');
    expect(rule('.words')).toContain('font-size: var(--box-state-size)');
    expect(rule('.words')).toContain('background: var(--plan-real-bg); color: var(--plan-real-fg)');
  });

  test('is as large as on a tile: what a theme can make small has no part in it', () => {
    expect(rule('.sign.real')).toContain('--icon-size: var(--box-state-icon)');
    expect(rule('.sign.real')).toContain('background: var(--plan-real-bg); color: var(--plan-real-fg)');
    expect(rule('.sign.real')).toMatch(/--_size: calc\(var\(--box-state-icon\) \+ 2 \* var\(--space-10\)\)/);
    expect(`${rule('.sign.real')} ${rule('.words')}`).not.toMatch(/--plan-(icon|dot|name|pill)/);
    // after every size somebody can choose
    expect(css().indexOf('.sign.real')).toBeGreaterThan(css().indexOf('.sign.large'));
  });

  test('stands where a place was found for it, above its point too', async () => {
    const point = await one(guards.lock, lockTile(), { x: 500, y: 200 }, { word: WORD });
    expect(given(words(point), '--_across', '--_down')).toEqual(['5px', '34.5px']);
    point.word = { ...WORD, y: 60 };
    await settle(point);
    expect(given(words(point), '--_across', '--_down')).toEqual(['5px', '-29.5px']);
    expect(words(point).getAttribute('aria-hidden')).toBe('true');
    // nothing is touched there, and it is not in what is
    expect([rule('.words, .name').includes('pointer-events: none'), button(point).contains(words(point))]).toEqual([true, false]);
  });

  test('keeps its icon where there is no room for the word; what somebody chose goes then', async () => {
    const files = filesContext(fakeFiles([{ name: 'deur' }]));
    const { ctx } = fakeContext([guards.lock]);
    ctx.files = files;
    const point = await put(ctx, pointIn(ctx, lockTile({ photo: 'asset:deur' })), { word: WORD });
    const photo = (): Element | null => point.shadowRoot!.querySelector('mh-photo');
    // under it, never in the place of it
    expect([photo()!.closest('.words') !== null, face(point).querySelector('mh-photo'), face(point).querySelector('mh-icon')!.getAttribute('name')]).toEqual([true, null, 'lock']);
    point.word = null;
    await settle(point);
    // still there to be measured
    expect([words(point).classList.contains('unplaced'), rule(':is(.words, .name).unplaced')]).toEqual([true, 'visibility: hidden;']);
    expect(face(point).querySelector('mh-icon')!.getAttribute('name')).toBe('lock');
  });

  test('has an icon of the house beside its word at most', async () => {
    const { ctx } = fakeContext([guards.lock]);
    ctx.files = filesContext(fakeFiles([{ name: 'slotje', kind: 'icon' }]));
    const point = await put(ctx, pointIn(ctx, lockTile({ iconFile: { file: 'asset:slotje' } })), { word: WORD });
    const icons = [...point.shadowRoot!.querySelectorAll<HTMLElement & { file: unknown }>('mh-icon')].filter((icon) => !icon.closest('.more'));
    expect(icons.map((icon) => [icon.closest('.words') !== null, icon.file !== null && icon.file !== undefined])).toEqual([[false, false], [true, true]]);
  });

  describe('and is never the text that somebody wrote under it', () => {
    const contact = device({ id: 'contact', name: 'Raam', caps: [flag('alarm_contact', true)] });
    const smoke = device({ id: 'smoke', name: 'Rookmelder', caps: [flag('alarm_smoke', false)] });
    const gate = device({ id: 'gate', name: 'Poort', deviceClass: 'sensor', caps: [flag('locked', false)] });
    const open = (d: Device, id: string, value: boolean | string): Device => ({ ...d, capabilities: { ...d.capabilities, [id]: { ...d.capabilities[id]!, value } } });
    const guard = (d: Device): DeviceTileSpec => ({ ...lockTile(), id: `t-${d.id}`, deviceId: d.id }) as DeviceTileSpec;

    test.each<[name: string, d: Device, spec: DeviceTileSpec, icon: string, word: string]>([
      ['a lock that is open', open(guards.lock, 'locked', false), guard(guards.lock), 'lock_open', 'Van slot'],
      ['a garage door that is open', open(guards.garage, 'garagedoor_closed', false), guard(guards.garage), 'garage_home', 'Open'],
      ['a house alarm', guards.alarm, guard(guards.alarm), 'shield', 'Uit'],
      ['a contact that is open', contact, flagTile(contact, 'alarm_contact'), 'door_open', 'Open'],
      ['a smoke detector', smoke, flagTile(smoke, 'alarm_smoke'), 'detector_smoke', 'Geen rook'],
      ['a lock that can only be read', gate, flagTile(gate, 'locked'), 'lock_open', 'Van slot'],
    ])('%s', async (_name, d, spec, icon, word) => {
      const { ctx } = fakeContext([d]);
      ctx.files = filesContext(fakeFiles([{ name: 'deur' }, { name: 'dicht', kind: 'icon' }]));
      for (const chosen of [{}, { photo: 'asset:deur' }, { iconFile: { file: 'asset:dicht' } }, { photo: 'asset:deur', iconFile: { file: 'asset:dicht' } }] as Partial<DeviceTileSpec>[]) {
        for (const text of ['name', 'none'] as const) {
          const view = pointIn(ctx, { ...spec, ...chosen } as DeviceTileSpec, { text, label: { text: 'Op slot' } });
          const point = await put(ctx, view, { own: 'Op slot', word: WORD });
          const sign = face(point).querySelector<HTMLElement & { file: unknown }>('mh-icon')!;
          expect([face(point).className, sign.getAttribute('name'), sign.file ?? null, words(point).textContent!.trim(), words(point).classList.contains('unplaced')]).toEqual(['face sign real', icon, null, word, false]);
          // heard after how it really is, and seen nowhere in it: the drawing has it
          expect(button(point).getAttribute('aria-label')).toBe(`${view.said}, Op slot`);
          expect(view.said).toContain(word);
          expect(point.shadowRoot!.textContent).not.toContain('Op slot');
          // without room for the word the icon stays, and what was chosen goes along with the word
          point.word = null;
          await settle(point);
          expect([sign.getAttribute('name'), words(point).classList.contains('unplaced'), [...point.shadowRoot!.querySelectorAll('mh-photo')].every((photo) => photo.closest('.words'))]).toEqual([icon, true, true]);
        }
      }
    });
  });

  test('is there in an alarm too: beside the red mark, or with its word', async () => {
    const lock: Device = { ...guards.lock, capabilityOrder: [...guards.lock.capabilityOrder, 'alarm_tamper'], capabilities: { ...guards.lock.capabilities, alarm_tamper: flag('alarm_tamper', true) } };
    const point = await one(lock, lockTile());
    expect([point.view!.tone, face(point).className.includes('alarm'), inside(point, '.beside mh-icon').getAttribute('name')]).toEqual(['alarm', true, 'lock']);
    expect(rule('.alarm.face')).toContain('background: var(--chip-alert-bg)');
    // over the mark there is the label of the alarm, or under it: as much room as there is above and under
    expect(rule('.beside')).toContain('--icon-size: var(--box-state-icon)');
    for (const [selector, size] of [['.box', 48], ['.seen', 22], ['.beside', 20]] as const) for (const name of ['offsetWidth', 'offsetHeight']) Object.defineProperty(inside(point, selector), name, { value: size });
    // half the mark, a little between and the icon
    expect(point.stands()!.over).toBe(33);
    point.word = WORD;
    await settle(point);
    expect([has(point, '.beside'), words(point).querySelector('mh-icon')!.getAttribute('name'), words(point).textContent!.trim()]).toEqual([false, 'lock', 'Op slot']);
  });

  test('lies outside the drawing that own CSS can reach, and nothing in a point has a name', async () => {
    const { ctx } = fakeContext([guards.lock, motion(true), lamp(), warmth(9)]);
    ctx.files = filesContext(fakeFiles([{ name: 'deur' }]));
    const specs = [lockTile({ photo: 'asset:deur' }), flagTile(motion(true), 'alarm_motion'), lampTile({ hold: { do: 'open' } }), warmTile];
    for (const spec of specs) {
      const point = await put(ctx, pointIn(ctx, spec), { word: WORD });
      const all = [point, ...point.shadowRoot!.querySelectorAll('*')];
      expect([spec.id, all.filter((element) => element.hasAttribute('part') || element.hasAttribute('exportparts') || element.localName === 'mh-plan-drawing')]).toEqual([spec.id, []]);
    }
  });
});

describe('what it says besides', () => {
  test('an icon is that of its tile, or its photo; filled while it is on', async () => {
    const [on, off] = [await one(plug(true), plugTile({ icon: 'water_drop' })), await one(plug(false), plugTile({ icon: 'water_drop' }))];
    expect([on, off].map((point) => [face(point).classList.contains('on'), face(point).querySelector('mh-icon')!.getAttribute('name'), face(point).querySelector('mh-icon')!.hasAttribute('filled')])).toEqual([[true, 'water_drop', true], [false, 'water_drop', false]]);
    const { ctx } = fakeContext([plug(true)]);
    ctx.files = filesContext(fakeFiles([{ name: 'pomp' }, { name: 'tekening', kind: 'icon' }]));
    const photo = await put(ctx, pointIn(ctx, plugTile({ photo: 'asset:pomp' })));
    const shown = face(photo).querySelector('mh-photo')!;
    expect([shown.src, face(photo).querySelector('mh-icon')]).toEqual([photo.view!.photo, null]);
    // darker while it is off, as on its tile; of what is not on or off it is as it is
    const said = async (d: Device, spec: DeviceTileSpec): Promise<boolean> => { const house = fakeContext([d]).ctx; house.files = ctx.files; return face(await put(house, pointIn(house, spec))).classList.contains('off'); };
    expect([await said(plug(false), plugTile({ photo: 'asset:pomp' })), await said(plug(true), plugTile({ photo: 'asset:pomp' })), await said(warmth(), { ...warmTile, photo: 'asset:pomp' })]).toEqual([true, false, false]);
    // a photo that cannot be shown leaves the icon
    shown.dispatchEvent(new CustomEvent('photo-failed', { detail: { src: shown.src } }));
    await settle(photo);
    expect([face(photo).querySelector('mh-photo'), face(photo).querySelector('mh-icon') !== null]).toEqual([null, true]);
    const own = await put(ctx, pointIn(ctx, plugTile({ iconFile: { file: 'asset:tekening' } })));
    expect(face(own).querySelector<HTMLElement & { file: { address: string } | null }>('mh-icon')!.file!.address).toContain('/api/file/');
  });

  test('a photo that did not load is asked for again once the hub answers again, and not before', async () => {
    const { ctx, state } = fakeContext([plug(true)]);
    ctx.files = filesContext(fakeFiles([{ name: 'pomp' }]));
    const point = await put(ctx, pointIn(ctx, plugTile({ photo: 'asset:pomp' })));
    const photo = (): Element | null => face(point).querySelector('mh-photo');
    const fails = async (): Promise<void> => { photo()!.dispatchEvent(new CustomEvent('photo-failed')); await settle(point); };
    /** The page has something to say to all of its points. */
    const again = async (route: 'local' | null): Promise<boolean> => { state.route = route; point.ctx = { ...ctx }; await settle(point); return photo() !== null; };
    await fails();
    expect([await again('local'), await again(null), await again(null), await again('local')]).toEqual([false, false, false, true]);
    // and each time that it does
    await fails();
    expect([await again('local'), await again(null), await again('local')]).toEqual([false, false, true]);
  });

  test('something out of reach, or gone, is faint within a ring of dashes: not by colour alone', async () => {
    const { ctx } = fakeContext([plug(true, { available: false }), lamp(true, { available: false })]);
    for (const view of [pointIn(ctx, plugTile()), pointIn(ctx, lampTile(), { look: 'dot' }), goneIn(ctx, 'Radio'), goneIn(ctx, 'Lamp', { look: 'dot', strip: { length: 200, turn: 0 } })]) {
      const point = await put(ctx, view);
      expect([view.name, face(point).classList.contains('away'), face(point).classList.contains('on')]).toEqual([view.name, true, false]);
    }
    expect(rule('.face.away')).toMatch(/border: var\(--tile-unavailable-ring\) dashed var\(--plan-ring\).*opacity: var\(--tile-unavailable-opacity\)/);
  });

  test('is faint without a connection, as the tiles are', async () => {
    const { ctx, state } = fakeContext([plug(true)]);
    state.route = null;
    const point = await put(ctx, pointIn(ctx, plugTile()));
    expect([point.hasAttribute('stale'), rule(':host([stale])')]).toEqual([true, 'opacity: var(--state-stale);']);
  });

  test('attention is a triangle, on whatever it looks like', async () => {
    for (const [d, spec, look] of [[low(plug(true)), plugTile(), 'icon'], [low(warmth()), warmTile, 'value'], [low(guards.lock), lockTile(), 'icon']] as const) {
      const point = await one(d, spec, { look });
      expect([look, point.view!.tone, inside(point, '.sign-of-attention mh-icon').getAttribute('name')]).toEqual([look, 'warn', 'warning']);
      expect(button(point).getAttribute('aria-label')).toContain('let op');
    }
    expect(has(await one(plug(true), plugTile()), '.sign-of-attention')).toBe(false);
  });

  test('movement is a ring that comes and goes; it stands still where nothing should move', async () => {
    const ring = (point: Element): HTMLElement => inside(point, '.pulse');
    const point = await one(motion(true), flagTile(motion(true), 'alarm_motion'));
    expect([ring(point).className, ring(point).getAttribute('aria-hidden'), button(point).contains(ring(point))]).toEqual(['pulse moves', 'true', false]);
    point.quiet = true;
    await settle(point);
    expect(ring(point).className).toBe('pulse');
    const { ctx } = fakeContext([motion(true)]);
    ctx.box = { calm: true } as BoxContext;
    expect(ring(await put(ctx, pointIn(ctx, flagTile(motion(true), 'alarm_motion')))).className).toBe('pulse');
    expect(has(await one(motion(false), flagTile(motion(false), 'alarm_motion')), '.pulse')).toBe(false);
    // only what the graphics chip does by itself
    const frames = /@keyframes knock \{([\s\S]*?\})\s*\}/.exec(css())![1]!;
    expect([...new Set([...frames.matchAll(/([\w-]+):/g)].map(([, name]) => name))].sort()).toEqual(['opacity', 'transform']);
    expect(rule('.pulse.moves')).toBe('animation: knock var(--plan-pulse) infinite;');
    // a ring that can be seen where it does not move, also for who asked the system for less motion
    expect(rule('.pulse')).toContain('border: var(--plan-dot-edge) solid var(--plan-ring)');
    expect(rule('.pulse')).not.toMatch(/opacity|transform/);
    expect(css()).toMatch(/prefers-reduced-motion: reduce\) \{\s*\*, \*::before, \*::after \{[^}]*animation: none !important/);
  });
});

describe('the button for more', () => {
  test('comes right after the point, large enough for a finger, and is seen while the point has the focus of the keyboard', async () => {
    const point = await one(plug(true), plugTile());
    const more = inside(point, 'button.more');
    expect([button(point).nextElementSibling, more.getAttribute('aria-label'), more.getAttribute('aria-haspopup'), more.parentElement]).toEqual([more, 'Meer over Pomp', null, inside(point, '.box')]);
    expect(rule('.more')).toContain('width: var(--target-min); height: var(--target-min)');
    expect(rule('.more')).toContain('opacity: 0; pointer-events: none');
    expect(rule('.touch:focus-visible + .more, .more:focus-visible')).toContain('opacity: 1; pointer-events: auto');
    expect(css()).not.toMatch(/\.more[^{]*\{[^}]*(display: none|visibility)/);
  });

  test('is at the other side where the plan ends', async () => {
    const at = async (x: number, props: Partial<MhPlanPoint> = {}): Promise<boolean> => inside(await one(plug(true), plugTile(), { x }, props), '.box').classList.contains('ends');
    // 500 wide: beside a point at 440 there is no room for it
    expect([await at(100), await at(880), await at(880, { fit: fitOf({ w: 1000, h: 400 }, { w: 1000, h: 400 }, false) })]).toEqual([false, true, false]);
    expect(rule('.ends > .more')).toContain('right: 100%');
    // of a strip along the whole of it there is no room at either side
    const long = await one(lamp(), lampTile(), { look: 'dot', x: 500, strip: { length: 900, turn: 0 } });
    expect([inside(long, '.box').className, rule('.within > .more')]).toEqual(['box within', expect.stringContaining('right: 0')]);
  });

  test('gives the menu of the tile where holding or a double tap has a choice of its own, and the point says what they do', async () => {
    const point = await one(plug(true), plugTile({ hold: { do: 'nothing' }, double: { do: 'open' } }));
    const more = inside(point, 'button.more');
    const menus = record<{ anchor: Element; items: { id: string }[] }>(point, 'tile-menu');
    more.click();
    expect([more.getAttribute('aria-haspopup'), menus.length, menus[0]!.anchor, menus[0]!.items.map(({ id }) => id)]).toEqual(['menu', 1, more, ['window']]);
    const described = (): string => point.shadowRoot!.getElementById(button(point).getAttribute('aria-describedby') ?? '')?.textContent ?? '';
    expect(described()).toBe('Vasthouden: niets. Dubbeltik: het venster openen.');
    point.view = pointIn(point.ctx!, plugTile({ tap: { do: 'nothing' } }));
    await settle(point);
    expect([described(), inside(point, 'button.more').getAttribute('aria-haspopup')]).toEqual(['tik doet niets', null]);
    point.view = pointIn(point.ctx!, plugTile());
    await settle(point);
    expect(button(point).hasAttribute('aria-describedby')).toBe(false);
  });

  test('says of a lamp that holding opens its window, and nothing of dimming: a point does not dim', async () => {
    const point = await one(lamp(), lampTile({ double: { do: 'nothing' } }), { look: 'dot' });
    expect(point.shadowRoot!.getElementById(button(point).getAttribute('aria-describedby')!)!.textContent).toBe('Vasthouden: het venster openen. Dubbeltik: niets.');
  });
});

test('while the dashboard is arranged it says that a tap opens its menu, and there is no button for more', async () => {
  const point = await one(plug(true), plugTile({ hold: { do: 'open' } }), {}, { editing: true });
  expect([button(point).getAttribute('aria-label'), button(point).getAttribute('aria-pressed'), button(point).getAttribute('aria-describedby'), has(point, '.more')]).toEqual(['Pomp, menu openen', null, null, false]);
});

test('no element has a style of its own in the document but for what was measured', async () => {
  const point = await one(lamp(), lampTile(), { look: 'dot', strip: { length: 300, turn: 0 } });
  const used = [point as HTMLElement, ...point.shadowRoot!.querySelectorAll<HTMLElement>('*')].flatMap(({ style }) => style.cssText.split(';').map((line) => line.split(':')[0]!.trim()).filter(Boolean));
  expect([used.length > 0, used.filter((name) => !name.startsWith('--_'))]).toEqual([true, []]);
});

// ----- the names of rooms, stairs and doors -----

describe('the name of a room', () => {
  const FLOOR = aFloor('f-in', { rooms: [
    { id: 'r-1', name: 'Keuken', zone: 'kitchen', shape: { x: 100, y: 100, w: 200, h: 200 } },
    { id: 'r-2', name: 'Garage', shape: { x: 400, y: 100, w: 200, h: 200 }, tap: { do: 'popup', boardId: 'own:garage' } },
    { id: 'r-3', name: 'Luifel', shape: { x: 700, y: 100, w: 200, h: 200 } },
  ] });
  function house(): { ctx: UiContext; rooms: readonly RoomView[] } {
    const { ctx, store } = fakeContext([]);
    store.load({ ...store.getSnapshot()!, zones: { kitchen: { id: 'kitchen', name: 'Keuken', parentId: null, icon: 'kitchen' } } });
    ctx.widgets = { boards: () => [{ id: ROOMS_ID, name: 'Kamers', icon: 'meeting_room' }], openBoard: vi.fn() };
    ctx.popups = { name: () => 'Garage', open: vi.fn() };
    return { ctx, rooms: new PlanModel().rooms(plannedSection([], { floors: [FLOOR] }), 'f-in', ctx) };
  }
  const place = (ctx: UiContext, view: RoomView | WayView, props: Partial<MhPlanPlace> = {}): Promise<MhPlanPlace> => mount<MhPlanPlace>('mh-plan-place', { ctx, view, fit: FIT, ...props });
  const NAME: Rect = { x: 58, y: 58, w: 60, h: 20 };

  test('is a button over the letters of the drawing, that opens what the room leads to', async () => {
    const { ctx, rooms } = house();
    const [kitchen, garage] = [await place(ctx, rooms[0]!, { place: NAME }), await place(ctx, rooms[1]!, { place: NAME })];
    expect([button(kitchen).getAttribute('aria-label'), button(kitchen).textContent!.trim()]).toEqual(['Keuken, kamer, geen lampen aan, openen', '']);
    expect([given(kitchen, '--_x', '--_y'), given(inside(kitchen, '.box'), '--_wide', '--_high')]).toEqual([['88px', '68px'], ['60px', '20px']]);
    expect(rule('.box', 'mh-plan-place')).toContain('min-width: var(--target-min); min-height: var(--target-min)');
    button(kitchen).click();
    button(garage).click();
    expect([vi.mocked(ctx.widgets!.openBoard).mock.calls, vi.mocked(ctx.popups!.open).mock.calls]).toEqual([[[roomBoardId('kitchen')]], [[{ boardId: 'own:garage' }]]]);
  });

  test('that has no place on the plan is still there for who hears it, in the middle of the room, and is not touched', async () => {
    const { ctx, rooms } = house();
    const kitchen = await place(ctx, rooms[0]!);
    expect([given(kitchen, '--_x', '--_y'), inside(kitchen, '.box').classList.contains('unplaced')]).toEqual([['100px', '100px'], true]);
    expect(rule('.unplaced .touch', 'mh-plan-place')).toBe('pointer-events: none;');
  });

  test('that leads nowhere is only read out', async () => {
    const { ctx, rooms } = house();
    const awning = await place(ctx, rooms[2]!, { place: NAME });
    expect([has(awning, 'button'), inside(awning, '.unseen').textContent]).toEqual([false, 'Luifel, kamer, geen lampen aan']);
    awning.focus();
    expect(awning.shadowRoot!.activeElement).toBeNull();
  });

  test('does nothing while the dashboard is arranged; and what it does the floor of the room can do too', async () => {
    const { ctx, rooms } = house();
    const kitchen = await place(ctx, rooms[0]!, { editing: true });
    expect([has(kitchen, 'button'), inside(kitchen, '.unseen').textContent]).toEqual([false, 'Keuken, kamer, geen lampen aan, openen']);
    openRoom(rooms[0]!, ctx);
    openRoom(rooms[2]!, ctx);
    expect(vi.mocked(ctx.widgets!.openBoard).mock.calls).toEqual([[roomBoardId('kitchen')]]);
  });

  test('has one stop with the rest of the plan, and takes the focus', async () => {
    const { ctx, rooms } = house();
    const kitchen = await place(ctx, rooms[0]!, { place: NAME, stop: false });
    expect(button(kitchen).getAttribute('tabindex')).toBe('-1');
    kitchen.focus();
    expect(kitchen.shadowRoot!.activeElement).toBe(button(kitchen));
  });
});

describe('stairs, and a door to another floor', () => {
  const FLOORS = [
    aFloor('f-in', { items: [{ id: 'i-1', kind: 'stairs', x: 700, y: 100, w: 100, h: 200, turn: 0, to: 'f-up' }], doors: [{ id: 'o-1', kind: 'door', x1: 0, y1: 100, x2: 0, y2: 200, hinge: 'start', side: 1, to: 'f-up' }] }),
    aFloor('f-up', { name: 'Boven' }),
  ];
  const ways = (ctx: UiContext): readonly WayView[] => new PlanModel().ways(plannedSection([], { floors: FLOORS }), 'f-in', ctx);

  test('are buttons that ask for that floor, by finger and key', async () => {
    const { ctx } = fakeContext([]);
    const [stairs, door] = ways(ctx);
    for (const [view, icon, at] of [[stairs!, 'stairs', ['375px', '100px']], [door!, 'door_front', ['0px', '75px']]] as const) {
      const way = await mount<MhPlanPlace>('mh-plan-place', { ctx, view, fit: FIT });
      const asked: unknown[] = [];
      document.body.addEventListener('plan-floor', (event) => asked.push((event as CustomEvent<unknown>).detail));
      expect([button(way).tagName, button(way).getAttribute('aria-label'), face(way).querySelector('mh-icon')!.getAttribute('name'), given(way, '--_x', '--_y')]).toEqual(['BUTTON', 'Naar Boven, verdieping', icon, at]);
      button(way).click();
      expect(asked).toEqual([{ id: 'f-up' }]);
      document.body.replaceChildren();
    }
  });

  test('have their name under it, where there is a place for it', async () => {
    const { ctx } = fakeContext([]);
    const way = await mount<MhPlanPlace>('mh-plan-place', { ctx, view: ways(ctx)[0]!, fit: FIT });
    const name = inside(way, '.name');
    expect([name.textContent!.trim(), name.classList.contains('unplaced'), name.getAttribute('aria-hidden')]).toEqual(['Naar Boven', true, 'true']);
    way.place = { x: 340, y: 124, w: 70, h: 20 };
    await settle(way);
    expect([name.classList.contains('unplaced'), given(name, '--_across', '--_down')]).toEqual([false, ['0px', '34px']]);
    const sized = (element: HTMLElement, w: number, h: number): void => { Object.defineProperty(element, 'offsetWidth', { value: w }); Object.defineProperty(element, 'offsetHeight', { value: h }); };
    sized(inside(way, '.box'), 48, 48);
    sized(face(way), 36, 36);
    sized(name, 70, 20);
    expect(way.stands()).toEqual({ touch: { x: 351, y: 76, w: 48, h: 48 }, foot: 18, label: { w: 70, h: 20 } });
  });
});
