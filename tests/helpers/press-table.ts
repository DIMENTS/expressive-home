import { vi } from 'vitest';
import type { DeviceTileSpec, GestureAction, PopupTarget, TapAction } from '../../src/dashboard/types';
import type { Device, Flow } from '../../src/homey/types';
import { ROOMS_ID, roomBoardId } from '../../src/layout/types';
import type { UiContext } from '../../src/ui/app/context';
import type { FlowTapDetail } from '../../src/ui/tiles/tile-base';
import { cap, device, snapshot } from './build';
import { guards } from './devices';
import { key } from './mount';
import { fakeContext } from './ui-context';

/**
 * What somebody does with one tile. A hold is lifted after that long, and the click a mouse then gives comes too. The menu
 * key is Shift+F10, or the key of its own some keyboards have.
 */
export const PRESS_GESTURES = ['tap', 'hold 0.5 s', 'hold 0.8 s', 'right click', 'enter', 'space', 'more', 'two fingers', 'slide', 'double tap', 'menu key', 'apps key'] as const;
export type PressGesture = typeof PRESS_GESTURES[number];

/** What is asked for, in its order: the name of an action or event, and with what. Empty: nothing at all. */
export type Asked = (readonly [what: string, ...of: unknown[]])[];

export interface PressCase {
  name: string;
  device: Device;
  spec: DeviceTileSpec;
  /** Whether nothing of this device may switch without being held or asked. */
  guarded: boolean;
  /** Whether the tile is in alarm. */
  red: boolean;
  /** Whether the dashboard shows the screen with the rooms. */
  rooms: boolean;
  expected: Record<PressGesture, Asked>;
}

// ----- the devices -----

const onoff = cap('onoff', { type: 'boolean', setable: true, value: true });
const lamp = device({ id: 'lamp', name: 'Leeslamp', deviceClass: 'light', caps: [onoff, cap('dim', { setable: true, min: 0, max: 1, value: 0.4 })] });
const plug = device({ id: 'plug', name: 'Radio', deviceClass: 'socket', caps: [onoff] });
const scene = device({ id: 'scene', name: 'Filmavond', deviceClass: 'button', caps: [cap('button', { type: 'boolean', getable: false, setable: true })] });

/** The same device with an alarm that goes off. */
const inAlarm = (of: Device, capabilityId: string): Device => ({
  ...of, capabilityOrder: [...of.capabilityOrder.filter((id) => id !== capabilityId), capabilityId],
  capabilities: { ...of.capabilities, [capabilityId]: cap(capabilityId, { type: 'boolean', value: true }) },
});

