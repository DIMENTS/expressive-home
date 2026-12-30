import type { FileLookup, FoundFile } from '../../files/resolve';
import type { LightMap } from '../../theme/photo-light';
import { lightOf } from './backdrop-view';

/** How light photos are, for who draws them now with what is known of it. */
export interface PhotoLights {
  /** Read the first time somebody asks. Undefined while it is on its way; null when it is not known, or did not come. */
  of(file: FoundFile): LightMap | null | undefined;
  /** What did not come may do so now, such as when the hub is there again; until it does it stays null. */
  again(): void;
}

/** `changed`: hears each time that there is something else to say of a photo that was asked about. */
export function photoLights(changed: () => void): PhotoLights {
  const known = new Map<string, { file: FoundFile; map: LightMap | null | undefined }>();
  const read = async (file: FoundFile): Promise<void> => {
    const map = await lightOf(file);
    if (map === known.get(file.info.id)?.map) return;
    known.set(file.info.id, { file, map });
    changed();
  };
  return {
    of(file) {
      const { id } = file.info;
      if (!known.has(id)) {
        known.set(id, { file, map: undefined });
        void read(file);
      }
      return known.get(id)!.map;
    },
    again() {
      for (const { file, map } of known.values()) if (map === null) void read(file);
    },
  };
}

/** How light a photo is, by the name of its file; null while that is not known, or where there is no such photo. */
export type LightOf = (ref: string) => LightMap | null;
export const lightByName = (find: FileLookup | undefined, lights: PhotoLights): LightOf => (ref) => {
  const file = find?.(ref, 'photo') ?? null;
  return (file && lights.of(file)) ?? null;
};
