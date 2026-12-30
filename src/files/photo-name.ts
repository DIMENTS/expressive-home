import { textHash } from '../theme/css/text-hash';
import { FILE_LIMITS } from './limits';
import { cut, nameFrom } from './names';

/** A day, year first or day first, and the time behind it when there is one, as phones, computers and messengers write them. */
const MOMENT = /(?<!\d)(?:(?:19|20)\d\d([-_. ]?)(?:0[1-9]|1[0-2])\1(?:0[1-9]|[12]\d|3[01])|(?:0[1-9]|[12]\d|3[01])([-_. ])(?:0[1-9]|1[0-2])\2(?:19|20)\d\d)(?:(?:[-_.,T ]|\s\p{L}{1,3}\s){0,2}(?:[01]?\d|2[0-3])([-_.: ]?)[0-5]\d\3[0-5]\d(?:[-_.]?\d{3})?(?:\s?[ap]m(?!\p{L}))?)?(?!\d)/giu;

/**
 * A name for a photo that was chosen, without the moment it was taken: a name is seen by more than who may know that. A short
 * mark stands for the moment, the same every time, because a photo whose contents were lost is found by its name when it is
 * added again. It is as short as it can be: thousands of moments of a few years have the same one, and several days where only
 * the day was in it. It begins with a letter, so it is never the number of a name that was taken.
 */
export function photoName(filename: string, fallback: string): string {
  const moments = filename.match(MOMENT)?.join(' ');
  if (moments === undefined) return nameFrom(filename, fallback);
  const behind = 36 ** (moments.replace(/\D/g, '').length === 8 ? 1 : 2);
  const mark = (10 * behind + Number.parseInt(textHash(nameFrom(moments, 'x')), 36) % (26 * behind)).toString(36);
  return `${cut(nameFrom(filename.replace(MOMENT, ''), fallback), FILE_LIMITS.name - mark.length - 1)}-${mark}`;
}
