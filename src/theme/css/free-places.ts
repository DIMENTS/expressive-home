/** The places of the page whose inside own CSS can draw itself. */
export type FreePlace = 'tile' | 'section' | 'hero' | 'page' | 'rest' | 'popup';

/** Which places own CSS frees; of the tiles, which kinds. */
export interface FreePlaces { tile: 'all' | readonly string[]; section: boolean; hero: boolean; page: boolean; rest: boolean; popup: boolean }

/** No place is free: everything is drawn as the dashboard draws it. */
export const NOTHING_FREE: FreePlaces = Object.freeze({ tile: Object.freeze([]), section: false, hero: false, page: false, rest: false, popup: false });

/** From this version on own CSS can free a place, and reaches what had no name before. */
export const FREES_FROM = 2;
