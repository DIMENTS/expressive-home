import type { DeviceFollow } from '../theme/live-doc';
import { readLive } from '../theme/live-file';
import { slotsOf } from '../value-text/types';

/** What the base colour of this device follows, and its own lamp. Its own key: a page of before never reads it, so it can never drop it. */
export const FOLLOW_KEY = 'dashboard.looks.follow';

export interface FollowStore {
  /** Null while this device follows nothing of its own. */
  load(): DeviceFollow | null;
  /** False when the browser refused: then it holds for as long as the page is there. */
  save(follow: DeviceFollow | null): boolean;
}

type SimpleStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** What is wrong falls away; null when nothing is left. */
function followIn(raw: unknown): DeviceFollow | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const { seed: seedRaw, lamp: lampRaw } = raw as Record<string, unknown>;
  const seed = readLive({ seed: seedRaw })?.seed;
  const lamp = slotsOf({ lamp: lampRaw })?.['lamp'];
  return seed || lamp ? { ...(seed ? { seed } : {}), ...(lamp ? { lamp } : {}) } : null;
}

export function createFollowStore(storage: SimpleStorage): FollowStore {
  /** What the browser refused to keep. */
  let refused: { follow: DeviceFollow | null } | null = null;
  return {
    load() {
      if (refused) return refused.follow;
      try {
        return followIn(JSON.parse(storage.getItem(FOLLOW_KEY) ?? 'null'));
      } catch {
        return null;
      }
    },
    save(next) {
      const follow = followIn(next);
      try {
        if (follow) storage.setItem(FOLLOW_KEY, JSON.stringify(follow));
        else storage.removeItem(FOLLOW_KEY);
        refused = null;
        return true;
      } catch {
        refused = { follow };
        return false;
      }
    },
  };
}
