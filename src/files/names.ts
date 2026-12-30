import { FILE_LIMITS } from './limits';
import type { FileInfo } from './types';

const NAME = new RegExp(`^[a-z][a-z0-9-]{0,${FILE_LIMITS.name - 1}}$`);
const EXTENSION = /\.[a-z][a-z0-9]{0,4}$/i;
/** Letters that are not another letter with a mark. */
const LETTERS: Readonly<Record<string, string>> = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', đ: 'd' };

export const isFileName = (raw: unknown): raw is string => typeof raw === 'string' && NAME.test(raw);

/** At most so long, and no dash left at the end. */
export const cut = (name: string, length: number): string => name.slice(0, length).replace(/-+$/, '');

/**
 * A name for a file that was chosen: 'IMG_2041.HEIC' becomes 'img-2041'. A name starts with a letter; where there is none,
 * `fallback`, itself a name, comes first.
 */
export function nameFrom(filename: string, fallback: string): string {
  const plain = filename.replace(EXTENSION, '')
    .normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '')
    .replace(/[ßæœøłđ]/g, (letter) => LETTERS[letter]!)
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return cut(/^[a-z]/.test(plain) ? plain : `${fallback}-${plain}`, FILE_LIMITS.name);
}

/** Every name that means a file, the names of before with them: of the library itself, or of what a page sees of it. */
export const takenNames = (list: { files: readonly Pick<FileInfo, 'name' | 'aliases'>[] }): Set<string> => new Set(list.files.flatMap((file) => [file.name, ...file.aliases]));

/** The name wanted, or else that name with the first number that is free. */
export function freeName(wanted: string, taken: ReadonlySet<string>): string {
  let name = wanted;
  for (let number = 2; taken.has(name); number += 1) {
    const end = `-${number}`;
    name = cut(wanted, FILE_LIMITS.name - end.length) + end;
  }
  return name;
}
