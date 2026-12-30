import { nothing, svg } from 'lit';
import { addShape } from '../../../plan/draw';
import { newPen, penAt, penBack, penEnter, penMove, type Pen, type PenBounds, type PenStep } from '../../../plan/pen';
import { PLAN_LIMITS, type PlanPoint, type PlanShape } from '../../../plan/types';
import type { ToolHost, ToolMaker, ToolMark } from './tool';

// Drawing a shape by putting down its corners: with taps, or with a cross that goes with the arrow keys.

type Line = PlanShape['line'];
const FIRST_LINE: Line = 'thin';
/** The line that a new shape gets. */
let line: Line = FIRST_LINE;
const forget = (): void => { line = FIRST_LINE; };

/** Somebody chose a line for a shape: new ones get it too, until the plan is ready. */
export function lineChosen(chosen: Line): void {
  line = chosen;
  window.addEventListener('plan-done', forget, { capture: true, once: true });
}

/** A finger that moves less than this part of what it can touch only taps, or is the first of two. */
const STILL = 1 / 3;

const apart = ([x1, y1]: PlanPoint, [x2, y2]: PlanPoint): number => Math.hypot(x1 - x2, y1 - y2);

export const shapeTool: ToolMaker | null = () => {
  let host: ToolHost;
  // its cross is for the keys: where the mouse goes does not move it
  let pen: Pen;
  /** Where the mouse or a finger that slides is, or what it jumped to from there; and where it came down. */
  let pointer: PlanPoint | null = null;
  let from: PlanPoint = [0, 0];

  const bounds = (): PenBounds => { const { w, h } = host.floor(); return { w, h, corners: PLAN_LIMITS.corners, near: host.reach() }; };

  /** Where a corner would come; the first one, where that would close the shape. */
  const aim = (at: PlanPoint, event: PointerEvent): PlanPoint => {
    const to = host.snap(at, event);
    const [first] = pen.points;
    if (!first || Math.min(apart(at, first), apart(to, first)) > host.reach()) return to;
    host.show(first);
    return first;
  };

  const follow = (at: PlanPoint, event: PointerEvent): void => {
    const to = aim(at, event);
    if (event.pointerType === 'touch' && !pointer && apart(at, from) <= STILL * host.reach()) return;
    pointer = to;
    host.redraw();
  };

  const finish = (points: readonly PlanPoint[]): void => {
    const drawn = host.give ? null : addShape(host.view(), host.floor().id, points, line, host.spots());
    if (drawn && !host.commit(drawn, host.t('plan.drew.closed', { n: points.length }))) return;
    // there is nothing left that is not finished
    pen = newPen(pen.cross);
    if (drawn?.ok) host.choose(drawn.part ?? null);
    else host.give?.(points);
  };

  const step = ({ pen: next, done, no }: PenStep): void => {
    const more = next.points.length > pen.points.length;
    pen = next;
    if (no) host.commit({ ok: false, no });
    else if (done) finish(done);
    else if (more) { const [x, y] = pen.points.at(-1)!; host.say(host.t('plan.drew.corner', { n: pen.points.length, x, y })); }
    host.redraw();
  };

  const back = (): void => {
    const n = pen.points.length;
    if (n === 0) return;
    pen = penBack(pen);
    host.say(host.t('plan.drew.cornerBack', { n }));
    host.redraw();
  };

  return {
    hint: ({ keys, give }) => (keys() ? 'plan.draw.shapeKeys' : give ? 'plan.draw.area' : 'plan.draw.shape'),
    begin: (given) => { host = given; pen = newPen(host.middle()); },
    stop: () => {
      if (pen.points.length > 0) host.say(host.t('plan.drew.stopped'));
      pen = newPen(pen.cross);
      pointer = null;
    },
    down: (at, event) => {
      from = at;
      pointer = null;
      follow(at, event);
    },
    move: follow,
    up: (at, event) => {
      const to = aim(at, event);
      // a finger is no longer there after it
      const gone = event.pointerType === 'touch';
      pointer = gone ? null : to;
      if (gone) host.show(null);
      step(penAt(pen, to, bounds()));
    },
    leave: () => { pointer = null; host.redraw(); },
    key: ({ key, repeat }, way) => {
      if (way) {
        const was = pen.cross;
        pen = penMove(pen, ...way, bounds());
        const [x, y] = pen.cross;
        host.show(pen.cross);
        // at the edge a key that is held would say the same over and over
        if (!repeat || apart(was, pen.cross) > 0) host.say(host.t('plan.drew.cross', { x, y }));
        host.redraw();
        return true;
      }
      // one that is held would close the shape right after its corner
      if (key === 'Enter' || key === ' ') { if (!repeat) step(penEnter(pen, bounds())); return true; }
      if (key !== 'Backspace' || pen.points.length === 0) return false;
      back();
      return true;
    },
    busy: () => pen.points.length > 0,
    undo: back,
    render: () => {
      const to = host.keys() ? pen.cross : pointer;
      const places = to ? [...pen.points, to] : pen.points;
      return places.length > 1 ? svg`<path class="outline" d=${`M${places.map((place) => place.join(' ')).join('L')}`}></path>` : nothing;
    },
    marks: () => [
      ...pen.points.map((at, i): ToolMark => ({ at, look: i === 0 ? 'first' : 'corner' })),
      ...(host.keys() ? [{ at: pen.cross, look: 'cross' as const }] : []),
    ],
  };
};
