import { nothing, svg } from 'lit';
import { areasOf } from '../../../plan/area';
import { addDoor } from '../../../plan/draw';
import type { PlanFloor, PlanPoint } from '../../../plan/types';
import { DOOR_WIDTH, nearestWall, openingIn, wallsOf, type Opening } from '../../../plan/walls';
import type { ToolHost, ToolMaker } from './tool';

// Putting a door in a wall: with a tap on one, or with Enter in the one that is nearest. Whether it is a window, and all else
// that can be set of it, is for the panel; along its wall it is moved as everything else is.

/** What a door takes of the wall that is this near; null without one, or in one that is too short. */
function openingNear(floor: PlanFloor, at: PlanPoint, reach: number): Opening | null {
  const found = nearestWall(at, wallsOf(floor), reach);
  return found && openingIn(found.wall, found.along, DOOR_WIDTH);
}

export const doorTool: ToolMaker = () => {
  let host: ToolHost | null = null;
  /** Where the mouse is, or a finger that moves; null: nowhere. */
  let over: PlanPoint | null = null;

  const go = (at: PlanPoint | null): void => {
    over = at;
    host?.redraw();
  };

  const put = (at: PlanPoint, reach: number): void => {
    if (!host) return;
    const { id } = host.floor();
    const drawn = addDoor(host.view(), id, at, 'door', host.spots(), reach);
    const floor = drawn.ok ? drawn.view.floors.find((one) => one.id === id) : undefined;
    const door = floor?.doors.at(-1);
    const name = floor && door ? areasOf(floor, host.t).find(({ key }) => key === door.id)!.name : '';
    if (!host.commit(drawn, host.t('plan.drew.added', { name })) || !drawn.ok || !door) return;
    // one that the keys put there can be out of sight
    host.show([(door.x1 + door.x2) / 2, (door.y1 + door.y2) / 2]);
    host.choose(drawn.part ?? null);
  };

  return {
    hint: ({ keys }) => (keys() ? 'plan.draw.doorKeys' : 'plan.draw.door'),
    begin: (to) => { [host, over] = [to, null]; },
    stop: () => { host = over = null; },
    // a finger that is only put down can be the first of two
    down: (at, { pointerType }) => { go(pointerType === 'touch' ? null : at); },
    move: go,
    up: (at, { pointerType }) => {
      go(pointerType === 'touch' ? null : at);
      if (host) put(at, host.reach());
    },
    leave: () => { go(null); },
    key: ({ key, repeat }) => {
      if (!host || (key !== 'Enter' && key !== ' ')) return false;
      // the same key can have taken the tool, and be down still
      if (!repeat) put(host.middle(), Infinity);
      return true;
    },
    render: () => {
      const [at, reach] = !host ? [null, 0] : host.keys() ? [host.middle(), Infinity] : [over, host.reach()];
      const opening = host && at && openingNear(host.floor(), at, reach);
      return opening ? svg`<path class="outline line" d=${`M${opening.x1} ${opening.y1}L${opening.x2} ${opening.y2}`}></path>` : nothing;
    },
  };
};
