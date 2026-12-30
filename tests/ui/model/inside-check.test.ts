import { describe, expect, test } from 'vitest';
import type { Rgba } from '../../../src/theme/legible';
import { rustigExpressive } from '../../../src/theme/rustig-expressive';
import { shapeRoom, shapeText, SHAPE_NAMES, tileShapeText } from '../../../src/theme/shapes';
import {
  MAX_OUTCOMES, checkControls, checkKey, checkText, fellOf, fitsIn, foundOf, keptUnder, outlineOf, touchBox, withFound, worstOf,
  type Box, type InsideFound, type InsideOutcomes,
} from '../../../src/ui/model/inside-check';

const MIN = 48;
const at = (left: number, top: number, width: number, height: number): Box => ({ left, top, width, height });

describe('the area a control is touched in', () => {
  test('grows around the middle of what is drawn, and never shrinks', () => {
    // the dots in the corner of a tile: drawn 36, touched in 48
    expect(touchBox(at(200, 6, 36, 36), MIN)).toEqual(at(194, 0, 48, 48));
    expect(touchBox(at(10, 10, 48, 48), MIN)).toEqual(at(10, 10, 48, 48));
    expect(touchBox(at(10, 10, 200, 60), MIN)).toEqual(at(10, 10, 200, 60));
  });

  test('of a slider it only grows in height: narrower is harder to drag', () => {
    expect(touchBox(at(10, 100, 180, 28), MIN, 'height')).toEqual(at(10, 90, 180, 48));
    expect(touchBox(at(10, 100, 180, 20), MIN, 'height')).toEqual(at(10, 86, 180, 48));
    expect(touchBox(at(10, 100, 40, 20), MIN, 'height')).toEqual(at(10, 86, 40, 48));
  });

  test('what is not drawn has none', () => {
    expect(touchBox(at(10, 10, 0, 36), MIN)).toEqual(at(10, 10, 0, 36));
    expect(touchBox(at(0, 0, 0, 0), MIN)).toEqual(at(0, 0, 0, 0));
  });
});

describe('controls', () => {
  const box = at(0, 0, 240, 120);
  const strip = at(0, 90, 240, 30);

  test('one of 47 is too small, one of exactly 48 is not; exactly on the edge is inside', () => {
    expect(checkControls(box, [at(20, 20, 47, 48)], null, MIN)).toBe('small');
    expect(checkControls(box, [at(20, 20, 48, 47)], null, MIN)).toBe('small');
    expect(checkControls(box, [at(20, 20, 48, 48)], null, MIN)).toBe('ok');
    for (const corner of [at(0, 0, 48, 48), at(192, 0, 48, 48), at(0, 72, 48, 48), at(192, 72, 48, 48), box]) expect(checkControls(box, [corner], null, MIN)).toBe('ok');
    expect(checkControls(box, [], strip, MIN)).toBe('ok');
  });

  test('half outside the box is outside, on every side', () => {
    for (const away of [at(-24, 20, 48, 48), at(216, 20, 48, 48), at(20, -24, 48, 48), at(20, 96, 48, 48), at(500, 500, 48, 48)]) expect(checkControls(box, [away], null, MIN)).toBe('outside');
  });

  test('over another control, or over the state the dashboard draws itself', () => {
    const more = at(192, 0, 48, 48);
    expect(checkControls(box, [at(10, 20, 220, 48), more], null, MIN)).toBe('over-control');
    expect(checkControls(box, [at(10, 48, 220, 48), more], null, MIN)).toBe('ok');
    expect(checkControls(box, [at(10, 60, 100, 48)], strip, MIN)).toBe('over-state');
    expect(checkControls(box, [at(10, 42, 100, 48)], strip, MIN)).toBe('ok');
  });

  test('a rounding of the screen is no fault', () => {
    expect(checkControls(box, [at(-0.3, 20, 47.7, 48), at(47, 20.2, 48, 48)], null, MIN)).toBe('ok');
    expect(checkControls(box, [at(-1, 20, 48, 48)], null, MIN)).toBe('outside');
  });

  test('what the plain drawing does as well does not count, but doing it more does', () => {
    // a low tile: the dots in the middle on the right are touched just past the edge, and just over the slider
    const low = at(0, 0, 240, 44);
    const more = touchBox(at(198, 4, 36, 36), MIN);
    const slider = touchBox(at(10, 12, 186, 20), MIN, 'height');
    const plain = { box: low, controls: [slider, more], strip: null };
    expect(checkControls(low, [slider, more], null, MIN)).not.toBe('ok');
    expect(checkControls(low, [slider, more], null, MIN, plain)).toBe('ok');
    // moved along with the box, wherever that is on the page
    const moved = (own: Box): Box => ({ ...own, left: own.left + 300, top: own.top + 80 });
    expect(checkControls(moved(low), [moved(slider), moved(more)], null, MIN, plain)).toBe('ok');
    expect(checkControls(low, [{ ...slider, top: slider.top - 20 }, more], null, MIN, plain)).toBe('outside');
    expect(checkControls(low, [{ ...slider, left: 0, width: 240 }, more], null, MIN, plain)).toBe('over-control');
    expect(checkControls(low, [{ ...slider, width: 40 }, more], null, MIN, plain)).toBe('small');
    // the plain drawing has no strip of its own: being over it always counts
    expect(checkControls(low, [slider, more], at(0, 30, 100, 14), MIN, plain)).toBe('over-state');
  });

  test('a control the plain drawing has and that is gone now is too small; one that neither draws is nothing', () => {
    const slider = at(10, 40, 200, 48);
    const plain = { box, controls: [slider, at(0, 0, 0, 0)], strip: null };
    expect(checkControls(box, [at(0, 0, 0, 0), at(0, 0, 0, 0)], null, MIN, plain)).toBe('small');
    expect(checkControls(box, [slider, at(0, 0, 0, 0)], null, MIN, plain)).toBe('ok');
    // the size holder and the tile are not always in the same place of the page
    const moved = { box: at(300, 80, 240, 120), slider: at(310, 120, 200, 48) };
    expect(checkControls(moved.box, [moved.slider, at(0, 0, 0, 0)], null, MIN, plain)).toBe('ok');
  });
});

