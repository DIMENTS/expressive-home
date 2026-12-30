// @vitest-environment happy-dom
import { render, svg } from 'lit';
import { beforeEach, describe, expect, test } from 'vitest';
import type { LampLight } from '../../../src/controls/light-colour';
import { t } from '../../../src/i18n';
import { boxAround, roomAt, within } from '../../../src/plan/geometry';
import { STARTERS, startFrom } from '../../../src/plan/starters';
import type { PlanPoint, PlanRoom } from '../../../src/plan/types';
import { glowStyles, lampColour, outlineOf, renderGlow, type GlowLamp } from '../../../src/ui/parts/plan-glow';

const WARM: LampLight = { on: true, strength: 1, colour: { kind: 'white', warmth: 1 } };
const BEDROOM: PlanRoom = { id: 'bed', name: 'Slaapkamer', shape: { x: 0, y: 0, w: 300, h: 400 } };
const KITCHEN: PlanRoom = { id: 'cook', name: 'Keuken', shape: { points: [[300, 0], [700, 0], [700, 400], [300, 400]] } };
const at = (x: number, y: number, partial: Partial<GlowLamp> = {}): GlowLamp => ({ x, y, light: WARM, strip: null, ...partial });

beforeEach(() => { document.body.replaceChildren(); });

/** The glow of these lamps as it is in the page. */
function drawn(lamps: readonly GlowLamp[], rooms: readonly PlanRoom[] = [BEDROOM, KITCHEN], ids = 'p3'): SVGElement {
  const root = document.createElement('div');
  document.body.append(root);
  render(svg`<svg>${renderGlow(lamps, rooms, ids)}</svg>`, root);
  return root.querySelector('svg')!;
}
const all = (root: Element, selector: string): SVGElement[] => [...root.querySelectorAll<SVGElement>(selector)];
const said = (element: Element, name: string): string => (element as SVGElement).style.getPropertyValue(name);
/** The clip that a glow is under, by its id, or null. */
const clipOf = (glow: Element): string | null => /url\(#(.+)\)/.exec(glow.closest('[clip-path]')?.getAttribute('clip-path') ?? '')?.[1] ?? null;

/** Whether a place is seen through every clip that a glow is under: what lies in an odd number of the outlines of each of them. */
function shinesOn(root: Element, glow: Element, at: PlanPoint): boolean {
  for (let clip = glow.closest('[clip-path]'); clip; clip = clip.parentElement!.closest('[clip-path]')) {
    const d = root.querySelector(`#${/url\(#(.+)\)/.exec(clip.getAttribute('clip-path')!)![1]!} path`)!.getAttribute('d')!;
    const outlines = [...d.matchAll(/M([^Z]*)Z/g)].map(([, line]) => ({ points: line!.split('L').map((corner): [number, number] => { const [x, y] = corner.split(' ').map(Number); return [x!, y!]; }) }));
    if (outlines.filter((outline) => within(outline, at)).length % 2 === 0) return false;
  }
  return true;
}

describe('the colour of a lamp', () => {
  test('is the full colour at its hue, paler with less of it', () => {
    expect(lampColour({ kind: 'colour', hue: 0.5, saturation: 1 })).toBe('hsl(180 100% 50%)');
    expect(lampColour({ kind: 'colour', hue: 0.25, saturation: 0.4 })).toBe('hsl(90 100% 80%)');
  });

  test('of white light lies between the warm and the cool one of the theme', () => {
    expect(lampColour({ kind: 'white', warmth: 1 })).toBe('color-mix(in srgb, var(--plan-glow-warm) 100%, var(--plan-glow-cool))');
    expect(lampColour({ kind: 'white', warmth: 0.25 })).toBe('color-mix(in srgb, var(--plan-glow-warm) 25%, var(--plan-glow-cool))');
  });
});

describe('the glow of lamps', () => {
  test('is one gradient for each, in its colour, gone at the edge', () => {
    const root = drawn([at(100, 100, { light: { ...WARM, colour: { kind: 'colour', hue: 0, saturation: 1 } } }), at(500, 100)]);
    expect(all(root, 'radialGradient').map(({ id }) => id)).toEqual(['p3-glow-1', 'p3-glow-2']);
    expect(all(root, '.glow').map((glow) => [glow.getAttribute('fill'), glow.getAttribute('cx'), glow.getAttribute('cy')])).toEqual([['url(#p3-glow-1)', '100', '100'], ['url(#p3-glow-2)', '500', '100']]);
    const stops = all(root, '#p3-glow-1 stop');
    expect(stops.map((stop) => [stop.getAttribute('offset'), stop.getAttribute('stop-opacity'), said(stop, 'stop-color')])).toEqual([['0', null, 'hsl(0 100% 50%)'], ['1', '0', 'hsl(0 100% 50%)']]);
  });

  test('ends at the walls of its room, and outside every room at the edge of the floor', () => {
    const root = drawn([at(100, 100), at(200, 300), at(500, 100), at(900, 100)]);
    const [first, second, third, last] = all(root, '.glow').map(clipOf);
    expect([first === second, first === third, last]).toEqual([true, false, null]);
    expect(root.querySelector(`#${first!} path`)!.getAttribute('d')).toBe(outlineOf(BEDROOM.shape));
    expect(root.querySelector(`#${third!} path`)!.getAttribute('d')).toBe(outlineOf(KITCHEN.shape));
  });

  test('of rooms that lie over each other is in the one on top', () => {
    const niche: PlanRoom = { id: 'niche', name: 'Nis', shape: { x: 50, y: 50, w: 100, h: 100 } };
    const root = drawn([at(100, 100)], [BEDROOM, niche]);
    expect(root.querySelector(`#${clipOf(root.querySelector('.glow')!)!} path`)!.getAttribute('d')).toBe(outlineOf(niche.shape));
  });

  test('of a lamp in a room that another lies over ends at the walls of that one too', () => {
    const living: PlanRoom = { id: 'living', name: 'Woonkamer', shape: { x: 0, y: 0, w: 700, h: 400 } };
    const bath: PlanRoom = { id: 'bath', name: 'Badkamer', shape: { x: 400, y: 0, w: 300, h: 200 } };
    // over both, and past the living room
    const hall: PlanRoom = { id: 'hall', name: 'Hal', shape: { points: [[600, 100], [900, 100], [900, 300], [600, 300]] } };
    const lit = (rooms: readonly PlanRoom[], lamp: GlowLamp): boolean[] => {
      const root = drawn([lamp], rooms);
      return ([[200, 200], [500, 300], [500, 100], [650, 150], [650, 250], [800, 200]] as const).map((place) => shinesOn(root, root.querySelector('.glow')!, [...place]));
    };
    expect(lit([living, bath], at(360, 120))).toEqual([true, true, false, false, true, false]);
    expect(lit([living, bath, hall], at(360, 120))).toEqual([true, true, false, false, false, false]);
    // the one on top is a whole room, and what is drawn before a room lies under it
    expect(lit([living, bath], at(500, 100))).toEqual([false, false, true, true, false, false]);
    expect(lit([bath, living], at(360, 120))).toEqual([true, true, true, true, true, false]);
    // one with a slanting wall
    const attic: PlanRoom = { id: 'attic', name: 'Zolder', shape: { points: [[420, 0], [700, 0], [700, 280]] } };
    expect(lit([living, attic], at(360, 120))).toEqual([true, true, true, false, true, false]);
    // one in dashes, such as an awning, has no walls for the light to end at, and no floor of its own over the other
    const awning: PlanRoom = { ...bath, id: 'awning', name: 'Luifel', dash: true };
    expect(lit([living, awning], at(360, 120))).toEqual([true, true, true, true, true, false]);
    expect(lit([awning, living, bath], at(360, 120))).toEqual([true, true, false, false, true, false]);
  });

  test('is under one clip and no more in a plan of which no rooms lie over each other, also where one goes around another', () => {
    expect(all(drawn([at(100, 100), at(500, 100)]), 'clipPath')).toHaveLength(2);
    for (const floor of STARTERS.flatMap(({ id }) => startFrom(id, t, (() => { let made = 0; return () => `n-${(made += 1)}`; })()))) {
      const lamps = floor.rooms.map(({ shape }) => { const { x, y, w, h } = boxAround(shape); return at(x + w / 2, y + h / 2); });
      const root = drawn(lamps, floor.rooms);
      const alight = new Set(lamps.map(({ x, y }) => roomAt(floor.rooms, [x, y])).filter(Boolean));
      expect([floor.name, all(root, 'clipPath').length, all(root, '[clip-path] [clip-path]').length]).toEqual([floor.name, alight.size, 0]);
    }
  });

  test('leaves a room without a lamp alone: no clip for it, and nothing at all without lamps', () => {
    expect(all(drawn([at(100, 100)]), 'clipPath')).toHaveLength(1);
    expect(all(drawn([at(900, 100)]), 'clipPath')).toHaveLength(0);
    expect(drawn([]).children).toHaveLength(0);
  });

  test('is larger and fuller with a stronger lamp, and one that is almost off can still be seen', () => {
    const shareOf = (strength: number): number => Number(said(drawn([at(100, 100, { light: { ...WARM, strength } })]).querySelector('.glow')!, '--_share'));
    expect([shareOf(1), shareOf(0.5)]).toEqual([1, 0.7]);
    expect(shareOf(Math.sqrt(0.03))).toBeCloseTo(0.5, 1);
    // how far and how strong the theme says, in the dark with a value of its own
    expect(glowStyles.cssText).toMatch(/--_reach: calc\(var\(--plan-glow-radius\) \* var\(--_share\)\)/);
    expect(glowStyles.cssText).toMatch(/opacity: calc\(var\(--_glow\) \* var\(--_share\)\)/);
    expect(glowStyles.cssText).toMatch(/:host \{ --_glow: var\(--plan-glow-strength\); \}/);
    expect(glowStyles.cssText).toMatch(/:host\(\[mode="dark"\]\) \{ --_glow: var\(--plan-glow-strength-dark\); \}/);
  });

  test('of a strip is as long as the strip and what shines past its ends, the way it lies', () => {
    const sizes = (partial: Partial<GlowLamp>): string[] => { const glow = drawn([at(500, 200, partial)]).querySelector('.glow')!; return [String(glow.classList.contains('strip')), said(glow, '--_across'), said(glow, '--_down')]; };
    expect(sizes({ strip: { length: 220, turn: 0 } })).toEqual(['true', '110px', '0px']);
    expect(sizes({ strip: { length: 220, turn: 90 } })).toEqual(['true', '0px', '110px']);
    expect(sizes({})).toEqual(['false', '0px', '0px']);
  });

  test('has other ids in another drawing', () => {
    const [one, other] = ['p3', 'p4'].map((ids) => all(drawn([at(100, 100), at(500, 100)], undefined, ids), '[id]').map(({ id }) => id));
    expect(one).toHaveLength(4);
    expect(one!.filter((id) => other!.includes(id))).toEqual([]);
  });

  test('is changed in place when a lamp gets another colour', () => {
    const root = document.createElement('div');
    const show = (light: LampLight) => render(svg`<svg>${renderGlow([at(100, 100, { light })], [BEDROOM], 'p3')}</svg>`, root);
    show(WARM);
    const [glow, stop] = [root.querySelector('.glow')!, root.querySelector('stop')!];
    show({ ...WARM, strength: 0.25, colour: { kind: 'colour', hue: 0.5, saturation: 1 } });
    expect([root.querySelector('.glow') === glow, root.querySelector('stop') === stop]).toEqual([true, true]);
    expect([said(glow, '--_share'), said(stop, 'stop-color')]).toEqual(['0.55', 'hsl(180 100% 50%)']);
  });
});

describe('the outline of a shape', () => {
  test('goes round its corners, or round a rectangle with its corners rounded off', () => {
    expect(outlineOf({ points: [[0, 0], [100, 0], [50, 80]] })).toBe('M0 0L100 0L50 80Z');
    expect(outlineOf({ x: 10, y: 20, w: 100, h: 50 })).toBe('M10 20L110 20L110 70L10 70Z');
    expect(outlineOf({ x: 10, y: 20, w: 100, h: 50, round: 8 })).toBe('M18 20H102A8 8 0 0 1 110 28V62A8 8 0 0 1 102 70H18A8 8 0 0 1 10 62V28A8 8 0 0 1 18 20Z');
  });

  test('is no rounder than its shorter side allows: a circle at most', () => {
    expect(outlineOf({ x: 0, y: 0, w: 40, h: 20, round: 99 })).toBe('M10 0H30A10 10 0 0 1 40 10V10A10 10 0 0 1 30 20H10A10 10 0 0 1 0 10V10A10 10 0 0 1 10 0Z');
  });
});
