import type { CapRef, PopupTarget } from '../dashboard/types';
import type { ValueText } from '../value-text/types';

// A floor plan as it is stored: what is drawn, and where the tiles of its section stand on it. Every place is in units, in
// which the long side of a floor is 1000; how large a unit is on a screen is not known here.

/** A place on a floor, in units: whole numbers, 0 up to the size of the floor. */
export type PlanPoint = [x: number, y: number];
/** A rectangle, with rounded corners when asked, or 3 to 64 corners. */
export type PlanOutline = { x: number; y: number; w: number; h: number; round?: number } | { points: PlanPoint[] };
export type PlanTurn = 0 | 90 | 180 | 270;

/**
 * What lies under the rooms. `file` and `darkFile`: names of the library, 'asset:camper', never an address. `opacity`: from
 * 0.1 to 1, not see-through at all. `dark`: what is there in the dark; 'other' and 'invert' show `darkFile`.
 */
export interface PlanGround { file: string; fit: 'contain' | 'cover'; opacity: number; dark: 'other' | 'invert' | 'dim' | 'keep'; darkFile?: string }

/** What a tap on the name of a room does; absent opens the room when it has a zone, and does nothing otherwise. */
export type PlanRoomTap = { do: 'room' } | { do: 'board'; boardId: string } | ({ do: 'popup' } & PopupTarget) | { do: 'nothing' };
/** `dash`: outside, such as an awning. `floorTap`: the whole floor of the room does what its name does. */
export interface PlanRoom { id: string; name: string; zone?: string; shape: PlanOutline; dash?: true; tap?: PlanRoomTap; floorTap?: true }
export interface PlanShape { id: string; shape: PlanOutline; line: 'wall' | 'thin' | 'dash'; fill?: true }
export const ITEM_KINDS = ['bed', 'sofa', 'table', 'chair', 'counter', 'hob', 'fridge', 'toilet', 'shower', 'bath', 'desk', 'cupboard', 'stairs'] as const;
export type PlanItemKind = (typeof ITEM_KINDS)[number];
/**
 * Furniture, and stairs. `x` to `h`: what it takes of the floor as it lies there, also when it is turned. `turn`: clockwise,
 * from its back, or the head of a bed, at the top and stairs that go up there. `to`: the floor stairs lead to, only of stairs.
 */
export interface PlanItem { id: string; kind: PlanItemKind; x: number; y: number; w: number; h: number; turn: PlanTurn; to?: string }
/**
 * `hinge`: the end it turns around; `side`: to which side it opens, 1 is the right of whoever goes from the first end to the
 * second. `contact`: what draws it open. `to`: the floor it leads to.
 */
export interface PlanDoor { id: string; kind: 'door' | 'window'; x1: number; y1: number; x2: number; y2: number; hinge: 'start' | 'end'; side: 1 | -1; contact?: CapRef; to?: string }
export interface PlanText { id: string; x: number; y: number; text: string; size?: 'small' | 'large' }

/** Its long side is PLAN_SIDE. */
export interface PlanFloor { id: string; name: string; w: number; h: number; ground?: PlanGround; rooms: PlanRoom[]; shapes: PlanShape[]; items: PlanItem[]; doors: PlanDoor[]; texts: PlanText[] }
/**
 * A floor plan, with at least one floor. Every id in it is there once, whatever it is of and on whatever floor. `turn`:
 * absent is 'auto', where a long plan lies on its side on an upright phone.
 */
export interface PlanView { floors: PlanFloor[]; turn?: 'auto' | 'never' }

/** A place of a tile on a floor. `size` absent is normal, `text` absent is the name. `strip`: a lamp that is a line. */
export interface PlanSpot {
  floor: string; x: number; y: number; look: 'dot' | 'icon' | 'area' | 'value';
  size?: 'small' | 'large'; text?: 'name' | 'value' | 'both' | 'none'; glow?: false;
  strip?: { length: number; turn: 0 | 90 };
  /** Only with `look: 'area'`: the shape that takes the colour. */
  area?: PlanOutline;
  /** Text of one's own under it, with values in it: of its own device and the time, so it names no other device. */
  label?: ValueText;
}

/** The long side of a floor, in units. */
export const PLAN_SIDE = 1000;
/** The grid that things jump to, in units. */
export const PLAN_GRID = 20;
/**
 * `tiles`: of one section with a plan; `spots`: of one tile; `rooms`: of a floor; `parts`: its shapes, furniture, doors and
 * texts together; `text`: the letters of a text and of a name; `bytes`: of one plan with the places of its tiles; `plans`
 * and `houseBytes`: of the whole house; `almost`: the part of `bytes` from which it is said to be almost full.
 */
export const PLAN_LIMITS = {
  floors: 6, tiles: 150, spots: 4, rooms: 40, parts: 200, corners: 64, text: 60, zoom: 4,
  bytes: 64 * 1024, plans: 8, houseBytes: 512 * 1024, almost: 0.9,
} as const;