interface Pressed { name: string; device: Device; spec: DeviceTileSpec; guarded: boolean; red: boolean; itself: Asked }
const guard = (name: string, of: Device, red: boolean): Pressed => ({ name, device: of, spec: { kind: 'guard', id: 't-press', deviceId: of.id, size: 'single' }, guarded: true, red, itself: [['openDevice', of.id]] });
const lampSpec: DeviceTileSpec = { kind: 'light', id: 't-press', deviceId: lamp.id, size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' };
const plugSpec: DeviceTileSpec = { kind: 'switch', id: 't-press', deviceId: plug.id, size: 'single', onoffCapabilityId: 'onoff', detailCapabilityId: null };

const DEVICES: readonly Pressed[] = [
  guard('a lock', guards.lock, false), guard('a garage door', guards.garage, false), guard('an alarm', guards.alarm, false),
  guard('a lock in alarm', inAlarm(guards.lock, 'alarm_tamper'), true),
  guard('a garage door in alarm', inAlarm(guards.garage, 'alarm_tamper'), true),
  guard('an alarm that goes off', inAlarm(guards.alarm, 'alarm_burglar'), true),
  { name: 'a lamp', device: lamp, spec: lampSpec, guarded: false, red: false, itself: [['toggle', 't-press']] },
  { name: 'a plug', device: plug, spec: plugSpec, guarded: false, red: false, itself: [['toggle', 't-press']] },
  { name: 'a button', device: scene, spec: { kind: 'button', id: 't-press', deviceId: scene.id, size: 'single', capabilityId: 'button' }, guarded: false, red: false, itself: [['press', scene.id, 'button']] },
];

// ----- the taps of its own, and what they lead to -----

const FLOW: Flow = { id: 'f-1', name: 'Avondsfeer', kind: 'flow', startable: true };
const BOARD = 'own:living';
const POPUP: PopupTarget = { boardId: BOARD, sectionId: 'own:lamps' };
const POPUP_GONE: PopupTarget = { boardId: 'own:gone' };
const TAPS = {
  none: undefined,
  open: { do: 'open' },
  flow: { do: 'flow', flowId: FLOW.id, flowKind: 'flow' },
  board: { do: 'board', boardId: BOARD },
  rooms: { do: 'rooms' },
  room: { do: 'room', zoneId: 'kitchen' },
  popup: { do: 'popup', ...POPUP },
  nothing: { do: 'nothing' },
  'flow that is gone': { do: 'flow', flowId: 'f-gone', flowKind: 'flow' },
  'board that is gone': { do: 'board', boardId: 'own:gone' },
  'rooms that are not shown': { do: 'rooms' },
  'room that is gone': { do: 'room', zoneId: 'attic' },
  'popup that is gone': { do: 'popup', ...POPUP_GONE },
} as const satisfies Record<string, TapAction | undefined>;
type Tap = keyof typeof TAPS;

/**
 * What each gesture does, in the order of PRESS_GESTURES. `itself` is what the tile does without a tap of its own, `ask`
 * and `start` a flow on a guarded device with the question and without it, `gone` a pop-up that is asked for all the
 * same, `twice` what a tap does two times, `-` nothing. On a guarded device a flow that is held too short is a click,
 * and that asks.
 */
const ON_GUARDED = `
  tap of its own           | tap    | 0.5 s  | 0.8 s  | right  | enter  | space  | more   | two | slide | double | menu key
  none                     | itself | window | window | window | itself | itself | window | -   | -     | twice  | window
  open                     | window | window | window | window | window | window | window | -   | -     | twice  | window
  flow                     | ask    | ask    | start  | window | ask    | ask    | window | -   | -     | twice  | window
  board                    | board  | window | window | window | board  | board  | window | -   | -     | twice  | window
  rooms                    | rooms  | window | window | window | rooms  | rooms  | window | -   | -     | twice  | window
  room                     | room   | window | window | window | room   | room   | window | -   | -     | twice  | window
  popup                    | popup  | window | window | window | popup  | popup  | window | -   | -     | twice  | window
  nothing                  | -      | window | window | window | -      | -      | window | -   | -     | -      | window
  flow that is gone        | window | window | window | window | window | window | window | -   | -     | twice  | window
  board that is gone       | itself | window | window | window | itself | itself | window | -   | -     | twice  | window
  rooms that are not shown | itself | window | window | window | itself | itself | window | -   | -     | twice  | window
  room that is gone        | itself | window | window | window | itself | itself | window | -   | -     | twice  | window
  popup that is gone       | gone   | window | window | window | gone   | gone   | window | -   | -     | twice  | window
`;
const ON_OTHERS = `
  tap of its own           | tap    | 0.5 s  | 0.8 s  | right  | enter  | space  | more   | two | slide | double | menu key
  none                     | itself | window | window | window | itself | itself | window | -   | -     | twice  | window
  open                     | window | window | window | window | window | window | window | -   | -     | twice  | window
  flow                     | flow   | window | window | window | flow   | flow   | window | -   | -     | twice  | window
  board                    | board  | window | window | window | board  | board  | window | -   | -     | twice  | window
  rooms                    | rooms  | window | window | window | rooms  | rooms  | window | -   | -     | twice  | window
  room                     | room   | window | window | window | room   | room   | window | -   | -     | twice  | window
  popup                    | popup  | window | window | window | popup  | popup  | window | -   | -     | twice  | window
  nothing                  | -      | window | window | window | -      | -      | window | -   | -     | -      | window
  flow that is gone        | window | window | window | window | window | window | window | -   | -     | twice  | window
  board that is gone       | itself | window | window | window | itself | itself | window | -   | -     | twice  | window
  rooms that are not shown | itself | window | window | window | itself | itself | window | -   | -     | twice  | window
  room that is gone        | itself | window | window | window | itself | itself | window | -   | -     | twice  | window
  popup that is gone       | gone   | window | window | window | gone   | gone   | window | -   | -     | twice  | window
`;
/** In alarm a tap of its own opens the window, whatever it was; without one the tile does what it does. */
const IN_ALARM = 'window | window | window | window | window | window | window | - | - | twice | window';

// ----- holding and a double tap of its own -----

const OWN = { ...TAPS, itself: { do: 'self' } } as const satisfies Record<string, GestureAction | undefined>;
type Own = Exclude<keyof typeof OWN, 'none'>;

/**
 * What the gesture itself does then; everything else does what it does on any tile, but the button and the key for a menu
 * give the menu of the tile. `start` is a flow after holding; on a guarded device one that is let go too soon does nothing
 * at all. A double tap that leads nowhere is two taps.
 */
const OWN_ON_GUARDED = `
  of its own               | 0.5 s  | 0.8 s  | right  | double
  open                     | window | window | window | window
  flow                     | -      | start  | window | ask
  board                    | board  | board  | board  | board
  rooms                    | rooms  | rooms  | rooms  | rooms
  room                     | room   | room   | room   | room
  popup                    | popup  | popup  | popup  | popup
  nothing                  | -      | -      | -      | twice
  flow that is gone        | window | window | window | window
  board that is gone       | window | window | window | twice
  rooms that are not shown | window | window | window | twice
  room that is gone        | window | window | window | twice
  popup that is gone       | gone   | gone   | gone   | gone
  itself                   | window | window | window | window
`;
const OWN_ON_OTHERS = `
  of its own               | 0.5 s  | 0.8 s  | right  | double
  open                     | window | window | window | window
  flow                     | start  | start  | flow   | flow
  board                    | board  | board  | board  | board
  rooms                    | rooms  | rooms  | rooms  | rooms
  room                     | room   | room   | room   | room
  popup                    | popup  | popup  | popup  | popup
  nothing                  | -      | -      | -      | twice
  flow that is gone        | window | window | window | window
  board that is gone       | window | window | window | twice
  rooms that are not shown | window | window | window | twice
  room that is gone        | window | window | window | twice
  popup that is gone       | gone   | gone   | gone   | gone
  itself                   | itself | itself | itself | itself
`;
/** In alarm a gesture of its own opens the window, whatever it was. */
const OWN_IN_ALARM = 'window | window | window | window';

const cells = (line: string): string[] => line.split('|').map((cell) => cell.trim());
function rowOf(table: string, tap: string): string[] {
  const row = table.split('\n').map(cells).find(([first]) => first === tap);
  if (!row) throw new Error(`no row for ${tap}`);
  return row.slice(1);
}

function wordsOf(pressed: Pressed): Record<string, Asked> {
  const started = (held: boolean): Asked => [['tile-flow', { flowId: FLOW.id, flowKind: 'flow', name: FLOW.name, guardedBy: pressed.guarded ? pressed.device.name : null, held }]];
  return {
    '-': [], menu: [['tile-menu']], itself: pressed.itself, window: [['openDevice', pressed.device.id]], flow: started(false), ask: started(false), start: started(true),
    board: [['board', BOARD]], rooms: [['board', ROOMS_ID]], room: [['board', roomBoardId('kitchen')]], popup: [['popup', POPUP]], gone: [['popup', POPUP_GONE]],
  };
}

function expectedOf(pressed: Pressed, tap: Tap): Record<PressGesture, Asked> {
  const words = wordsOf(pressed);
  const row = pressed.red && tap !== 'none' ? cells(IN_ALARM) : rowOf(pressed.guarded ? ON_GUARDED : ON_OTHERS, tap);
  const twice = [...words[row[0]!]!, ...words[row[0]!]!];
  // either key gives the same menu
  const at = (gesture: PressGesture): string => row[PRESS_GESTURES.indexOf(gesture === 'apps key' ? 'menu key' : gesture)]!;
  return Object.fromEntries(PRESS_GESTURES.map((gesture) => [gesture, at(gesture) === 'twice' ? twice : words[at(gesture)]!])) as Record<PressGesture, Asked>;
}

function expectedOfOwn(pressed: Pressed, gesture: 'hold' | 'double', own: Own): Record<PressGesture, Asked> {
  const words = wordsOf(pressed);
  const [short, long, right, twice] = pressed.red ? cells(OWN_IN_ALARM) : rowOf(pressed.guarded ? OWN_ON_GUARDED : OWN_ON_OTHERS, own);
  const { menu, window, itself } = words as { menu: Asked; window: Asked; itself: Asked };
  const held = gesture === 'hold';
  return {
    tap: itself, enter: itself, space: itself, 'two fingers': [], slide: [], more: menu, 'menu key': menu, 'apps key': menu,
    'hold 0.5 s': held ? words[short!]! : window, 'hold 0.8 s': held ? words[long!]! : window, 'right click': held ? words[right!]! : window,
    'double tap': held || twice === 'twice' ? [...itself, ...itself] : words[twice!]!,
  };
}

/** Every device of the table with every tap of its own, and what is expected of each gesture. */
export const PRESS_TABLE: readonly PressCase[] = DEVICES.flatMap((pressed) => (Object.keys(TAPS) as Tap[]).map((tap): PressCase => {
  const { name, device: of, guarded, red } = pressed;
  const action = TAPS[tap];
  return { name: `${name}, tap: ${tap}`, device: of, spec: { ...pressed.spec, ...(action ? { tap: action } : {}) }, guarded, red, rooms: tap !== 'rooms that are not shown', expected: expectedOf(pressed, tap) };
}));

/** The same devices with holding, or a double tap, of its own. */
export const OWN_TABLE: readonly PressCase[] = DEVICES.flatMap((pressed) => (['hold', 'double'] as const).flatMap((gesture) => (Object.keys(OWN) as (keyof typeof OWN)[]).flatMap((own): PressCase[] => {
  const { name, device: of, guarded, red } = pressed;
  return own === 'none' ? [] : [{
    name: `${name}, ${gesture}: ${own}`, device: of, spec: { ...pressed.spec, [gesture]: OWN[own] }, guarded, red, rooms: own !== 'rooms that are not shown', expected: expectedOfOwn(pressed, gesture, own),
  }];
})));

/** What a case is drawn with: its device, and the flow, dashboards, rooms and pop-ups that are not gone. */
export function pressContext(one: PressCase): UiContext {
  const { ctx, store, flush } = fakeContext([one.device], {}, [FLOW]);
  store.load(snapshot([one.device], { flows: [FLOW], zones: { kitchen: { id: 'kitchen', name: 'Keuken', parentId: null, icon: 'kitchen' } } }));
  flush();
  ctx.widgets = { boards: () => [{ id: BOARD, name: 'Woonkamer', icon: 'weekend' }, ...(one.rooms ? [{ id: ROOMS_ID, name: 'Kamers', icon: 'meeting_room' as const }] : [])], openBoard: vi.fn() };
  ctx.popups = { name: (target) => (JSON.stringify(target) === JSON.stringify(POPUP) ? 'Verlichting' : null), open: vi.fn() };
  return ctx;
}

// ----- the gestures -----

const RELEASED_MS = 1_000;

function finger(on: HTMLElement, type: string, init: PointerEventInit = {}): void {
  on.dispatchEvent(new PointerEvent(type, { bubbles: true, composed: true, cancelable: true, pointerId: 1, isPrimary: true, button: 0, buttons: 1, clientX: 40, clientY: 40, ...init }));
}
/** The click of a finger or a mouse: it counts one press at least, where that of a key counts none. */
const click = (on: HTMLElement): void => { on.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, cancelable: true, detail: 1, clientX: 40, clientY: 40 })); };

