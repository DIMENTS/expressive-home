import type { ValueNode } from '../value-text/parse';
import { stateWordsIn } from '../theme/pack-words';
import type { ReadTemplate } from './check';
import type { TileSpec } from '../dashboard/types';
import type { ForKind } from './types';

const written = (nodes: readonly ValueNode[]): string[] =>
  nodes.flatMap((node) => (node.type === 'text' ? [node.text] : node.type === 'choice' ? node.branches.flatMap(({ then }) => written(then)) : []));

/** What a template says itself, whatever the device does: each text once, in the order it is written. One that cannot be read stands there as it is. */
export function fixedTexts({ texts }: ReadTemplate): string[] {
  const all = [...texts].flatMap(([{ text = '' }, { text: parsed }]) => (parsed === null ? [] : parsed.ok ? written(parsed.nodes) : [text]));
  return [...new Set(all.map((text) => text.replace(/\s+/g, ' ').trim()).filter((text) => text !== ''))];
}

/**
 * The kinds of tiles on which a template can stand where the dashboard says a state itself: of any other kind `realStateOf`
 * has none. A light has a switch that is never guarded, and several values with one such state have no template.
 */
export const REAL_KINDS: readonly TileSpec['kind'][] = ['guard', 'generic', 'sensor', 'button', 'switch', 'fridge', 'car', 'charger', 'mower', 'appliance', 'cooking'];

/** Whether one of these kinds of tiles can have a state that the dashboard says itself; no kind at all is not known yet, so it can. */
const canBeReal = (kinds: readonly ForKind[]): boolean => kinds.length === 0 || kinds.some((kind) => kind === 'any' || REAL_KINDS.includes(kind));

/**
 * The words for a state or an alarm that a template says itself, each once: none where it never stands on something that has
 * such a state, nor has a place for one beside it. A tile of another kind than it is for never draws it.
 */
export function stateWordsOf(read: ReadTemplate): string[] {
  const { kinds = [], slots = [] } = read.template ?? read.draft ?? {};
  if (!canBeReal(kinds) && !slots.some((slot) => canBeReal(slot.kinds))) return [];
  return [...new Set(fixedTexts(read).flatMap((text) => stateWordsIn(text).map(({ word }) => word)))];
}
