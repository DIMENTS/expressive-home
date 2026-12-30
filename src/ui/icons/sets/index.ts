import type { IconSet, SetDrawings } from './types';

/** How many of our icons each set has. Counted and written by tools/fetch-icon-sets.mjs. */
export const SET_COUNTS: Readonly<Record<IconSet, number>> = { phosphor: 242, lucide: 248, tabler: 246 };

/** Each set is a file of its own, which a page fetches only when somebody chose that set. */
const FILES: Readonly<Record<IconSet, () => Promise<{ DRAWINGS: SetDrawings }>>> = {
  phosphor: () => import('./phosphor'),
  lucide: () => import('./lucide'),
  tabler: () => import('./tabler'),
};

export async function loadSet(set: IconSet): Promise<SetDrawings> {
  return (await FILES[set]()).DRAWINGS;
}
