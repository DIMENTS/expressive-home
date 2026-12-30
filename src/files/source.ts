import { FILE_LIMITS } from './limits';
import type { FileOp, FilesNo, FilesView, NewFile, SeenFile } from './types';

/** Where the files of a page come from. A page has exactly one, so that a name never means two things. */
export interface FileSource {
  readonly where: 'home' | 'door' | 'browser' | 'none';
  /** That of the example house: everything can be done with it, and nothing of it is kept. */
  readonly demo?: true;
  /** Why there is nothing: still waiting, an app on the hub that has to be updated, or no files here. Null: there is a list. */
  why(): 'wait' | 'update' | 'none' | null;
  mayChange(): boolean;
  /** What is known now, at once. */
  view(): FilesView;
  /** Null: not here yet; onChange says when it is. */
  address(id: string, size?: 'whole' | 'small'): string | null;
  bytes(id: string, size?: 'whole' | 'small'): Promise<Uint8Array | null>;
  light(id: string): Promise<string | null>;
  /** `same`: it was there already, under this name and with these contents. */
  add(file: NewFile): Promise<{ file: SeenFile; same: boolean } | { no: FilesNo }>;
  /** All of them or none; null when it is done. */
  change(ops: FileOp[]): Promise<{ no: FilesNo } | null>;
  onChange(listener: () => void): () => void;
  stop(): void;
}

/** Of a page that has no files at all. */
export function createNoFiles(): FileSource {
  const nothing: FilesView = {
    revision: 0, files: [], trash: [], used: { bytes: 0, files: 0 }, limit: { bytes: FILE_LIMITS.bytes, files: FILE_LIMITS.files }, photos: 'whole',
  };
  return {
    where: 'none',
    why: () => 'none',
    mayChange: () => false,
    view: () => nothing,
    address: () => null,
    bytes: async () => null,
    light: async () => null,
    add: async () => ({ no: 'bad' }),
    change: async () => ({ no: 'bad' }),
    onChange: () => () => {},
    stop: () => {},
  };
}
