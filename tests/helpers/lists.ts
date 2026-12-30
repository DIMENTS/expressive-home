import type { TileLayout } from '../../src/layout/types';
import { tileLayout } from './layout';

/** The marks of two stores. */
export const STORE = '0123456789abcdef0123456789abcdef';
export const OTHER_STORE = 'fedcba9876543210fedcba9876543210';

/** A tile with a list, by the mark of its store. */
export const listTile = (id: string, store = STORE, title = 'Boodschappen', partial: Partial<TileLayout> = {}): TileLayout =>
  tileLayout({ kind: 'widget', id, size: 'wide', widget: 'list', settings: { title, store } }, partial);
