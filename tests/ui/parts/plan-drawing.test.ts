// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { DeviceTileSpec, Section } from '../../../src/dashboard/types';
import { t } from '../../../src/i18n';
import { fitOf, toScreen, type Rect, type Sight } from '../../../src/plan/geometry';
import { STARTERS, startFrom } from '../../../src/plan/starters';
import { ITEM_KINDS, type PlanDoor, type PlanFloor, type PlanItem } from '../../../src/plan/types';
import { PlanModel, type PointView } from '../../../src/ui/model/plan-view';
import type { UiContext } from '../../../src/ui/app/context';
import { spotUse } from '../../../src/ui/parts/filled-text';
import { groundOf, type MhPlanDrawing } from '../../../src/ui/parts/plan-drawing';
import { outlineOf } from '../../../src/ui/parts/plan-glow';
import '../../../src/ui/parts/plan-drawing';
import { cap, device } from '../../helpers/build';
import { fakeFiles, filesContext } from '../../helpers/files';
import { mount, record } from '../../helpers/mount';
import { aFloor, aPlan, aSpot } from '../../helpers/plans';
import { fakeContext } from '../../helpers/ui-context';

const WHOLE: Sight = { zoom: 1, dx: 0, dy: 0 };
/** 0.8 pixels per unit. */
const BOX = { w: 800, h: 320 };
const fitFor = (floor: PlanFloor, turned = false) => fitOf(floor, turned ? { w: 320, h: 800 } : BOX, turned);

const point = (id: string, partial: Partial<PointView> = {}): PointView => ({
  id: `${id}@0`, tileId: id, spec: null, x: 500, y: 200, look: 'dot', size: 'normal', tone: 'on', icon: 'lightbulb', photo: null, name: id,
  under: { name: null, value: null }, value: null, light: null, glow: false, strip: null, area: null, fills: false, real: null, pulse: false, alarms: [], own: null, said: id, ...partial,
});
const lamp = (id: string, partial: Partial<PointView> = {}): PointView => point(id, { light: { on: true, strength: 1, colour: { kind: 'white', warmth: 1 } }, glow: true, ...partial });
const measured = (id: string, partial: Partial<PointView> = {}): PointView => point(id, { look: 'value', tone: 'off', icon: 'thermostat', value: { text: '22,4 °C', more: '33 %' }, ...partial });

beforeEach(() => { document.body.replaceChildren(); });

const draw = (floor: PlanFloor, props: Partial<MhPlanDrawing> = {}): Promise<MhPlanDrawing> => mount<MhPlanDrawing>('mh-plan-drawing', { floor, fit: fitFor(floor), ...props });
const all = <E extends Element = HTMLElement>(drawing: MhPlanDrawing, selector: string): E[] => [...drawing.shadowRoot!.querySelectorAll<E>(selector)];
const one = <E extends Element = HTMLElement>(drawing: MhPlanDrawing, selector: string): E => all<E>(drawing, selector)[0]!;
const partsNamed = (drawing: MhPlanDrawing, name: string): Element[] => all<Element>(drawing, `[part~="${name}"]`);
const words = (element: Element): string => element.textContent!.replace(/\s+/g, ' ').trim();
const put = (element: HTMLElement): string[] => ['--_x', '--_y'].map((name) => element.style.getPropertyValue(name));

/** What the rules of the drawing say, without the comments. */
const css = (): string => {
  const flat = (styles: unknown): string => (Array.isArray(styles) ? styles.map(flat).join('\n') : String((styles as { cssText?: string }).cssText ?? ''));
  return flat((customElements.get('mh-plan-drawing') as unknown as { styles: unknown }).styles).replace(/\/\*[\s\S]*?\*\//g, '');
};
/** What every rule with exactly this selector says. */
const rule = (selector: string): string => [...css().matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, name]) => name!.trim() === selector).map(([, , says]) => says).join(' ');

