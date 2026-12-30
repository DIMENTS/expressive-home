// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, test } from 'vitest';
import { fitOf, type Sight } from '../../../src/plan/geometry';
import type { PlanFloor, PlanOutline, PlanPoint } from '../../../src/plan/types';
import type { PointView } from '../../../src/ui/model/plan-view';
import type { MhPlanDrawing } from '../../../src/ui/parts/plan-drawing';
import { lampColour, outlineOf } from '../../../src/ui/parts/plan-glow';
import '../../../src/ui/parts/plan-drawing';
import { mount } from '../../helpers/mount';
import { aFloor } from '../../helpers/plans';

const WHOLE: Sight = { zoom: 1, dx: 0, dy: 0 };
const LIVING: PlanOutline = { x: 100, y: 0, w: 500, h: 400 };
const HALL: PlanOutline = { x: 600, y: 100, w: 200, h: 200 };
const FLOOR = aFloor('f', {
  rooms: [{ id: 'living', name: 'Woonkamer', shape: LIVING }, { id: 'hall', name: 'Hal', shape: HALL }],
  shapes: [{ id: 'wall', shape: { x: 0, y: 0, w: 1000, h: 400 }, line: 'wall', fill: true }],
  items: [{ id: 'table', kind: 'table', x: 200, y: 100, w: 80, h: 80, turn: 0 }], doors: [{ id: 'door', kind: 'door', x1: 100, y1: 100, x2: 100, y2: 160, hinge: 'start', side: 1 }],
});

const point = (id: string, partial: Partial<PointView> = {}): PointView => ({
  id: `${id}@0`, tileId: id, spec: null, x: 500, y: 200, look: 'icon', size: 'small', tone: 'off', icon: 'lightbulb', photo: null, name: id,
  under: { name: null, value: null }, value: null, light: null, glow: false, strip: null, area: null, fills: false, real: null, pulse: false, alarms: [], own: null, said: id, ...partial,
});
const lamp = (id: string, area: PlanOutline, strength = 1, partial: Partial<PointView> = {}): PointView =>
  point(id, { look: 'dot', tone: 'on', light: { on: true, strength, colour: { kind: 'white', warmth: 1 } }, area, fills: true, ...partial });
const open = (id: string, area: PlanOutline, partial: Partial<PointView> = {}): PointView => point(id, { tone: 'on', area, fills: true, ...partial });
const moving = (id: string, area: PlanOutline, partial: Partial<PointView> = {}): PointView => open(id, area, { pulse: true, ...partial });

beforeEach(() => { document.body.replaceChildren(); });

const draw = (props: Partial<MhPlanDrawing>, floor: PlanFloor = FLOOR): Promise<MhPlanDrawing> => mount<MhPlanDrawing>('mh-plan-drawing', { floor, fit: fitOf(floor, { w: 800, h: 320 }, false), ...props });
const all = <E extends Element = HTMLElement>(drawing: MhPlanDrawing, selector: string): E[] => [...drawing.shadowRoot!.querySelectorAll<E>(selector)];
const fills = (drawing: MhPlanDrawing): SVGElement[] => all<SVGElement>(drawing, 'svg .area');
const given = (element: Element, ...names: string[]): string[] => names.map((name) => (element as HTMLElement).style.getPropertyValue(name));

const css = (): string => {
  const flat = (styles: unknown): string => (Array.isArray(styles) ? styles.map(flat).join('\n') : String((styles as { cssText?: string }).cssText ?? ''));
  return flat((customElements.get('mh-plan-drawing') as unknown as { styles: unknown }).styles).replace(/\/\*[\s\S]*?\*\//g, '');
};
const rule = (selector: string): string => [...css().matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, name]) => name!.trim() === selector).map(([, , says]) => says!.replace(/\s+/g, ' ').trim()).join(' ');

