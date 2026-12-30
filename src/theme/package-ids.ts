import { createTranslate } from '../i18n';
import { isStarterId } from '../templates/ids';
import { starterText } from '../templates/starters';
import { crc32 } from './bytes';

// What sharing and taking in a package both ask of an id.

const LANGUAGES = [createTranslate('nl'), createTranslate('en')];

/** Who asks has the texts of both languages: a window by importing i18n/english, the gallery's preview by fetching them. Whether this is the text of a template of the app itself, in one of its languages, and not what somebody made of it. */
export const isOfApp = (id: string, text: string): boolean => isStarterId(id) && LANGUAGES.some((t) => starterText(id, t) === text);

/** An id for something of a theme that needs another one: the same every time, so that a next version is known as one. */
export const idFor = (theme: string, what: string, start: 'tpl' | 't' = 'tpl'): string =>
  `${start}-${[0, 1, 2, 3].map((part) => (crc32(new TextEncoder().encode(`${part} ${theme} ${what}`)) % 36 ** 4).toString(36).padStart(4, '0')).join('')}`;