describe('a floor as it is drawn', () => {
  test('has every room, shape, piece of furniture and door of the plans to begin with in one svg', async () => {
    let made = 0;
    for (const floor of STARTERS.flatMap(({ id }) => startFrom(id, t, () => `n-${(made += 1)}`))) {
      const drawing = await draw(floor);
      expect(all(drawing, 'svg').filter((picture) => picture.closest('.label') === null)).toHaveLength(1);
      const there = new Set(all<SVGElement>(drawing, 'svg [data-id]').map((part) => part.dataset['id']));
      for (const { id } of [...floor.rooms, ...floor.shapes, ...floor.items, ...floor.doors]) expect([floor.name, id, there.has(id)]).toEqual([floor.name, id, true]);
      expect(one(drawing, 'svg').getAttribute('viewBox')).toBe(`0 0 ${floor.w} ${floor.h}`);
    }
  });

  test('goes from the floor up: rooms, light, the lines of the rooms, furniture, walls and doors', async () => {
    const floor = aFloor('f', {
      rooms: [{ id: 'room', name: 'Keuken', shape: { x: 100, y: 0, w: 800, h: 400 } }], shapes: [{ id: 'wall', shape: { x: 0, y: 0, w: 1000, h: 400 }, line: 'wall', fill: true }, { id: 'island', shape: { x: 400, y: 100, w: 90, h: 90 }, line: 'thin', fill: true }],
      items: [{ id: 'table', kind: 'table', x: 200, y: 100, w: 80, h: 80, turn: 0 }], doors: [{ id: 'door', kind: 'door', x1: 100, y1: 100, x2: 100, y2: 160, hinge: 'start', side: 1 }],
    });
    const drawing = await draw(floor, { points: [lamp('a')] });
    const order = all<SVGElement>(drawing, 'svg .fill, svg .room, svg .glow, svg .edge, svg .item, svg .wall, svg .door').map((part) => `${part.getAttribute('class')!.split(' ')[0]} ${part.dataset['id'] ?? ''}`.trim());
    expect(order).toEqual(['fill', 'room room', 'fill', 'glow', 'edge', 'item table', 'wall wall', 'item island', 'door door']);
  });

  test('draws a room as its shape, and one outside only as a line of dashes', async () => {
    const [inside, outside] = [{ x: 0, y: 0, w: 300, h: 400, round: 6 }, { points: [[300, 0], [900, 0], [900, 300]] as [number, number][] }];
    const drawing = await draw(aFloor('f', { rooms: [{ id: 'in', name: 'Hal', shape: inside }, { id: 'out', name: 'Luifel', shape: outside, dash: true }] }));
    expect(all(drawing, '.room').map((room) => [room.getAttribute('d'), room.getAttribute('part')])).toEqual([[outlineOf(inside), 'plan-room'], [outlineOf(outside), 'plan-room']]);
    expect(all(drawing, '.edge').map((edge) => [edge.getAttribute('d'), edge.classList.contains('dash')])).toEqual([[outlineOf(inside), false], [outlineOf(outside), true]]);
    expect(rule('.room.out')).toMatch(/fill: none/);
    expect(rule('.dash')).toMatch(/stroke-dasharray: var\(--_dash, var\(--plan-dash\)\)/);
  });

  test('is nothing without a floor', async () => {
    expect((await mount<MhPlanDrawing>('mh-plan-drawing')).shadowRoot!.childElementCount).toBe(0);
  });

  test('is not heard and not touched: whatever stands on it is a layer of its own', async () => {
    const drawing = await draw(aPlan().floors[0]!, { points: [measured('a', { under: { name: 'Lucht', value: null } })] });
    expect(one(drawing, '.outer').getAttribute('aria-hidden')).toBe('true');
    expect(rule(':host')).toMatch(/pointer-events: none/);
    expect(rule('.outer, .outer *')).toBe(' pointer-events: none !important; ');
    expect(all(drawing, 'button, a, [tabindex], [role]')).toEqual([]);
  });

  test('has no style of its own in what is drawn: the content security policy allows none', () => {
    for (const file of ['plan-drawing', 'plan-glow']) expect(readFileSync(`src/ui/parts/${file}.ts`, 'utf8')).not.toMatch(/\sstyle=|styleMap/);
  });

  test('shares no id with another drawing on the page', async () => {
    const floor = aFloor('f', { rooms: [{ id: 'r', name: 'Hal', shape: { x: 0, y: 0, w: 1000, h: 400 } }] });
    const [one1, other] = [await draw(floor, { points: [lamp('a')] }), await draw(floor, { points: [lamp('a')] })];
    const [ids, others] = [one1, other].map((drawing) => all(drawing, '[id]').map(({ id }) => id));
    expect(ids!.map((id) => id.replace(/^p\d+/, 'p'))).toEqual(['p-glow-1', 'p-room-1']);
    expect(ids!.filter((id) => others!.includes(id))).toEqual([]);
  });
});

describe('furniture', () => {
  const item = (partial: Partial<PlanItem> = {}): PlanItem => ({ id: 'i', kind: 'sofa', x: 100, y: 50, w: 200, h: 80, turn: 0, ...partial });

  test('of every kind is lines, each kind its own', async () => {
    const drawings = await Promise.all(ITEM_KINDS.map((kind) => draw(aFloor('f', { items: [item({ kind })] }))));
    const pictures = drawings.map((drawing) => one(drawing, '.item').innerHTML.replace(/<!--.*?-->/g, ''));
    for (const [i, picture] of pictures.entries()) expect([ITEM_KINDS[i], /<(path|circle) /.test(picture)]).toEqual([ITEM_KINDS[i], true]);
    expect(new Set(pictures).size).toBe(ITEM_KINDS.length);
  });

  test('stays in its box, and a circle in it is round whatever the box is', async () => {
    for (const kind of ITEM_KINDS) {
      const drawing = await draw(aFloor('f', { items: [item({ kind })] }));
      const numbers = all(drawing, '.item path').flatMap((path) => [...path.getAttribute('d')!.replace(/A[\d.]+ [\d.]+ 0 0 1/g, 'L').matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)]));
      const rounds = all(drawing, '.item circle').flatMap((ring) => { const [cx, cy, r] = ['cx', 'cy', 'r'].map((name) => Number(ring.getAttribute(name))); return [[cx! - r!, cy! - r!], [cx! + r!, cy! + r!]]; });
      for (const [x, y] of [...numbers, ...rounds]) expect([kind, x! >= 0 && x! <= 200, y! >= 0 && y! <= 80]).toEqual([kind, true, true]);
    }
  });

  test('lies turned in the box it takes of the floor: its back goes clockwise from the top', async () => {
    const at = async (turn: PlanItem['turn']): Promise<[string, string]> => { const drawing = await draw(aFloor('f', { items: [item({ turn })] })); return [one(drawing, '.item').getAttribute('transform')!, one(drawing, '.item path').getAttribute('d')!]; };
    const [plain, right, under, left] = [await at(0), await at(90), await at(180), await at(270)];
    expect([plain, right, under, left].map(([transform]) => transform)).toEqual([
      'translate(200 90) rotate(0) translate(-100 -40)', 'translate(200 90) rotate(90) translate(-40 -100)', 'translate(200 90) rotate(180) translate(-100 -40)', 'translate(200 90) rotate(270) translate(-40 -100)',
    ]);
    // on its side it is drawn as deep as the box is wide
    expect([under[1] === plain[1], left[1] === right[1], right[1] === plain[1]]).toEqual([true, true, false]);
  });
});