describe('an area that takes the colour of a device', () => {
  test('is filled over the floor and what lies under it, and under the light, the lines, the furniture and the names', async () => {
    const drawing = await draw({ points: [lamp('a', LIVING, 1, { under: { name: 'Plafond', value: null } }), lamp('b', HALL, 1, { area: null, glow: true })] });
    const order = all<SVGElement>(drawing, 'svg .fill, svg .room, svg .area, svg .glow, svg .edge, svg .item, svg .wall, svg .door').map((one) => one.getAttribute('class')!.split(' ')[0]);
    expect(order).toEqual(['fill', 'room', 'room', 'area', 'glow', 'edge', 'edge', 'item', 'wall', 'door']);
    expect(all(drawing, '.whole ~ .label').length).toBeGreaterThan(0);
    // what own CSS can reach has a name, and this has none
    expect(fills(drawing).map((fill) => [fill.hasAttribute('part'), fill.hasAttribute('data-id'), fill.getAttribute('d')])).toEqual([[false, false, outlineOf(LIVING)]]);
    expect(rule('svg')).toContain('fill-rule: evenodd');
  });

  test('has the colour and the strength of its lamp, set where no style is written down', async () => {
    const [warm, blue] = [lamp('a', LIVING, 0.5), lamp('b', HALL, 1, { light: { on: true, strength: 1, colour: { kind: 'colour', hue: 0.6, saturation: 1 } } })];
    const drawing = await draw({ points: [warm, blue] });
    expect(fills(drawing).map((fill) => given(fill, '--_colour', '--_share'))).toEqual([[lampColour(warm.light!.colour), '0.5'], [lampColour(blue.light!.colour), '1']]);
    expect(rule('.area.light')).toBe('fill: var(--_colour); opacity: calc(var(--plan-area-least) + (var(--plan-area-most) - var(--plan-area-least)) * var(--_share));');
    expect(readFileSync('src/ui/parts/plan-areas.ts', 'utf8')).not.toMatch(/\sstyle=|styleMap|innerHTML|url\(/);
  });

  test('is in the colour of what is open for anything else that is on, and nothing for what is off or in an alarm', async () => {
    const drawing = await draw({ points: [open('contact', HALL)] });
    expect(fills(drawing).map((fill) => fill.getAttribute('class'))).toEqual(['area on']);
    expect(rule('.area.on')).toBe('fill: var(--plan-area-on);');
    for (const nothing of [point('contact', { area: HALL }), moving('smoke', HALL, { tone: 'alarm' }), lamp('a', HALL, 0, { light: { on: false, strength: 0, colour: { kind: 'white', warmth: 1 } }, fills: false })]) {
      drawing.points = [nothing];
      await drawing.updateComplete;
      expect([fills(drawing).length, all(drawing, '.rim, .beat').length]).toEqual([0, 0]);
    }
  });

  test('is a line of dashes over that of its room when it cannot be reached', async () => {
    const drawing = await draw({ points: [point('contact', { area: HALL, tone: 'away' })] });
    expect(fills(drawing)).toEqual([]);
    const order = all<SVGElement>(drawing, 'svg .edge, svg .wall, svg .door, svg .rim').map((one) => one.getAttribute('class'));
    expect([order.at(-1), all(drawing, '.rim')[0]!.getAttribute('d')]).toEqual(['rim', outlineOf(HALL)]);
    expect(rule('.rim')).toContain('stroke-width: calc(var(--plan-area-away-width) / var(--_zoom, 1)); stroke-dasharray: var(--_dash, var(--plan-dash))');
  });

  test('of a door or a window lies over its wall, that would hide it, with an edge in the colour of a door that is open', async () => {
    const opening: PlanOutline = { x: 93, y: 100, w: 14, h: 60 };
    const drawing = await draw({ points: [open('contact', opening), lamp('a', LIVING)] });
    const order = all<SVGElement>(drawing, 'svg .area, svg .edge, svg .wall, svg .door').map((one) => one.getAttribute('class'));
    expect(order).toEqual(['area light', 'edge', 'edge', 'wall', 'door door', 'area on opening']);
    expect(rule('.area.on.opening')).toBe('stroke: var(--plan-open); stroke-width: calc(var(--plan-line-width) / var(--_zoom, 1));');
  });

  test('that lies within a larger one stays in sight, whichever comes first', async () => {
    const corner: PlanOutline = { points: [[150, 50], [250, 50], [150, 150]] };
    for (const points of [[lamp('a', corner), lamp('b', LIVING)], [lamp('b', LIVING), lamp('a', corner)]]) {
      expect(fills(await draw({ points })).map((fill) => fill.getAttribute('d'))).toEqual([outlineOf(LIVING), outlineOf(corner)]);
    }
  });

  test('is the only thing that is drawn anew when its device changes', async () => {
    const [a, b] = [lamp('a', LIVING, 0.5), lamp('b', HALL, 0.5)];
    const drawing = await draw({ points: [a, b] });
    const [first, second] = fills(drawing);
    const drawn: Node[] = [];
    const watch = new MutationObserver((records) => { drawn.push(...records.map(({ target }) => target)); });
    watch.observe(drawing.shadowRoot!, { attributes: true, childList: true, characterData: true, subtree: true });
    drawing.points = [lamp('a', LIVING, 0.9), b];
    await drawing.updateComplete;
    drawn.push(...watch.takeRecords().map(({ target }) => target));
    expect(fills(drawing)).toEqual([first, second]);
    expect(given(first!, '--_share')).toEqual(['0.9']);
    expect(drawn.filter((node) => node !== first)).toEqual([]);
  });

  test('is not there in a small picture', async () => {
    expect(all(await draw({ mini: true, points: [lamp('a', LIVING), moving('m', HALL), point('c', { area: HALL, tone: 'away' })], beats: true }), '.area, .rim, .beat')).toEqual([]);
  });
});

describe('the area of a room that another room lies over', () => {
  const [closet, attic, awning] = [
    { id: 'closet', name: 'Kast', shape: { x: 100, y: 300, w: 100, h: 100 } },
    { id: 'attic', name: 'Zolder', shape: { points: [[500, 0], [700, 0], [700, 100]] as PlanPoint[] } },
    { id: 'awning', name: 'Luifel', shape: { x: 200, y: 200, w: 100, h: 50 }, dash: true as const },
  ];
  const over = aFloor('f', { rooms: [FLOOR.rooms[0]!, closet, attic, awning] });
  /** Where a clip lets it through: in the first of its two shapes, and not in the second. */
  const leftOut = (drawing: MhPlanDrawing, fill: Element): string[] => {
    const found: string[] = [];
    for (let group = fill.parentElement!.closest('g[clip-path]'); group; group = group.parentElement!.closest('g[clip-path]')) {
      const id = /^url\(#(.+)\)$/.exec(group.getAttribute('clip-path')!)![1]!;
      const d = drawing.shadowRoot!.querySelector(`clipPath[id="${id}"] path`)!.getAttribute('d')!;
      expect(d.startsWith(outlineOf(LIVING))).toBe(true);
      found.push(d.slice(outlineOf(LIVING).length));
    }
    return found.sort();
  };

  test('ends at the walls of that one, as light does: a closet does not light up with the lamp beside it', async () => {
    const drawing = await draw({ points: [lamp('a', LIVING)] }, over);
    const [fill] = fills(drawing);
    expect(fill!.getAttribute('d')).toBe(outlineOf(LIVING));
    // one in dashes has no walls, and shows what is under it
    expect(leftOut(drawing, fill!)).toEqual([outlineOf(closet.shape), outlineOf(attic.shape)].sort());
    // no two drawings of a page have a clip of the same name
    const other = await mount<MhPlanDrawing>('mh-plan-drawing', { floor: over, fit: fitOf(over, { w: 800, h: 320 }, false), points: [lamp('a', LIVING)] });
    const ids = [drawing, other].flatMap((one) => all(one, 'clipPath').map(({ id }) => id));
    expect([ids.length, new Set(ids).size]).toEqual([4, 4]);
  });

  test('goes on under it when it is no area of a room, or nothing lies over that', async () => {
    const own: PlanOutline = { x: 100, y: 200, w: 200, h: 200 };
    for (const area of [own, closet.shape]) {
      const drawing = await draw({ points: [lamp('a', area)] }, over);
      expect([leftOut(drawing, fills(drawing)[0]!), all(drawing, 'clipPath').length]).toEqual([[], 0]);
    }
  });

  test('beats beside it too', async () => {
    const drawing = await draw({ points: [moving('m', LIVING)], beats: true }, over);
    const [beat] = all(drawing, '.beat');
    const holes: string[] = [];
    for (let around = beat!.parentElement!; around.matches('.beside'); around = around.parentElement!) holes.push(around.style.getPropertyValue('clip-path'));
    const whole = '0% 0%, 100% 0%, 100% 100%, 0% 100%, 0% 0%';
    expect(holes.sort()).toEqual([
      `polygon(evenodd, ${whole}, 10% 75%, 20% 75%, 20% 100%, 10% 100%, 10% 75%, 0% 0%)`, `polygon(evenodd, ${whole}, 50% 0%, 70% 0%, 70% 25%, 50% 0%, 0% 0%)`,
    ]);
    expect(given(beat!, 'left', 'width')).toEqual(['10%', '50%']);
    expect(rule('.beside')).toBe('position: absolute; inset: 0;');
  });
});

describe('an area with movement', () => {
  const beats = (drawing: MhPlanDrawing): HTMLElement[] => all(drawing, '.beat');
  const cut = (beat: HTMLElement): number[][] => {
    const [, corners] = /^polygon\(evenodd, (.*)\)$/.exec(beat.style.getPropertyValue('clip-path'))!;
    return corners!.split(', ').map((corner) => corner.split(' ').map((at) => { expect(at).toMatch(/^-?[\d.]+%$/); return parseFloat(at); }));
  };

  test('beats where things may move, and is only filled everywhere else', async () => {
    const drawing = await draw({ points: [moving('m', HALL)], beats: true });
    expect([fills(drawing).length, beats(drawing).length]).toEqual([1, 1]);
    // over the lines, and it grows along with them
    expect([all(drawing, 'svg')[0]!.nextElementSibling, beats(drawing)[0]!.closest('.whole') !== null]).toEqual([beats(drawing)[0], true]);
    drawing.beats = false;
    await drawing.updateComplete;
    expect([fills(drawing).length, beats(drawing).length]).toEqual([1, 0]);
    // the seventh does not, and what is open has nothing to beat for
    Object.assign(drawing, { beats: true, points: [open('m', HALL), lamp('a', LIVING)] });
    await drawing.updateComplete;
    expect([fills(drawing).length, beats(drawing).length]).toEqual([2, 0]);
  });

  test('only comes and goes: nothing of it changes that has to be drawn, and for who asked for less motion it is not seen', () => {
    const frames = /@keyframes beat \{([\s\S]*?\})\s*\}/.exec(css())![1]!;
    expect([...new Set([...frames.matchAll(/([\w-]+):/g)].map(([, name]) => name))]).toEqual(['opacity']);
    expect(rule('.beat')).toContain('opacity: 0; animation: beat var(--plan-pulse) infinite;');
    expect(css()).toMatch(/prefers-reduced-motion: reduce\) \{\s*\*, \*::before, \*::after \{[^}]*animation: none !important/);
  });

  test('has the colour of its fill', async () => {
    const light = { on: true, strength: 0.5, colour: { kind: 'white', warmth: 0 } } as const;
    const drawing = await draw({ points: [moving('m', HALL), moving('n', LIVING), lamp('a', LIVING, 0.5, { light })], beats: true });
    expect(beats(drawing).map((beat) => [beat.className, ...given(beat, '--_colour', '--_share')])).toEqual([['beat light', lampColour(light.colour), '0.5'], ['beat on', '', '']]);
  });

  test('is cut out as its outline, in a box no larger than that', async () => {
    const corners: PlanPoint[] = [[200, 100], [400, 100], [300, 300]];
    const drawing = await draw({ points: [moving('m', { points: corners }), moving('n', HALL)], beats: true });
    const boxes = beats(drawing).map((beat) => [given(beat, 'left', 'top', 'width', 'height'), cut(beat)]);
    expect(boxes).toEqual([
      [['60%', '25%', '20%', '50%'], [[0, 0], [100, 0], [100, 100], [0, 100]]],
      [['20%', '25%', '20%', '50%'], [[0, 0], [100, 0], [50, 100]]],
    ]);
  });

  test('is round where its outline is', async () => {
    const drawing = await draw({ points: [moving('m', { x: 100, y: 0, w: 200, h: 100, round: 50 })], beats: true });
    const corners = cut(beats(drawing)[0]!);
    expect(corners.length).toBeGreaterThan(12);
    // each on the circle of its end, in the units of the floor
    for (const [x, y] of corners.map(([across, down]) => [across! * 2, down!])) expect(Math.abs(Math.hypot(x! - Math.min(150, Math.max(50, x!)), y! - 50) - 50)).toBeLessThan(0.1);
  });

  test('lies on its side with the drawing', async () => {
    const turned = fitOf(FLOOR, { w: 320, h: 800 }, true);
    const drawing = await draw({ points: [moving('m', { points: [[600, 100], [800, 100], [800, 300]] })], beats: true, fit: turned, sight: WHOLE });
    // what was at the left is at the top
    expect([given(beats(drawing)[0]!, 'left', 'top', 'width', 'height'), cut(beats(drawing)[0]!)]).toEqual([['25%', '60%', '50%', '20%'], [[100, 0], [100, 100], [0, 100]]]);
  });
});
