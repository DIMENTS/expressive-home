import type { Section } from '../../dashboard/types';
import { shownBlocks, type BoardView } from '../../layout/board';
import type { Room } from '../../rooms/rooms';
import type { IconName } from '../icons/icons';
import { shownSectionIcon } from './layout';

/** More heads than this do not fit under each other on a phone. */
export const SKETCH_HEADS_MAX = 8;

/** `real`: its title says of something that it is locked, open or in alarm, which is never drawn in letters out of a file. */
export interface SketchHead { icon: IconName; title: string; real?: true }
/** What shows of a dashboard while it is being swiped to: its name and the heads of its sections, without their tiles. `rooms`: they are the cards of the rooms. */
export interface BoardSketch { name: string; heads: SketchHead[]; rooms?: true }

/**
 * The sketch of a dashboard, with the heads in the order in which its sections stand under each other on a phone. What has no
 * head there has none here: a section that is `hidden` by its conditions or shows no heading, the hero, and a dashboard that
 * is one tile. `title` gives the text of a head, and `real` whether that says a real state. Without a dashboard only the name is
 * left.
 */
export function boardSketch(board: BoardView | null, name: string, hidden: (sectionId: string) => boolean, title: (section: Section) => string, real: (section: Section) => boolean = () => false): BoardSketch {
  const blocks = !board || board.panel ? [] : shownBlocks(board, false);
  const heads = blocks.flatMap((block) => {
    if (block.type === 'hero') return [];
    const { section } = block;
    // folded, a section is nothing but its head, so it shows it whatever was chosen
    return hidden(section.id) || (section.heading === false && !section.folded) ? [] : [section];
  }).slice(0, SKETCH_HEADS_MAX);
  return { name, heads: heads.map((section) => ({ icon: shownSectionIcon(section), title: title(section), ...(real(section) ? { real: true } : {}) })) };
}

/** The sketch of the screen with the rooms: a card for each. */
export function roomsSketch(rooms: readonly Room[], name: string): BoardSketch {
  return { name, heads: rooms.slice(0, SKETCH_HEADS_MAX).map((room) => ({ icon: room.icon, title: room.name })), rooms: true };
}