describe('a tile whose inside is free and that own CSS leaves where it was', () => {
  // the sizes the dashboard draws with: the dots in the corner, or in the middle where a tile is low
  const { system, density, components } = rustigExpressive;
  const px = (value: string): number => Number.parseFloat(value);
  const more = px(components['tile-more-size']!);
  test.each(['comfortable', 'compact', 'phone'] as const)('%s: every control is fine, with a slider and without', (own) => {
    const [height, slider] = [px(density[own]['density-tile-height']!), px(density[own]['density-slider-height']!)];
    expect(px(system['target-min']!)).toBe(MIN);
    for (const width of [140, 240.4, 480]) {
      for (const tall of [height, height + slider + 10]) {
        // the size holder and the free drawing lie in the same box; a browser rounds each its own way
        const drawn = (left: number, top: number): { box: Box; controls: Box[]; strip: null } => ({
          box: at(left, top, width, tall), strip: null,
          controls: [
            touchBox(at(left + width - more - 6, own === 'comfortable' ? top + 6 : top + (tall - more) / 2, more, more), MIN),
            ...(tall === height ? [] : [touchBox(at(left + 12, top + tall - slider - 12, width - 24, slider), MIN, 'height')]),
          ],
        });
        const free = drawn(16.25, 300.4);
        expect([width, tall, checkControls(free.box, free.controls, null, MIN, drawn(16, 300))]).toEqual([width, tall, 'ok']);
      }
    }
  });
});

describe('text', () => {
  const grey = (level: number, a = 1): Rgba => ({ r: level, g: level, b: level, a });
  const [black, white] = [grey(0), grey(1)];
  // on white: 3.54, 4.48 and 4.54 to one
  const [faint, almost, enough] = [grey(0x88 / 255), grey(0x77 / 255), grey(0x76 / 255)];
  const weak = grey(0xaa / 255);

  test('under 4.5 to one is low, under 3 from one and a half em on', () => {
    expect(checkText({ colour: enough, em: 1 }, [white], true)).toBe('ok');
    expect(checkText({ colour: almost, em: 1 }, [white], true)).toBe('low');
    expect(checkText({ colour: faint, em: 1.49 }, [white], true)).toBe('low');
    expect(checkText({ colour: faint, em: 1.5 }, [white], true)).toBe('ok');
    expect(checkText({ colour: weak, em: 3 }, [white], true)).toBe('low');
  });

  test('CSS of someone else with a name or a state under 3 to one draws nothing; a value, or the house’s own, is only low', () => {
    expect(checkText({ colour: weak, em: 1 }, [white], false)).toBe('unreadable');
    expect(checkText({ colour: weak, em: 3 }, [white], false)).toBe('unreadable');
    expect(checkText({ colour: faint, em: 1 }, [white], false)).toBe('low');
    expect(checkText({ colour: weak, em: 1, value: true }, [white], false)).toBe('low');
    expect(checkText({ colour: white, em: 1 }, [white], true)).toBe('low');
  });

  test('what lies beneath is seen through what lies on top of it, from the top down', () => {
    expect(checkText({ colour: black, em: 1 }, [grey(1, 0.9), black], true)).toBe('ok');
    expect(checkText({ colour: black, em: 1 }, [grey(1, 0.1), black], true)).toBe('low');
    expect(checkText({ colour: black, em: 1 }, [grey(1, 0), white, black], true)).toBe('ok');
    // the text itself can be seen through too
    expect(checkText({ colour: grey(0, 0.2), em: 1 }, [white], false)).toBe('unreadable');
  });

  test('where nothing solid lies beneath, it has to be read on black and on white', () => {
    expect(checkText({ colour: black, em: 1 }, [], false)).toBe('unreadable');
    expect(checkText({ colour: white, em: 1 }, [grey(1, 0.1)], false)).toBe('unreadable');
    expect(checkText({ colour: black, em: 1 }, [grey(1, 0.8)], false)).toBe('ok');
  });
});

