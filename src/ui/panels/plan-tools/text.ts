import { nothing } from 'lit';
import { addText } from '../../../plan/draw';
import { freePlace } from '../../../plan/parts';
import type { PlanPoint } from '../../../plan/types';
import type { ToolHost, ToolMaker } from './tool';

// Putting a text on the plan: a word stands where it was tapped, and is typed over in its panel.

export const textTool: ToolMaker = () => {
  let host: ToolHost | null = null;
  const onFloor = ([x, y]: PlanPoint, { w, h }: { w: number; h: number }): boolean => x >= 0 && y >= 0 && x <= w && y <= h;

  const put = (at: PlanPoint): void => {
    if (!host) return;
    const { t } = host;
    const text = t('plan.kind.text');
    const drawn = addText(host.view(), host.floor().id, at, text, host.spots());
    if (host.commit(drawn, t('plan.drew.added', { name: text })) && drawn.ok) host.choose(drawn.part ?? null, true);
    else host.show(null);
  };
  /** Shows where it would come: on a line, when there is one near. */
  const point = (at: PlanPoint, event: PointerEvent): void => {
    if (host && onFloor(at, host.floor())) host.snap(at, event);
    else host?.show(null);
  };

  return {
    hint: (to) => (to.keys() ? 'plan.draw.textKeys' : 'plan.draw.text'),
    begin: (to) => { host = to; },
    stop: () => { host = null; },
    down: (at, event) => {
      // after a finger a browser clicks on the plan once more, which would take the focus out of the field again
      if (event.pointerType !== 'mouse') event.preventDefault();
      point(at, event);
    },
    move: point,
    // who lets go of it beside the floor has thought better of it
    up: (at, event) => { if (host && onFloor(at, host.floor())) put(host.snap(at, event)); },
    key: ({ key, repeat }) => {
      if (!host || (key !== 'Enter' && key !== ' ')) return false;
      // the one that took the tool can still be down
      if (repeat) return true;
      const floor = host.floor();
      // as far from another one as can be touched
      put(freePlace(floor.texts.map(({ x, y }) => [x, y]), host.middle(), Math.ceil(2 * host.reach()), floor));
      return true;
    },
    render: () => nothing,
  };
};
