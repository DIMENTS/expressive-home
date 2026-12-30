import type { DeviceTileSpec, GestureAction } from '../dashboard/types';
import type { Device } from '../homey/types';
import type { MessageKey, Translate } from '../i18n';
import type { TileView } from '../ui/model/tile-view';
import { HOLD_GO_MS } from '../ui/parts/hold-button';
import { LONG_PRESS_MS } from '../ui/parts/long-press';
import type { MenuItem } from '../ui/parts/menu';
import { guardedDevice, leadsTo, tapDecision, type Places, type TapDecision } from './tap';

export type Gesture = 'tap' | 'hold' | 'double';

/** What a gesture leads to; `self` is what the tile does of itself, chosen for holding or a double tap. Never on a guarded device. */
export type GestureDecision = TapDecision | { do: 'self'; what: 'toggle' | 'press' };

/** What the gestures on one tile do now, all checked. */
export interface Gestures {
  tap: TapDecision;
  hold: GestureDecision;
  double: GestureDecision;
  /** Whether holding or a double tap has a choice of its own. */
  own: boolean;
  /** What the tile does of itself with a tap. */
  self: TileView['tap'];
  /** Whether holding it, without a choice of its own, dims its lamp on a phone. */
  dims: boolean;
}

/** How a gesture came about: with a finger or the mouse, held to the end for holding; a right click; chosen in the menu of the tile. */
export type How = 'press' | 'menu' | 'choice';

type FlowDecision = Extract<TapDecision, { do: 'flow' }>;

/** Whether holding this tile, where it is narrow, dims its lamp. */
export function dimsByHolding(spec: DeviceTileSpec, device: Device | undefined): boolean {
  return spec.kind === 'light' && device !== undefined && Object.hasOwn(device.capabilities, spec.dimCapabilityId) && device.capabilities[spec.dimCapabilityId]!.setable;
}

/**
 * What the gestures on a tile do now. As with a tap, a choice comes first and then the alarm: on a red tile every gesture
 * with a choice of its own opens the window, and one without does what it always did. What the tile does of itself is
 * never done for holding or a double tap on a guarded device, also where that was stored: then the window opens.
 */
export function gesturesOf(spec: DeviceTileSpec, view: TileView, device: Device | undefined, places: Places): Gestures {
  const chosen = (choice: GestureAction | undefined, otherwise: TapDecision): GestureDecision => {
    if (!choice) return otherwise;
    if (view.state === 'danger') return { do: 'open' };
    if (choice.do === 'self') return view.tap === 'open' || guardedDevice(device) ? { do: 'open' } : { do: 'self', what: view.tap };
    const found = leadsTo(choice, device, places);
    return found.do === 'default' ? otherwise : found;
  };
  return {
    tap: tapDecision(spec, view, device, places),
    hold: chosen(spec.hold, { do: 'default' }),
    double: chosen(spec.double, { do: 'nothing' }),
    own: spec.hold !== undefined || spec.double !== undefined,
    self: view.tap,
    dims: dimsByHolding(spec, device),
  };
}

const isGuardedFlow = (what: GestureDecision): what is FlowDecision => what.do === 'flow' && what.guarded;

/** What a gesture is for: holding a guarded device without a choice of its own is for the flow under its tap. */
const meant = (gesture: Gesture, all: Gestures): GestureDecision => (gesture === 'hold' && all.hold.do === 'default' && isGuardedFlow(all.tap) ? all.tap : all[gesture]);

/**
 * What really happens: at once, after a question, the window instead, or nothing. This is the one place that knows: a
 * flow on a guarded device starts at once only by holding to the end. A right click is no holding and opens the window;
 * every other way asks.
 */
export function carriedOut(gesture: Gesture, how: How, all: Gestures): { do: 'go' | 'ask'; what: GestureDecision } | { do: 'window' } | { do: 'none' } {
  const what = meant(gesture, all);
  if (isGuardedFlow(what)) return how === 'menu' ? { do: 'window' } : { do: gesture === 'hold' && how === 'press' ? 'go' : 'ask', what };
  if (what.do === 'nothing') return { do: 'none' };
  if (what.do === 'open' || (what.do === 'default' && gesture !== 'tap')) return { do: 'window' };
  return { do: 'go', what };
}

/** How long holding takes: for a flow on a guarded device as long as a guarded button. */
export const holdMs = (all: Gestures): number => (isGuardedFlow(meant('hold', all)) ? HOLD_GO_MS : LONG_PRESS_MS);

/** What a gesture does in a few words: in the middle of a sentence, or as a line of a menu. */
export function gestureWords(what: GestureDecision, t: Translate, where: 'line' | 'menu'): string {
  const either = (line: MessageKey, menu: MessageKey): string => t(where === 'line' ? line : menu);
  switch (what.do) {
    case 'self': return what.what === 'toggle' ? either('gesture.what.toggle', 'smart.tap.toggle') : either('gesture.what.press', 'smart.tap.press');
    case 'default': case 'open': return either('gesture.what.window', 'smart.tap.window');
    case 'nothing': return either('gesture.what.nothing', 'smart.tap.none');
    case 'flow': return t('gesture.what.flow', { name: what.name.trim() || t('flows.unnamed') });
    case 'board': case 'popup': return t('gesture.what.open', { name: what.name });
    case 'popup-gone': return t('gesture.what.popupGone');
  }
}

const GESTURES: readonly Gesture[] = ['tap', 'hold', 'double'];

/** What the gestures besides one do, a sentence each: "Vasthouden: Verlichting openen. Dubbeltik: niets." */
export function gestureHelp(all: Gestures, t: Translate, besides: Gesture = 'tap'): string {
  const words = (gesture: Gesture): string => {
    const what = meant(gesture, all);
    if (what.do !== 'default') return gestureWords(what, t, 'line');
    if (gesture === 'tap' && all.self !== 'open') return gestureWords({ do: 'self', what: all.self }, t, 'line');
    return gesture === 'hold' && all.dims ? t('gesture.what.windowDim') : gestureWords(what, t, 'line');
  };
  return GESTURES.filter((gesture) => gesture !== besides).map((gesture) => t('gesture.sentence', { gesture: t(`gesture.${gesture}`), what: words(gesture) })).join(' ');
}

/**
 * What can be chosen in the menu of a tile: its window, and what holding and a double tap do. Not what does nothing, and
 * the window once. The id of a line is `window` or the gesture, which is then carried out as a `choice`.
 */
export function gestureMenu(all: Gestures, t: Translate): MenuItem[] {
  const lines = (['hold', 'double'] as const).flatMap((gesture): MenuItem[] => {
    const done = carriedOut(gesture, 'choice', all);
    if (done.do === 'window' || done.do === 'none') return [];
    const label = t('gesture.item', { gesture: t(`gesture.${gesture}`), what: gestureWords(done.what, t, 'menu') });
    return [{ id: gesture, label, checked: null, icon: gesture === 'hold' ? 'touch_long' : 'touch_double' }];
  });
  return [{ id: 'window', label: t('smart.tap.window'), checked: null, icon: 'open_in_full' }, ...lines];
}