describe('a door', () => {
  const door = (partial: Partial<PlanDoor> = {}): PlanDoor => ({ id: 'o', kind: 'door', x1: 100, y1: 200, x2: 200, y2: 200, hinge: 'start', side: 1, ...partial });
  const drawn = (partial: Partial<PlanDoor>, open: boolean) => draw(aFloor('f', { doors: [door(partial)] }), { doors: new Set(open ? ['o'] : []) });

  test('that is closed, or of which nothing is known, lies in its wall', async () => {
    const drawing = await drawn({}, false);
    expect(all(drawing, '.door .leaf').map((leaf) => leaf.getAttribute('d'))).toEqual(['M100 200L200 200']);
    expect([all(drawing, '.swing').length, one(drawing, '.door').getAttribute('part')]).toEqual([0, 'plan-item']);
  });

  test('whose contact says nothing now is in dashes, so that it is not taken for one that is shut', async () => {
    const drawing = await draw(aFloor('f', { doors: [door(), door({ id: 'w', kind: 'window' }), door({ id: 'shut' })] }), { unsure: new Set(['o', 'w']) });
    expect(all(drawing, '.door').map((one) => [one.dataset['id'], one.querySelector('.leaf')!.classList.contains('dash')])).toEqual([['o', true], ['w', true], ['shut', false]]);
    expect(rule('.leaf.dash')).toMatch(/stroke-linecap: butt/);
    drawing.unsure = new Set();
    await drawing.updateComplete;
    expect(all(drawing, '.leaf.dash')).toEqual([]);
  });

  test('that is open stands away from the wall, with the circle it turns in', async () => {
    const drawing = await drawn({}, true);
    expect(one(drawing, '.door .leaf').getAttribute('d')).toBe('M100 200L150 286.6');
    expect(one(drawing, '.swing').getAttribute('d')).toBe('M100 200L200 200A100 100 0 0 1 150 286.6Z');
    expect(one(drawing, '.arc').getAttribute('d')).toBe('M200 200A100 100 0 0 1 150 286.6');
    expect([one(drawing, '.door').getAttribute('part'), one(drawing, '.door').classList.contains('open')]).toEqual(['plan-item on', true]);
    expect(rule('.door.open')).toMatch(/color: var\(--plan-open\)/);
  });

  test('turns around the end that is said, to the side that is said, also in a wall that goes down', async () => {
    const leaf = async (partial: Partial<PlanDoor>): Promise<string[]> => { const drawing = await drawn(partial, true); return [one(drawing, '.leaf').getAttribute('d')!, one(drawing, '.arc').getAttribute('d')!]; };
    expect(await leaf({ hinge: 'end' })).toEqual(['M200 200L150 286.6', 'M100 200A100 100 0 0 0 150 286.6']);
    expect(await leaf({ side: -1 })).toEqual(['M100 200L150 113.4', 'M200 200A100 100 0 0 0 150 113.4']);
    expect(await leaf({ hinge: 'end', side: -1 })).toEqual(['M200 200L150 113.4', 'M100 200A100 100 0 0 1 150 113.4']);
    // whoever goes down has the left of the drawing at the right hand
    expect(await leaf({ x1: 100, y1: 200, x2: 100, y2: 300 })).toEqual(['M100 200L13.4 250', 'M100 300A100 100 0 0 1 13.4 250']);
  });

  test('is told from a window, that opens in the same way', async () => {
    const [closed, open] = [await drawn({ kind: 'window' }, false), await drawn({ kind: 'window' }, true)];
    expect([closed, open].map((drawing) => [one(drawing, '.door').classList.contains('window'), all(drawing, '.swing').length])).toEqual([[true, 0], [true, 1]]);
    expect(rule('.window .leaf')).not.toBe('');
  });
});

describe('the lines', () => {
  const css1 = (selector: string) => rule(selector);

  test('are as thick whatever the size of the drawing, and thinner by as much as it is zoomed in', async () => {
    expect(css1('.whole svg *')).toMatch(/vector-effect: non-scaling-stroke/);
    for (const [selector, width] of [['.edge', 'line'], ['.wall', 'wall'], ['.item', 'item']] as const) expect([selector, css1(selector)]).toEqual([selector, expect.stringContaining(`stroke-width: calc(var(--plan-${width}-width) / var(--_zoom, 1))`)]);
    for (const [, width] of css().matchAll(/stroke-width: ([^;]*);/g)) expect(width).toContain('/ var(--_zoom, 1))');
    const drawing = await draw(aPlan().floors[0]!);
    const zoomOf = () => one(drawing, '.whole').style.getPropertyValue('--_zoom');
    expect(zoomOf()).toBe('');
    drawing.sight = { zoom: 4, dx: -100, dy: 0 };
    await drawing.updateComplete;
    expect(zoomOf()).toBe('4');
    drawing.sight = WHOLE;
    await drawing.updateComplete;
    expect(zoomOf()).toBe('');
  });

  test('have dashes that are divided in the same way', async () => {
    const drawing = await draw(aPlan().floors[0]!);
    drawing.style.setProperty('--plan-dash', '12px 8px');
    const dashOf = () => one(drawing, '.whole').style.getPropertyValue('--_dash');
    expect(dashOf()).toBe('');
    drawing.sight = { zoom: 4, dx: 0, dy: 0 };
    await drawing.updateComplete;
    expect(dashOf()).toBe('calc(12px / 4) calc(8px / 4)');
    drawing.sight = WHOLE;
    await drawing.updateComplete;
    expect(dashOf()).toBe('');
  });
});