describe('what is remembered', () => {
  const key = (css: string, kind = 'light', size = 'single') => checkKey({ css, density: 'comfortable', kind, size });
  const report = (own: string, kind: string, found: InsideFound) => ({ key: own, kind, found });
  const none: InsideOutcomes = new Map();

  test('the key is another one for other CSS, another density, kind or size', () => {
    const parts = { css: 'one', density: 'comfortable', kind: 'light', size: 'single' } as const;
    const keys = [parts, { ...parts, css: 'two' }, { ...parts, density: 'phone' as const }, { ...parts, kind: 'dim' }, { ...parts, size: 'wide' }].map(checkKey);
    expect(new Set(keys).size).toBe(keys.length);
    expect(checkKey({ ...parts })).toBe(keys[0]);
  });

  test('the same key is measured once: hearing the same of it again, or that it is fine, changes nothing', () => {
    const known = withFound(none, [report(key('one'), 'light', 'outside')]);
    expect([...known]).toEqual([[key('one'), { kind: 'light', found: 'outside' }]]);
    for (const again of ['outside', 'ok', 'low'] as const) expect(withFound(known, [report(key('one'), 'light', again)])).toBe(known);
    // what is fine is not kept
    expect(withFound(none, [report(key('one'), 'light', 'ok')])).toBe(none);
    expect(none.size).toBe(0);
  });

  test('a warning becomes a fallback when a tile of that kind and size does worse', () => {
    const known = withFound(none, [report(key('one'), 'light', 'low')]);
    expect(withFound(known, [report(key('one'), 'light', 'unreadable')]).get(key('one'))).toEqual({ kind: 'light', found: 'unreadable' });
    expect(known.get(key('one'))).toEqual({ kind: 'light', found: 'low' });
  });

  test('at most 200 are kept, and the oldest goes first', () => {
    expect(MAX_OUTCOMES).toBe(200);
    const all = withFound(none, Array.from({ length: 205 }, (_, i) => report(key('one', 'light', `s${i}`), 'light', 'small')));
    expect(all.size).toBe(200);
    expect([all.has(key('one', 'light', 's4')), all.has(key('one', 'light', 's5')), all.has(key('one', 'light', 's204'))]).toEqual([false, true, true]);
    expect(withFound(all, [report(key('two'), 'light', 'small')]).size).toBe(200);
  });

  test('what falls back is of this CSS only, and a warning does not', () => {
    const known = withFound(none, [
      report(key('one'), 'light', 'outside'), report(key('one', 'dim'), 'dim', 'low'), report(key('one', 'hero'), 'hero', 'unreadable'),
      report(key('two'), 'light', 'small'), report(key('one2'), 'light', 'small'),
    ]);
    expect([...fellOf(known, 'one')]).toEqual([key('one'), key('one', 'hero')]);
    expect([...fellOf(known, 'three')]).toEqual([]);
    expect([...fellOf(known, '')]).toEqual([]);
  });

  test('what was found of text holds in the colours it was measured in, what was found of controls in all of them', () => {
    const at = (own: string, kind: string, found: InsideFound, colours: string) => report(keptUnder(own, found, colours), kind, found);
    const known = withFound(none, [
      at(key('one'), 'light', 'unreadable', 'day'), at(key('one', 'dim'), 'dim', 'outside', 'day'), at(key('one', 'hero'), 'hero', 'low', 'day'), at(key('one', 'sensor'), 'sensor', 'unreadable', 'night'), at(key('two'), 'light', 'unreadable', 'night'),
    ]);
    // told under the keys the tiles know
    expect([...fellOf(known, 'one', 'day')]).toEqual([key('one'), key('one', 'dim')]);
    expect([...fellOf(known, 'one', 'night')]).toEqual([key('one', 'dim'), key('one', 'sensor')]);
    expect([...fellOf(known, 'one', 'ay')]).toEqual([key('one', 'dim')]);
    // for who writes the CSS with the reason, and the warnings with it
    expect(foundOf(known, 'one', 'day')).toEqual([{ kind: 'light', found: 'unreadable' }, { kind: 'dim', found: 'outside' }, { kind: 'hero', found: 'low' }]);
    expect(foundOf(known, 'one', 'night')).toEqual([{ kind: 'dim', found: 'outside' }, { kind: 'sensor', found: 'unreadable' }]);
    expect(foundOf(known, 'two', 'day')).toEqual([]);
    expect(foundOf(known, '')).toEqual([]);
    // a kind can have both, and is then told once
    expect([...fellOf(withFound(known, [at(key('one'), 'light', 'small', 'night')]), 'one', 'day')]).toEqual([key('one'), key('one', 'dim')]);
    // in the same colours a warning still becomes a fallback, and in others it does not take the place of what is known
    expect([...withFound(known, [at(key('one', 'hero'), 'hero', 'unreadable', 'day')]).values()].filter(({ kind }) => kind === 'hero')).toEqual([{ kind: 'hero', found: 'unreadable' }]);
    expect([...withFound(known, [at(key('one', 'hero'), 'hero', 'unreadable', 'night')]).values()].filter(({ kind }) => kind === 'hero').map(({ found }) => found)).toEqual(['low', 'unreadable']);
  });

  test('of everything one tile measures, the worst is what it tells', () => {
    expect(worstOf([])).toBe('ok');
    expect(worstOf(['ok', 'low', 'ok'])).toBe('low');
    expect(worstOf(['low', 'outside', 'ok'])).toBe('outside');
    expect(worstOf(['unreadable', 'low', 'small'])).toBe('unreadable');
  });
});

