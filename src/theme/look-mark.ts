import { crc32 } from './bytes';
import type { ThemeFile } from './look';
import { written } from './theme-file';

/** The same whatever order its fields stand in: every place that keeps themes writes them in an order of its own. */
const inOrder = (_key: string, value: unknown): unknown => (typeof value === 'object' && value !== null && !Array.isArray(value)
  ? Object.fromEntries(Object.entries(value).sort(([one], [other]) => (one < other ? -1 : 1))) : value);

/**
 * What tells a theme as it is now from every other version of it, in eight characters hex: the same on the page that takes it
 * in and where it is kept. The form of the file and the app it was made with say nothing about how it looks.
 */
export function lookMark(file: ThemeFile): string {
  const { format: _form, app: _made, ...rest } = written(file);
  return crc32(new TextEncoder().encode(JSON.stringify(rest, inOrder))).toString(16).padStart(8, '0');
}