describe('light', () => {
  const rooms = [{ id: 'r', name: 'Hal', shape: { x: 0, y: 0, w: 1000, h: 400 } }];

  test('is there for every point that glows, and for no other', async () => {
    const drawing = await draw(aFloor('f', { rooms }), { points: [lamp('a'), lamp('b', { glow: false }), point('c')] });
    expect(all(drawing, '.glow')).toHaveLength(1);
    drawing.points = [lamp('a', { glow: false })];
    await drawing.updateComplete;
    expect([all(drawing, '.glow').length, all(drawing, 'clipPath').length]).toEqual([0, 0]);
  });

  test('of a lamp at 0 percent, or that may not glow, is not there; of 31 lamps 30 glow', async () => {
    const devices = Array.from({ length: 33 }, (_, i) => device({ id: `l${i}`, name: `Lamp ${i}`, deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', value: true }), cap('dim', { min: 0, max: 1, value: i === 0 ? 0 : 0.5 })] }));
    const tiles = devices.map(({ id }): DeviceTileSpec => ({ kind: 'light', id: `t-${id}`, deviceId: id, size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }));
    const glowing = async (count: number): Promise<number> => {
      const some = tiles.slice(0, count);
      const spots = Object.fromEntries(some.map(({ id }, i) => [id, [aSpot({ floor: 'f', x: 20 + i * 20, look: 'dot', ...(i === 1 ? { glow: false as const } : {}) })]]));
      const section: Section = { id: 'own:p', kind: 'own', titleKey: 'section.own', tiles: some, plan: { view: { floors: [aFloor('f', { rooms })] }, spots, gone: [] } };
      return all(await draw(aFloor('f', { rooms }), { points: new PlanModel().points(section, 'f', fakeContext(devices).ctx) }), '.glow').length;
    };
    expect([await glowing(2), await glowing(3), await glowing(33)]).toEqual([0, 1, 30]);
  });

  test('is stronger in the dark, by a value of the theme', async () => {
    const drawing = await draw(aFloor('f', { rooms }), { mode: 'dark' });
    expect(drawing.getAttribute('mode')).toBe('dark');
    expect(rule(':host([mode="dark"])')).toMatch(/--plan-glow-strength-dark/);
  });
});

describe('what lies under the rooms', () => {
  const ground = { file: 'asset:camper', fit: 'contain', opacity: 0.4, dark: 'other', darkFile: 'asset:nacht' } as const;
  const floor = aFloor('f', { ground: { ...ground }, rooms: [{ id: 'r', name: 'Hal', shape: { x: 0, y: 0, w: 1000, h: 400 } }], shapes: [{ id: 's', shape: { x: 0, y: 0, w: 1000, h: 400 }, line: 'wall', fill: true }] });
  const photo = (id: string, name: string) => ({ id, name, kind: 'photo' as const });
  const files = filesContext(fakeFiles([photo('f-aaaaaaaaaaaaaaaa', 'camper'), photo('f-bbbbbbbbbbbbbbbb', 'nacht')]));
  const addressOf = (name: string) => files.find(name, 'photo')!.address();

  test('is the photo of the floor, and in the dark the other one when that is chosen', () => {
    expect(groundOf(floor, 'light', files)).toBe(addressOf('camper'));
    expect(groundOf(floor, 'dark', files)).toBe(addressOf('nacht'));
    for (const [dark, name] of [['invert', 'nacht'], ['dim', 'camper'], ['keep', 'camper']] as const) expect([dark, groundOf({ ...floor, ground: { ...ground, dark } }, 'dark', files)]).toEqual([dark, addressOf(name)]);
    // the other one is not chosen yet, or was thrown away
    expect(groundOf({ ...floor, ground: { file: 'asset:camper', fit: 'cover', opacity: 1, dark: 'other' } }, 'dark', files)).toBe(addressOf('camper'));
    expect(groundOf({ ...floor, ground: { ...ground, darkFile: 'asset:weg' } }, 'dark', files)).toBe(addressOf('camper'));
  });

  test('is nothing when the file is not there: just the rooms', async () => {
    expect([groundOf(aFloor(), 'light', files), groundOf({ ...floor, ground: { ...ground, file: 'asset:weg' } }, 'light', files), groundOf(floor, 'light', undefined)]).toEqual([null, null, null]);
    const drawing = await draw(floor, { ground: null });
    expect([all(drawing, 'mh-photo').length, all(drawing, '.room').length, one(drawing, 'svg').classList.contains('over')]).toEqual([0, 1, false]);
  });

  test('lies under the svg, as see-through as is said, and the rooms let it through once it is seen', async () => {
    const drawing = await draw(floor, { ground: '/camper.webp' });
    const picture = one(drawing, 'mh-photo') as HTMLElement & { src: string };
    expect([picture.src, picture.getAttribute('fit'), picture.style.getPropertyValue('opacity')]).toEqual(['/camper.webp', 'contain', '0.4']);
    expect(picture.compareDocumentPosition(one(drawing, 'svg')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const over = () => one(drawing, 'svg').classList.contains('over');
    const tell = async (type: string, src: string) => { picture.dispatchEvent(new CustomEvent(type, { detail: { src } })); await drawing.updateComplete; return over(); };
    expect(over()).toBe(false);
    expect(await tell('photo-shown', '/camper.webp')).toBe(true);
    expect(await tell('photo-failed', '/camper.webp')).toBe(false);
    // of one before it, that came in late
    expect(await tell('photo-shown', '/other.webp')).toBe(false);
    expect(rule('.over .room, .over .fill')).toMatch(/fill: none/);
  });

  type Picture = HTMLElement & { src: string; away: boolean };
  const pictureOf = (drawing: MhPlanDrawing): Picture => one<Picture>(drawing, 'mh-photo');
  const tells = async (drawing: MhPlanDrawing, type: 'photo-shown' | 'photo-failed', src = '/camper.webp') => { pictureOf(drawing).dispatchEvent(new CustomEvent(type, { detail: { src } })); await drawing.updateComplete; };

  test('is asked for again on request when it did not come; one that is there, or on its way, stays', async () => {
    const drawing = await draw(floor, { ground: '/camper.webp' });
    const again = async (): Promise<Picture> => { drawing.askAgain(); await drawing.updateComplete; return pictureOf(drawing); };
    const first = pictureOf(drawing);
    expect(await again()).toBe(first);
    await tells(drawing, 'photo-failed');
    // not by itself, whatever else is new
    Object.assign(drawing, { points: [lamp('a')], floor: { ...floor } });
    await drawing.updateComplete;
    expect(pictureOf(drawing)).toBe(first);
    const second = await again();
    expect([second === first, second.src, second.style.getPropertyValue('opacity')]).toEqual([false, '/camper.webp', '0.4']);
    expect(await again()).toBe(second);
    await tells(drawing, 'photo-shown');
    expect([await again() === second, one(drawing, 'svg').classList.contains('over')]).toEqual([true, true]);
    // another one starts anew, and what is told late of the one before says nothing of it
    await tells(drawing, 'photo-failed');
    drawing.ground = '/nacht.webp';
    await drawing.updateComplete;
    await tells(drawing, 'photo-failed');
    expect(await again()).toBe(second);
  });

  test('is let go of while nobody sees the plan, and the rooms are filled until it is there again', async () => {
    const drawing = await draw(floor, { ground: '/camper.webp' });
    const seen = () => [pictureOf(drawing).away, one(drawing, 'svg').classList.contains('over')];
    await tells(drawing, 'photo-shown');
    expect(seen()).toEqual([false, true]);
    drawing.away = true;
    await drawing.updateComplete;
    expect(seen()).toEqual([true, false]);
    drawing.away = false;
    await drawing.updateComplete;
    expect(seen()).toEqual([false, false]);
    await tells(drawing, 'photo-shown');
    expect(seen()).toEqual([false, true]);
  });

  test('has a veil in the colour of the floor over it where the dark asks for that, and never a filter', async () => {
    const veils = async (dark: 'dim' | 'keep' | 'invert', mode: 'light' | 'dark') => all(await draw({ ...floor, ground: { ...ground, dark } }, { ground: '/camper.webp', mode }), '.veil').length;
    expect([await veils('dim', 'dark'), await veils('dim', 'light'), await veils('keep', 'dark'), await veils('invert', 'dark')]).toEqual([1, 0, 0, 0]);
    expect(rule('.veil')).toMatch(/background: color-mix\(in srgb, var\(--plan-floor\) var\(--plan-ground-dim\), transparent\)/);
    expect(css()).not.toMatch(/(^|[^-])filter: (?!none)/m);
  });
});

describe('a drawing on its side', () => {
  const floor = aFloor('f', { ground: { file: 'asset:camper', fit: 'cover', opacity: 1, dark: 'keep' }, rooms: [{ id: 'r', name: 'Hal', shape: { x: 0, y: 0, w: 300, h: 400 } }] });

  test('is turned a quarter to the right as a whole, and its letters are not', async () => {
    const [flat, turned] = [await draw(floor, { ground: '/a.webp' }), await draw(floor, { ground: '/a.webp', fit: fitFor(floor, true), points: [measured('a', { under: { name: 'Lucht', value: null } })] })];
    const seen = (drawing: MhPlanDrawing) => [one(drawing, 'svg').getAttribute('viewBox'), one(drawing, 'svg > g').getAttribute('transform'), one(drawing, '.outer').classList.contains('turned')];
    expect([seen(flat), seen(turned)]).toEqual([['0 0 1000 400', null, false], ['0 0 400 1000', 'translate(400 0) rotate(90)', true]]);
    expect(rule('.turned .ground')).toMatch(/width: var\(--_h\); height: var\(--_w\);.*rotate: 90deg/);
    for (const label of all(turned, '.label')) expect(label.closest('.whole')).toBeNull();
  });

  test('lies where its places are reckoned to be', () => {
    // what `rotate(90)` after `translate(h 0)` makes of a place is what `toScreen` says of it
    const fit = fitFor(floor, true);
    for (const [x, y] of [[0, 0], [300, 0], [1000, 400]] as const) expect(toScreen([x, y], fit, WHOLE)).toEqual({ x: (floor.h - y) * fit.unit, y: x * fit.unit });
  });
});

describe('names and values', () => {
  const floor = aFloor('f', { rooms: [{ id: 'r', name: 'Woonkamer', shape: { x: 0, y: 0, w: 1000, h: 400 } }], texts: [{ id: 'x', x: 640, y: 380, text: 'Zonnepanelen', size: 'small' }] });
  const places = new Map<string, Rect>([['a@0', { x: 100, y: 200, w: 60, h: 20 }], ['r', { x: 8, y: 8, w: 90, h: 48 }]]);
  const label = (drawing: MhPlanDrawing, id: string): HTMLElement | undefined => all(drawing, '.label').find((one1) => one1.dataset['id'] === id);
  const isThere = (drawing: MhPlanDrawing, id: string): boolean => { const found = label(drawing, id); return found !== undefined && !found.classList.contains('unplaced'); };

  test('stand in the middle of the place they got, in letters of the page over the drawing', async () => {
    const drawing = await draw(floor, { points: [lamp('a', { under: { name: 'Leeslamp', value: null } })], names: places });
    expect([words(label(drawing, 'a@0')!), put(label(drawing, 'a@0')!)]).toEqual(['Leeslamp', ['130px', '210px']]);
    expect([words(label(drawing, 'r')!), put(label(drawing, 'r')!)]).toEqual(['Woonkamer', ['53px', '32px']]);
    expect(label(drawing, 'a@0')!.closest('svg, .whole')).toBeNull();
  });

  test('are there without a place to be measured, and are not seen then', async () => {
    const drawing = await draw(floor, { points: [lamp('a', { under: { name: 'Leeslamp', value: null } }), lamp('b')] });
    expect([label(drawing, 'a@0') !== undefined, isThere(drawing, 'a@0'), isThere(drawing, 'r'), label(drawing, 'b@0')]).toEqual([true, false, false, undefined]);
    expect(rule('.unplaced, .unplaced *')).toBe(' visibility: hidden !important; ');
    for (const [id, w] of [['a@0', 71], ['r', 95], ['x', 88]] as const) Object.defineProperties(label(drawing, id)!, { offsetWidth: { value: w }, offsetHeight: { value: 20 } });
    expect([...drawing.sizes()]).toEqual(expect.arrayContaining([['a@0', { w: 71, h: 20 }], ['r', { w: 95, h: 20 }], ['x', { w: 88, h: 20 }]]));
  });

  test('of a point can be its name, its value, or both on one line', async () => {
    const drawing = await draw(floor, { points: [lamp('a', { under: { name: 'Leeslamp', value: '40%' } }), lamp('b', { under: { name: null, value: 'Uit' } })] });
    expect(['a@0', 'b@0'].map((id) => words(label(drawing, id)!))).toEqual(['Leeslamp 40%', 'Uit']);
    expect(rule('.plate')).toMatch(/white-space: nowrap;.*text-overflow: ellipsis/s);
  });

  test('of a value are a pill on its place, with its icon', async () => {
    const drawing = await draw(floor, { points: [measured('a', { x: 250, y: 100 })] });
    const pill = label(drawing, 'value:a@0')!;
    expect([words(pill), pill.querySelector('mh-icon')!.name, put(pill), isThere(drawing, 'value:a@0')]).toEqual(['22,4 °C 33 %', 'thermostat', ['200px', '80px'], true]);
    drawing.sight = { zoom: 2, dx: -50, dy: 0 };
    await drawing.updateComplete;
    expect(put(pill)).toEqual(['350px', '160px']);
    // of something that is away the words are faded, on a ground that lets no line through
    expect([rule('.pill.away'), rule('.pill.away > *')]).toEqual([' outline-style: dashed; ', ' opacity: var(--tile-unavailable-opacity); ']);
    // on a phone where the plan lies on its side there is room for the number alone
    expect(words(label(await draw(floor, { fit: fitFor(floor, true), points: [measured('a')] }), 'value:a@0')!)).toBe('22,4 °C');
  });

  test('of a value never stick out of their pill: what goes with it makes room first, and half of a small plan is never too little for a number', async () => {
    const drawing = await draw(floor, { points: [measured('a', { value: { text: 'Dit apparaat heeft zich al 24 uur niet gemeld. Controleer de batterij.', more: '33 %' } }), lamp('b', { under: { name: 'Leeslamp', value: null } })] });
    expect(['value:a@0', 'b@0', 'r'].map((id) => label(drawing, id)!.classList.contains('value'))).toEqual([true, false, false]);
    expect(rule('.pill .number, .pill .more')).toBe(' min-width: 0; overflow: hidden; text-overflow: ellipsis; ');
    // a share so small that the number keeps every bit of its width while the other has any
    expect(Number(/flex-shrink: (\d+)/.exec(rule('.pill .more'))![1])).toBeGreaterThanOrEqual(99_999);
    expect(rule('.label')).toContain('max-width: min(100%, max(50%, var(--plan-pill-width)))');
  });

  test('stay whole beside the edge of a plan that is seen as a whole, and leave it with one that is zoomed in', async () => {
    const drawing = await draw(floor, { points: [measured('a', { x: 0, y: 0 })] });
    const kept = () => one(drawing, '.outer').classList.contains('entire');
    expect([kept(), put(label(drawing, 'value:a@0')!)]).toEqual([true, ['0px', '0px']]);
    expect(rule('.entire .label')).toMatch(/translate: clamp\(calc\(-1 \* var\(--_x\)\), -50%, calc\(var\(--_w\) - var\(--_x\) - 100%\)\) clamp\(calc\(-1 \* var\(--_y\)\), -50%, calc\(var\(--_h\) - var\(--_y\) - 100%\)\)/);
    drawing.sight = { zoom: 2, dx: 0, dy: 0 };
    await drawing.updateComplete;
    expect(kept()).toBe(false);
    expect(['--_w', '--_h'].map((name) => one(drawing, '.outer').style.getPropertyValue(name))).toEqual(['800px', '320px']);
  });

  test('that stand on a place of their own tell where that is: beside the edge not around the place of the point', async () => {
    const drawing = await draw({ ...floor, texts: [...floor.texts, { id: 'y', x: 1000, y: 400, text: 'Dak' }] }, {
      points: [measured('left', { x: 0, y: 200 }), measured('low', { x: 500, y: 395 }), measured('free', { x: 250, y: 100 }), lamp('b', { under: { name: 'Leeslamp', value: null } })], bundled: new Set(['left@0']), names: places,
    });
    for (const found of all(drawing, '.label')) Object.defineProperties(found, { offsetWidth: { value: 130 }, offsetHeight: { value: 32 } });
    expect([...drawing.stands()]).toEqual([
      ['x', { x: 447, y: 288, w: 130, h: 32 }], ['y', { x: 670, y: 288, w: 130, h: 32 }],
      // one in a bundle has to be known before there is one
      ['value:left@0', { x: 0, y: 144, w: 130, h: 32 }], ['value:low@0', { x: 335, y: 288, w: 130, h: 32 }], ['value:free@0', { x: 135, y: 64, w: 130, h: 32 }],
    ]);
    // zoomed in it may leave the picture
    drawing.sight = { zoom: 2, dx: 0, dy: -320 };
    await drawing.updateComplete;
    expect(drawing.stands().get('value:left@0')).toEqual({ x: -65, y: -16, w: 130, h: 32 });
  });

  test('of a value that has another sign on its place stand under it, with the name', async () => {
    const points = [
      measured('real', { real: { icon: 'door_front', text: 'Dicht' }, under: { name: 'Voordeur', value: null } }), measured('alarm', { tone: 'alarm', under: { name: 'Vriezer', value: null } }),
      measured('bare', { real: { icon: 'door_front', text: 'Dicht' } }),
    ];
    const drawing = await draw(floor, { points });
    expect(partsNamed(drawing, 'plan-value')).toEqual([]);
    expect(['real@0', 'alarm@0', 'bare@0'].map((id) => words(label(drawing, id)!))).toEqual(['Voordeur 22,4 °C 33 %', 'Vriezer 22,4 °C 33 %', '22,4 °C 33 %']);
  });

  test('of a value in a bundle are not seen, and can still be measured', async () => {
    const drawing = await draw(floor, { points: [measured('a'), measured('b')], bundled: new Set(['a@0']) });
    expect(['value:a@0', 'value:b@0'].map((id) => isThere(drawing, id))).toEqual([false, true]);
    expect([...drawing.sizes().keys()]).toEqual(expect.arrayContaining(['value:a@0', 'value:b@0']));
  });

  test('of a text stand in the middle of its place, in the size that was chosen', async () => {
    const drawing = await draw({ ...floor, texts: [...floor.texts, { id: 'y', x: 0, y: 0, text: 'Dak' }, { id: 'z', x: 0, y: 0, text: 'Groot', size: 'large' }] });
    expect([words(label(drawing, 'x')!), put(label(drawing, 'x')!)]).toEqual(['Zonnepanelen', ['512px', '304px']]);
    expect(['x', 'y', 'z'].map((id) => label(drawing, id)!.querySelector('.plate')!.className)).toEqual(['plate small', 'plate normal', 'plate large']);
  });

  test('are given to whoever moves the plan, each with its place, and the drawing apart', async () => {
    const drawing = await draw(floor, { points: [lamp('a', { x: 250, y: 100, under: { name: 'Leeslamp', value: null } }), measured('b'), lamp('c', { under: { name: 'Nergens', value: null } })], names: places });
    const { grows, goes } = drawing.moves();
    expect(grows).toEqual([one(drawing, '.whole')]);
    expect(goes.map((moved) => { if (!('of' in moved)) throw new Error('without a place'); return [(moved.element as HTMLElement).dataset['id'], moved.of]; })).toEqual([
      ['x', { x: 512, y: 304 }], ['r', { x: 53, y: 32 }], ['a@0', { x: 200, y: 80 }], ['value:b@0', { x: 400, y: 160 }],
    ]);
  });
});

describe('a text of somebody\'s own', () => {
  const floor = aFloor('f');
  const place = new Map<string, Rect>([['air@0', { x: 300, y: 200, w: 160, h: 20 }]]);
  const airTile: DeviceTileSpec = { kind: 'sensor', id: 'air', deviceId: 'air', size: 'single', capabilityId: 'measure_temperature', showCapabilityTitle: false };
  const house = () => fakeContext([
    device({ id: 'air', name: 'Buiten', caps: [cap('measure_temperature', { value: 21.4, units: '°C' }), cap('measure_humidity', { value: 48, units: '%' })] }), device({ id: 'other', name: 'Binnen', caps: [cap('measure_temperature', { value: 19 })] }),
  ]);
  const written = (text: string, partial: Partial<PointView> = {}, id = 'air'): PointView => point(id, { look: 'icon', under: { name: 'Buiten', value: null }, own: spotUse({ label: { text } }, airTile), ...partial });
  const under = (drawing: MhPlanDrawing, id = 'air@0'): string => words(all(drawing, '.label').find(({ dataset }) => dataset['id'] === id)!);

  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 10, 24, 19, 8, 30)); });
  afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); });

  test('stands on the plate of a name in place of what was chosen from the list, on one line that ends as a name does', async () => {
    const drawing = await draw(floor, { ctx: house().ctx, points: [written('{measure_temperature}, vocht {measure_humidity}')], names: place });
    expect(all(drawing, '.label').map((label) => [label.className, words(label)])).toEqual([['label name', '21,4 °C, vocht 48%']]);
    const plate = partsNamed(drawing, 'plan-name')[0]!;
    expect([plate.className, plate.getAttribute('part'), rule('.plate').includes('white-space: nowrap; overflow: hidden; text-overflow: ellipsis'), rule('.label').includes('max-width: min(100%, max(50%, var(--plan-pill-width)))')]).toEqual(['plate', 'plan-name on', true, true]);
    // without a place it is there to be measured only, as every name
    drawing.names = new Map();
    await drawing.updateComplete;
    expect(all(drawing, '.label').map((label) => label.className)).toEqual(['label name unplaced']);
  });

  test('changes with its own device and with the minute, and hears of no other device', async () => {
    const { ctx, store, flush } = house();
    const heard = vi.spyOn(store, 'subscribeDevice');
    const drawing = await draw(floor, { ctx, points: [written('{measure_temperature} om {time}'), written('{time}', {}, 'b'), written('{other.measure_temperature}', {}, 'c')] });
    expect([under(drawing), under(drawing, 'b@0'), under(drawing, 'c@0')]).toEqual(['21,4 °C om 19:08', '19:08', '–']);
    // one clock and one ear for the whole drawing
    expect([heard.mock.calls.map(([id]) => id), vi.getTimerCount()]).toEqual([['air'], 1]);
    store.apply({ type: 'capability', deviceId: 'air', capabilityId: 'measure_temperature', value: 22, at: null });
    flush();
    await drawing.updateComplete;
    expect(under(drawing)).toBe('22 °C om 19:08');
    vi.advanceTimersByTime(30_000);
    await drawing.updateComplete;
    expect([under(drawing), under(drawing, 'b@0')]).toEqual(['22 °C om 19:09', '19:09']);
  });

  test('that cannot be read or says nothing leaves what was chosen from the list, and so does the safe look', async () => {
    const { ctx } = house();
    const both = { under: { name: 'Buiten', value: '21,4 °C' } };
    const drawing = await draw(floor, { ctx, points: [written('{measure_temperature', both), written('{if unavailable}weg{end}', both, 'b'), written('  {if alarm}!{end} ', { under: { name: null, value: null } }, 'c')] });
    expect([under(drawing), under(drawing, 'b@0'), drawing.written.size]).toEqual(['Buiten 21,4 °C', 'Buiten 21,4 °C', 0]);
    expect(all(drawing, '.label')).toHaveLength(2);
    const safe: UiContext = { ...ctx, widgets: { boards: () => [], openBoard: () => undefined, safe: () => true } };
    for (const props of [{ ctx: safe }, {}]) expect(under(await draw(floor, { ...props, points: [written('{measure_temperature}', both)] }))).toBe('Buiten 21,4 °C');
  });

  test('stands beside a value that has another sign on its place, and under the pill of one that has none', async () => {
    const real = { icon: 'door_front', text: 'Dicht' } as const;
    const value = { look: 'value', value: { text: '4 °C', more: '' } } as const;
    const drawing = await draw(floor, { ctx: house().ctx, points: [written('Vocht {measure_humidity}', { ...value, real }), written('Vocht {measure_humidity}', value, 'b')] });
    expect([under(drawing), under(drawing, 'b@0'), under(drawing, 'value:b@0')]).toEqual(['Vocht 48% 4 °C', 'Vocht 48%', '4 °C']);
  });

  test('is told to whoever says it aloud, and again only when it says something else', async () => {
    const { ctx, store, flush } = house();
    const told = record(document.body, 'plan-written');
    const drawing = await draw(floor, { ctx, points: [written('Vocht {measure_humidity}'), point('plain')] });
    expect([told.length, [...drawing.written]]).toEqual([1, [['air@0', 'Vocht 48%']]]);
    const say = async (capabilityId: string, value: number): Promise<void> => { store.apply({ type: 'capability', deviceId: 'air', capabilityId, value, at: null }); flush(); await drawing.updateComplete; };
    await say('measure_temperature', 9);
    expect(told.length).toBe(1);
    await say('measure_humidity', 50);
    expect([told.length, [...drawing.written]]).toEqual([2, [['air@0', 'Vocht 50%']]]);
    drawing.points = [point('plain')];
    await drawing.updateComplete;
    expect([told.length, drawing.written.size]).toEqual([3, 0]);
  });
});

