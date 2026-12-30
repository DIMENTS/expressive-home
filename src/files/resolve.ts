import { isFileName } from './names';
import type { FileSource } from './source';
import type { FileKind, SeenFile } from './types';

const PREFIX = 'asset:';

/** What stands behind a name, with the ways to get at it. */
export interface FoundFile {
  info: SeenFile;
  address(size?: 'whole' | 'small'): string | null;
  bytes(size?: 'whole' | 'small'): Promise<Uint8Array | null>;
  light(): Promise<string | null>;
}

/** `ref`: 'asset:name', or the bare name. */
export type FileLookup = (ref: string, kind: FileKind) => FoundFile | null;

/** The name in 'asset:avondmeer', or null when it is anything else. */
export function assetName(value: string): string | null {
  const name = value.startsWith(PREFIX) ? value.slice(PREFIX.length) : null;
  return isFileName(name) ? name : null;
}

/**
 * The one place that looks a name up. Null when there is no such file, when it is of another kind and when its contents are
 * lost, so that whoever asks falls back on what is there without it. `off`: files of one's own are not shown, as in the safe look.
 */
export function createFileLookup(source: FileSource, off: () => boolean = () => false): FileLookup {
  return (ref, kind) => {
    if (off()) return null;
    const name = assetName(ref) ?? ref;
    const info = source.view().files.find((file) => file.name === name || file.aliases.includes(name));
    if (!info || info.kind !== kind || info.lost) return null;
    // what has no small version, such as an icon, is shown whole
    const there = (size?: 'whole' | 'small'): 'whole' | 'small' => (size === 'small' && info.small > 0 ? 'small' : 'whole');
    return {
      info,
      address: (size) => source.address(info.id, there(size)),
      bytes: (size) => source.bytes(info.id, there(size)),
      light: async () => (info.light ? source.light(info.id) : null),
    };
  };
}
