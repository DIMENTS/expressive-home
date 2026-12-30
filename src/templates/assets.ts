import { assetsIn } from '../theme/theme-assets';
import type { Block } from './types';

/** The CSS in a text of tags, also where that has a mistake or stops halfway: read by itself, no quotation mark before it is in its way. */
const CSS = /<css\b[^>]*>([^]*?)(?:<\/css|$)/g;

/**
 * Every file of the house that the text of a template names, each once: its photos, its icons and what its CSS draws. Also of
 * a text with a mistake in it, for what was thrown away would be missed as soon as somebody mends that.
 */
export const templateAssets = (text: string): string[] => [...new Set([text, ...[...text.matchAll(CSS)].map((found) => found[1]!)].flatMap((part) => assetsIn(part)))];

/** The files that these blocks draw as a picture, in its own colours. */
export const picturesIn = (blocks: readonly Block[]): string[] => blocks.flatMap(({ kind, own, children }) => [...(kind === 'icon' || kind === 'image' ? assetsIn(own['src'] ?? '') : []), ...picturesIn(children)]);