describe('what own CSS can reach', () => {
  const floor = aPlan().floors[0]!;
  const tones = [['on', 'on'], ['off', 'off'], ['warn', 'warn'], ['away', 'unavailable'], ['gone', 'unavailable'], ['alarm', '']] as const;

  test('is five parts, a name and a value with the state of what they are of', async () => {
    const points = tones.flatMap(([tone]) => [point(`n-${tone}`, { tone, under: { name: 'Naam', value: null } }), measured(`v-${tone}`, { tone })]);
    const drawing = await draw(floor, { points, doors: new Set(['o-1']) });
    const names = new Set(all<Element>(drawing, '[part]').flatMap((element) => element.getAttribute('part')!.split(' ')));
    expect([...names].sort()).toEqual(['off', 'on', 'plan-drawing', 'plan-item', 'plan-name', 'plan-room', 'plan-value', 'unavailable', 'warn']);
    const partOf = (id: string): string | undefined => all(drawing, '.label').find((label) => label.dataset['id'] === id)?.querySelector('[part]')?.getAttribute('part') ?? undefined;
    for (const [tone, state] of tones) expect([tone, partOf(`n-${tone}@0`), partOf(`value:v-${tone}@0`)]).toEqual([tone, `plan-name ${state}`.trim(), tone === 'alarm' ? undefined : `plan-value ${state}`]);
    // furniture, shapes, doors and windows are one kind of thing; the name of a room and a text have no state
    expect(partsNamed(drawing, 'plan-item')).toHaveLength(floor.items.length + floor.shapes.length + floor.doors.length);
    expect(['r-1', 'x-1'].map(partOf)).toEqual(['plan-name', 'plan-name']);
  });

  test('has the floor as the ground of the whole drawing, and a colour of its own on every room and piece of furniture', () => {
    expect(rule('.outer')).toMatch(/background: var\(--plan-floor\)/);
    expect(rule('.room')).toMatch(/color: var\(--plan-room\); fill: currentColor/);
    expect(rule('.item')).toMatch(/color: var\(--plan-item\); stroke: currentColor/);
    expect(rule('.wall')).toMatch(/color: var\(--plan-wall\); stroke: currentColor/);
    expect(rule('.door')).toMatch(/color: var\(--plan-wall\); stroke: currentColor/);
    expect(rule('.plate')).toMatch(/background: var\(--plan-plate\); color: var\(--c-on-surface\)/);
    expect(rule('.pill')).toMatch(/background: var\(--plan-pill-bg\); color: var\(--c-on-surface\)/);
  });

  test('cannot move or hide the drawing as a whole', async () => {
    const drawing = await draw(floor);
    expect([one(drawing, '.outer').getAttribute('part'), css().includes('container-type: size !important')]).toEqual(['plan-drawing', true]);
  });
});

test('a small picture of a floor has no names and no light, and lines as thin as it is small', async () => {
  const [floor] = startFrom('van', t, (() => { let n = 0; return () => `n-${(n += 1)}`; })());
  const drawing = await mount<MhPlanDrawing>('mh-plan-drawing', { floor, mini: true, points: [lamp('a', { under: { name: 'Lamp', value: null } }), measured('b')] });
  expect([all(drawing, '.label').length, all(drawing, '.glow').length, all(drawing, '.room').length]).toEqual([0, 0, floor!.rooms.length]);
  expect(drawing.hasAttribute('mini')).toBe(true);
  expect(rule(':host([mini]) .whole svg *')).toMatch(/vector-effect: none/);
});

test('a drawing of which the size is not known yet has no names', async () => {
  expect(all(await draw(aPlan().floors[0]!, { fit: null, points: [measured('a')] }), '.label')).toEqual([]);
});