describe('what fits in a shape', () => {
  const [wide, high] = [240, 112];
  const within = (clip: string, box: Box): boolean => fitsIn(outlineOf(clip, wide, high)!, box);

  test('the room in every shape does, and a corner of the tile does not', () => {
    for (const name of SHAPE_NAMES) {
      const [left, top, right, bottom] = shapeRoom(name);
      const room = at((left / 100) * wide, (top / 100) * high, ((100 - left - right) / 100) * wide, ((100 - top - bottom) / 100) * high);
      expect(within(tileShapeText(name), room), name).toBe(true);
      expect(within(tileShapeText(name), at(0, 0, wide, high)), name).toBe(false);
    }
  });

  test('something can fit there that is higher than the room but not as wide', () => {
    const clover = shapeText('clover-4');
    // the room is 40 of every 100 high
    expect(within(clover, at(96, 28, 48, 56))).toBe(true);
    expect(within(clover, at(40, 28, 160, 56))).toBe(false);
  });

  test('a dent of the outline in the middle of a line counts as much as its ends', () => {
    // from above a corner goes down between two points that are as high as the line
    const dented = 'polygon(0% 0%, 45% 0%, 50% 50%, 55% 0%, 100% 0%, 100% 100%, 0% 100%)';
    expect(within(dented, at(10, 20, 220, 20))).toBe(false);
    expect(within(dented, at(10, 20, 60, 20))).toBe(true);
    expect(within(dented, at(10, 70, 220, 20))).toBe(true);
  });

  test('round corners are as round as the short side lets them be', () => {
    const pill = tileShapeText('pill');
    expect(within(pill, at(20, 26, 200, 60))).toBe(true);
    expect(within(pill, at(2, 2, 40, 20))).toBe(false);
    // as a browser writes it, and with the corners of a tile
    expect(outlineOf('inset(0px round 999px)', wide, high)).toEqual(outlineOf(pill, wide, high));
    expect(within('inset(0px round 28px)', at(10, 10, 220, 92))).toBe(true);
    expect(within('inset(0px round 28px)', at(2, 2, 220, 92))).toBe(false);
  });

  test('half a pixel is no fault, and lengths in pixels count as well', () => {
    const box = 'polygon(20px 10px, 200px 10px, 200px 100px, 20px 100px)';
    expect(within(box, at(19.6, 10, 180.8, 90))).toBe(true);
    expect(within(box, at(18, 10, 180, 90))).toBe(false);
  });

  test('of what is cut in another way it is not known', () => {
    for (const clip of ['none', '', 'circle(50%)', 'path("M0 0")', 'polygon(calc(10% + 2px) 0%, 100% 0%, 50% 100%)', 'inset(10px 5px round 4px)']) expect(outlineOf(clip, wide, high), clip).toBeNull();
  });
});
