// The files of a house: what is kept of each, what a page sees of them, and what can be asked. The hub, a page and a
// browser with a library of its own all speak of files in these words.

export type FileKind = 'photo' | 'font' | 'icon';
export type FileType = 'image/webp' | 'image/jpeg' | 'image/png' | 'image/svg+xml' | 'font/woff2';
/** What is kept of one file: all of it, a small version of a photo, and how light a photo is in every place. */
export type FilePart = 'whole' | 'small' | 'light';

export interface FileInfo {
  /** 32 characters hex: 16 random bytes. What is behind an id never changes. */
  id: string;
  name: string;
  /** The names it had before: they keep working. */
  aliases: string[];
  kind: FileKind;
  type: FileType;
  bytes: number;
  /** The size of the small version; 0 when there is none. */
  small: number;
  /** There is a light map. It is kept with the contents, not in the list. */
  light: boolean;
  width?: number;
  height?: number;
  colours?: string[];
  average?: string;
  /** Only of a font. */
  variable?: true;
  added: string;
}

/**
 * `seal`: which key the contents are sealed with. `by`: the device that added it. `claim`: of the page that brought it in with
 * a package, and that takes it back when the answer becomes no; gone once anybody else wants the file or does something with it.
 */
export interface StoredFile extends FileInfo { hash: string; seal: string; by: string; from: 'house' | 'package'; claim?: string }

/** `key`: of this line; one file can be thrown away more than once. */
export interface TrashFile extends StoredFile { key: string; gone: string; why: 'removed' | 'replaced' }

/**
 * `unread`: lines this version cannot read, such as a kind that came later: kept as they are, shown nowhere. One with only an
 * id stands for contents that were there when no list said whose they are.
 */
export interface FilesDoc { version: 1; revision: number; files: StoredFile[]; trash: TrashFile[]; unread?: unknown[] }

/**
 * `lost`: no longer to be read (another key), or gone from the disk. `noTile`: from someone else and mostly the red of an
 * alarm. `other`: an icon from someone else, for who does not hear from whom. `by`, `from`, `claim` and the trash only for who
 * may edit at home.
 */
export type SeenFile = FileInfo & { lost?: 'key' | 'missing'; noTile?: true; other?: true; by?: string; from?: 'house' | 'package'; claim?: string };
export type SeenTrash = SeenFile & { key: string; gone: string; why: 'removed' | 'replaced' };

/** The library as one page sees it. `photos`: how much of a photo this page can get. */
export interface FilesView {
  revision: number;
  files: SeenFile[];
  trash: SeenTrash[];
  used: { bytes: number; files: number };
  limit: { bytes: number; files: number };
  photos: 'whole' | 'small';
}

/** `replace`: the name of the file that gets these contents. */
export interface NewFile {
  name: string;
  kind: FileKind;
  whole: Uint8Array;
  small?: Uint8Array;
  light?: string;
  width?: number;
  height?: number;
  colours?: string[];
  average?: string;
  from?: 'house' | 'package';
  claim?: string;
  replace?: string;
}

/** `remove` with a claim: only while the file still has that one. `keep`: another page wants it as well, so nobody has a claim to it. */
export type FileOp =
  | { do: 'rename'; name: string; to: string }
  | { do: 'drop-alias'; name: string; alias: string }
  | { do: 'remove'; name: string; claim?: string }
  | { do: 'keep'; name: string; id: string }
  | { do: 'restore'; key: string }
  | { do: 'forget'; key: string };

/** Why a file was not added, or nothing was changed. */
export type FilesNo =
  | 'role' | 'away' | 'bad' | 'kind' | 'too-big' | 'full' | 'count' | 'disk' | 'name' | 'aliases' | 'gone' | 'busy' | 'unreachable' | 'update';
