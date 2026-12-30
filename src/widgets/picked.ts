/** The choices that are a word: a kind of devices, a dashboard, a file of the house. The id of a device, a room or a flow is none that anybody could guess, and is kept as it is. */
export type PickedType = 'class' | 'board' | 'asset';

/**
 * What stands before such a word where it is kept, with its type behind it. An earlier version of a widget can have kept the
 * same word for something else, such as `lights` for a colour in a list, and nobody chose all lights in the house with that.
 * It is longer than the 40 characters that a choice in a list of a widget file has at most, so no list makes one.
 */
const MARK = 'chosen-by-hand-for-this-widget-on-this-tile:';

/** A word as the window of a widget keeps it. */
export const pickedValue = (type: PickedType, word: string): string => `${MARK}${type}:${word}`;

/** The word that was chosen for a setting of this type; null for anything else that is kept there. */
export function pickedWord(type: PickedType, value: unknown): string | null {
  const before = pickedValue(type, '');
  return typeof value === 'string' && value.startsWith(before) ? value.slice(before.length) : null;
}

/** Whether something is kept as the window keeps a word, of whatever type. */
export const isPicked = (value: unknown): boolean => typeof value === 'string' && value.startsWith(MARK);
