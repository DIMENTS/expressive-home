import type { TileSpec } from '../dashboard/types';
import type { Device } from '../homey/types';
import type { TemplateRoom } from './room';
import type { ChosenTemplate, PreparedTemplate, TemplateOp, TemplatesDoc } from './types';

/** Why the templates of the house cannot be used: still waiting, an app on the hub that has to be updated, or none here. Null: they can. */
export type TemplatesWhy = 'wait' | 'update' | 'none' | null;
/** Why a change of the templates was refused; nothing of it was done then. */
export type TemplatesRefusal = 'at-home' | 'role' | 'bad' | 'too-big' | 'full' | 'unreachable' | 'busy';

/** The templates of the open house, wherever they are kept. */
export interface TemplateLibrary {
  /** What is known now, at once. */
  list(): TemplatesDoc;
  why(): TemplatesWhy;
  where(): 'house' | 'away' | 'browser' | 'demo';
  /** Whether this device kept exactly this text away from home: it works here before somebody at home allows it. */
  writtenHere(id: string, text: string): boolean;
  /** All of them or none. */
  change(ops: readonly TemplateOp[]): Promise<{ ok: true } | { ok: false; error: TemplatesRefusal }>;
  /** Hears every change, also one made on another device or in another tab. */
  subscribe(run: () => void): () => void;
  stop?(): void;
}

/** What tiles and panels get of the templates. Absent where nobody gives it (the gallery, a test): then every tile is the plain one. */
export interface TemplatesContext {
  /** Another number as soon as any answer can be another one; every tile is drawn anew then. */
  version: number;
  /** What a tile is drawn with, or why it is the plain one. */
  choose(spec: TileSpec, device: Device | undefined): ChosenTemplate;
  /** Its own CSS, when that may be used; null: none. */
  sheet(chosen: PreparedTemplate): CSSStyleSheet | null;
  room: TemplateRoom;
  /** What the editor on this device is showing. */
  preview?: { id: string; rev: number };
}

/** Of a page that has no templates at all. */
export function createNoTemplates(): TemplateLibrary {
  const nothing: TemplatesDoc = { revision: 0, items: [], themes: {} };
  return {
    list: () => nothing,
    why: () => 'none',
    where: () => 'browser',
    writtenHere: () => false,
    change: async () => ({ ok: false, error: 'bad' }),
    subscribe: () => () => {},
  };
}