/**
 * Does one gesture on a mounted element and tells what was asked for: the actions, the events, the windows. The element
 * has its context, with spies, as `ctx`; `box` is what is touched, or has in it what takes the keys. The timers have to
 * be fake ones: also what is only asked a moment later is told.
 */
export async function doGesture(element: HTMLElement, box: HTMLElement, gesture: PressGesture): Promise<Asked> {
  const { ctx } = element as HTMLElement & { ctx: UiContext };
  const told = { flow: vi.fn(), menu: vi.fn() };
  const onFlow = (event: Event): void => {
    const { flowId, flowKind, name, guardedBy, held } = (event as CustomEvent<FlowTapDetail>).detail;
    told.flow({ flowId, flowKind, name, guardedBy, held });
  };
  const onMenu = (): void => { told.menu(); };
  element.addEventListener('tile-flow', onFlow);
  element.addEventListener('tile-menu', onMenu);
  const spies = [
    ...Object.entries(ctx.actions).map(([name, spy]) => ({ name, spy })), { name: 'board', spy: ctx.widgets?.openBoard }, { name: 'popup', spy: ctx.popups?.open },
    { name: 'tile-flow', spy: told.flow }, { name: 'tile-menu', spy: told.menu },
  ].map(({ name, spy }) => {
    if (!vi.isMockFunction(spy)) throw new Error(`nothing listens to ${name}`);
    return { name, spy, before: spy.mock.calls.length };
  });

  const keyed = box.matches('button, [role="button"]') ? box : box.querySelector<HTMLElement>('[role="button"], button')!;
  const hold = (ms: number): void => {
    finger(box, 'pointerdown');
    vi.advanceTimersByTime(ms);
    finger(box, 'pointerup', { buttons: 0 });
    click(box);
  };
  switch (gesture) {
    case 'tap': hold(60); break;
    case 'double tap': hold(60); vi.advanceTimersByTime(120); hold(60); break;
    case 'hold 0.5 s': hold(500); break;
    case 'hold 0.8 s': hold(800); break;
    case 'right click':
      finger(box, 'pointerdown', { button: 2, buttons: 2 });
      box.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true, button: 2 }));
      finger(box, 'pointerup', { button: 2, buttons: 0 });
      break;
    case 'enter': key(keyed, 'Enter'); break;
    case 'space': key(keyed, ' '); break;
    case 'menu key': case 'apps key':
      if (gesture === 'menu key') key(keyed, 'F10', { shiftKey: true });
      else key(keyed, 'ContextMenu');
      // the browser then gives its menu, where the focus is
      keyed.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true }));
      break;
    case 'more': {
      const more = element.shadowRoot!.querySelector<HTMLElement>('button.more')!;
      finger(more, 'pointerdown');
      finger(more, 'pointerup', { buttons: 0 });
      click(more);
      break;
    }
    case 'two fingers': {
      const second = { pointerId: 2, isPrimary: false, clientX: 90 };
      finger(box, 'pointerdown');
      finger(box, 'pointerdown', second);
      vi.advanceTimersByTime(RELEASED_MS);
      finger(box, 'pointerup', { ...second, buttons: 0 });
      finger(box, 'pointerup', { buttons: 0 });
      break;
    }
    case 'slide':
      finger(box, 'pointerdown');
      finger(box, 'pointermove', { clientY: 51 });
      vi.advanceTimersByTime(RELEASED_MS);
      // the page scrolls: the browser takes the finger over, and gives no click
      finger(box, 'pointercancel', { clientY: 51 });
      break;
  }
  await vi.advanceTimersByTimeAsync(RELEASED_MS);
  element.removeEventListener('tile-flow', onFlow);
  element.removeEventListener('tile-menu', onMenu);
  return spies.flatMap(({ name, spy, before }) => spy.mock.calls.slice(before).map((of, index) => ({
    order: spy.mock.invocationCallOrder[before + index]!,
    // a tile is told as a whole; which one is enough
    asked: (name === 'toggle' ? [name, (of[0] as DeviceTileSpec).id] : [name, ...of]) as Asked[number],
  }))).sort((a, b) => a.order - b.order).map(({ asked }) => asked);
}
