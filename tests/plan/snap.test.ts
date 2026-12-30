import { describe, expect, it } from 'vitest';
import type { Rect } from '../../src/plan/geometry';
import { snapTo } from '../../src/plan/snap';

const FLOOR = { w: 1000, h: 400 };
const ON = { on: true, near: 8 };
const at = (x: number, y: number, id = 'other') => ({ id, x, y, w: 0, h: 0 });
const room = (x: number, y: number, w: number, h: number, id = 'room') => ({ id, x, y, w, h });
const snap = (moving: Rect, others: readonly (Rect & { id: string })[] = [], how = ON) => snapTo(moving, others, FLOOR, how);
const bare = ({ x, y }: { x: number; y: number }): Rect => ({ x, y, w: 0, h: 0 });

describe('jumping to the grid', () => {
  it('goes to the nearest line of twenty', () => {
    expect(snap(bare({ x: 127, y: 231 }))).toEqual({ x: 120, y: 240, guides: [], beside: null });
    expect(snap(bare({ x: 131.4, y: 229.2 }))).toMatchObject({ x: 140, y: 220 });
  });

  it('is done by a room with whichever of its edges is nearer, and it keeps its size', () => {
    // its left is 7 from the grid, its right 2
    expect(snap({ x: 107, y: 40, w: 95, h: 100 })).toMatchObject({ x: 105, y: 40 });
    expect(snap({ x: 103, y: 40, w: 94, h: 100 })).toMatchObject({ x: 100, y: 40 });
  });
});

describe('jumping to another', () => {
  it('goes before the grid, with a line to show what it jumped to', () => {
    // the grid is nearer
    expect(snap(bare({ x: 221, y: 224 }), [at(228, 96, 'reading')])).toEqual({ x: 228, y: 220, guides: [{ axis: 'x', at: 228, id: 'reading' }], beside: { id: 'reading', how: 'under' } });
    expect(snap(bare({ x: 219, y: 224 }), [at(228, 96, 'reading')])).toMatchObject({ x: 220, guides: [], beside: null });
  });

  it('says on which side of the other it now stands', () => {
    const side = (x: number, y: number) => snap(bare({ x, y }), [at(500, 200)]).beside;
    expect(side(503, 90)).toEqual({ id: 'other', how: 'above' });
    expect(side(503, 290)).toEqual({ id: 'other', how: 'under' });
    expect(side(290, 204)).toEqual({ id: 'other', how: 'left' });
    expect(side(690, 204)).toEqual({ id: 'other', how: 'right' });
    expect(side(503, 204)).toEqual({ id: 'other', how: 'middle' });
  });

  it('takes the edges and the middle of a room', () => {
    const bedroom = [room(205, 33, 210, 134)];
    expect(snap(bare({ x: 208, y: 95 }), bedroom)).toMatchObject({ x: 205, y: 100, guides: [{ axis: 'x', at: 205, id: 'room' }, { axis: 'y', at: 100, id: 'room' }] });
    expect(snap(bare({ x: 208, y: 70 }), bedroom).beside).toEqual({ id: 'room', how: 'left' });
    expect(snap(bare({ x: 412, y: 70 }), bedroom)).toMatchObject({ x: 415, beside: { id: 'room', how: 'right' } });
    expect(snap(bare({ x: 260, y: 36 }), bedroom)).toMatchObject({ y: 33, beside: { id: 'room', how: 'above' } });
    expect(snap(bare({ x: 260, y: 164 }), bedroom)).toMatchObject({ y: 167, beside: { id: 'room', how: 'under' } });
    expect(snap(bare({ x: 307, y: 70 }), bedroom)).toMatchObject({ x: 310, beside: { id: 'room', how: 'middle' } });
    expect(snap(bare({ x: 307, y: 103 }), bedroom)).toMatchObject({ x: 310, y: 100, beside: { id: 'room', how: 'middle' } });
  });

  it('sets a room against another with either edge, or on its middle, with the size it had', () => {
    const other = [room(205, 33, 210, 134)];
    expect(snap({ x: 419, y: 38, w: 100, h: 70 }, other)).toMatchObject({ x: 415, y: 33, beside: { id: 'room', how: 'right' } });
    expect(snap({ x: 101, y: 200, w: 100, h: 70 }, other)).toMatchObject({ x: 105, y: 200, beside: { id: 'room', how: 'under' } });
    expect(snap({ x: 257, y: 200, w: 100, h: 70 }, other)).toMatchObject({ x: 260, guides: [{ axis: 'x', at: 310, id: 'room' }], beside: { id: 'room', how: 'under' } });
  });

  it('takes the line that is nearest, and of two that are as near the one that stands closest', () => {
    expect(snap(bare({ x: 503, y: 200 }), [at(498, 210, 'a'), at(506, 390, 'b')]).guides[0]).toEqual({ axis: 'x', at: 506, id: 'b' });
    expect(snap(bare({ x: 503, y: 200 }), [at(500, 20, 'far'), at(500, 260, 'close')]).guides[0]).toMatchObject({ id: 'close' });
  });

  it('names the closest when it jumped to two of them', () => {
    const found = snap(bare({ x: 503, y: 203 }), [at(500, 20, 'over'), at(560, 200, 'next')]);
    expect(found.guides.map(({ id }) => id)).toEqual(['over', 'next']);
    expect(found.beside).toEqual({ id: 'next', how: 'left' });
  });
});

describe('without jumping', () => {
  it('stays where it is, in whole units', () => {
    expect(snap(bare({ x: 127.4, y: 231.6 }), [at(128, 20)], { on: false, near: 8 })).toEqual({ x: 127, y: 232, guides: [], beside: null });
  });
});

describe('the edge of the floor', () => {
  it('is never passed', () => {
    for (const how of [ON, { on: false, near: 8 }]) {
      expect(snap(bare({ x: -40, y: 900 }), [], how)).toMatchObject({ x: 0, y: 400 });
      expect(snap({ x: 960, y: -20, w: 100, h: 60 }, [], how)).toMatchObject({ x: 900, y: 0 });
      expect(snap({ x: 40, y: 40, w: 1200, h: 60 }, [], how)).toMatchObject({ x: 0, y: 40 });
    }
    // against the left of that one it would stand half outside
    expect(snap({ x: 1, y: 40, w: 100, h: 60 }, [room(96, 200, 100, 100)])).toMatchObject({ x: 0, guides: [] });
  });

  it('can be reached when the floor does not end on the grid', () => {
    expect(snapTo(bare({ x: 1000, y: 391 }), [], { w: 1000, h: 385 }, ON)).toMatchObject({ x: 1000, y: 385 });
  });
});
