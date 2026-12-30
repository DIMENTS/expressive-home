import type { FileLookup, FoundFile } from '../../files/resolve';
import type { SeenFile } from '../../files/types';
import { roomOfBoard, type Backdrop, type HubLayout } from '../../layout/types';
import { isValidSeed } from '../../theme/engine';
import { coloursOf, contrastOf, mix, over, type Rgba } from '../../theme/legible';
import { glowFor, lightFrom, lightnessOf, shadeFor, weakestVeil, type Area, type LightMap } from '../../theme/photo-light';
import { layerOf, pairsOn, type Under } from '../../theme/photo-pairs';
import { rustigExpressive } from '../../theme/rustig-expressive';
import { computeLook, sectionLook, type Style } from '../../theme/styles';
import type { Mode } from '../../theme/types';
import { RUSTIG_STYLE } from '../apply-theme';
import { coloursKey } from '../own-css';

export type { Under } from '../../theme/photo-pairs';

type Behind = { place: 'board' | 'boards' | 'room'; backdrop: Backdrop };

/**
 * Which photo of the layout lies behind a board, the screen with the rooms or a room: its own before the one of all of
 * them. One the house does not have, or that is not for a phone, does not count on that page. Null: that of the theme, or none.
 */
export function photoBehind(layout: HubLayout, boardId: string, { phone, find }: { phone: boolean; find: FileLookup }): Behind | null {
  const room = roomOfBoard(boardId);
  const photo = room !== null && Object.hasOwn(layout.roomPhotos ?? {}, room) ? layout.roomPhotos![room]! : null;
  const own = layout.dashboards.find(({ id }) => id === boardId)?.backdrop;
  const wanted: (Behind | false | null | undefined)[] = [
    photo && photo.page !== false && { place: 'room', backdrop: { file: photo.file, focus: photo.focus, phone: true } },
    own && { place: 'board', backdrop: own },
    layout.backdrop && { place: 'boards', backdrop: layout.backdrop },
  ];
  return wanted.filter((one) => !!one).find(({ backdrop }) => (backdrop.phone || !phone) && find(backdrop.file, 'photo') !== null) ?? null;
}

type Tokens = Record<string, string>;

/** The looks asked for last: enough for a dashboard with photos behind sections of their own colour, and for one in a window over it. */
const looks = new Map<string, Tokens>();
const REMEMBERED = 16;

/**
 * Every value a page is drawn with, or a section with a colour of its own on it: the same object for the same colours, so
 * that what was measured with them is known.
 */
export function coloursOn(style: Style, seed: string, mode: Mode, own: string | null = null): Tokens {
  const section = own !== null && isValidSeed(own) ? own : null;
  const key = `${coloursKey(style, seed, mode)} ${section ?? ''}`;
  const tokens = looks.get(key)
    ?? { ...computeLook(style, { seed, mode, density: 'comfortable' }, false), ...(section === null ? {} : sectionLook(style, section, mode)) };
  looks.delete(key);
  looks.set(key, tokens);
  if (looks.size > REMEMBERED) looks.delete(looks.keys().next().value!);
  return tokens;
}

const veils = new WeakMap<LightMap, WeakMap<Tokens, Map<Under, number | null>>>();

/** The weakest veil from which all that lies on this photo there reads; remembered for as long as the photo and the colours (`coloursOn`) are the same. */
export function veilUnder(map: LightMap, tokens: Tokens, under: Under): number | null {
  const ofPhoto = veils.get(map) ?? new WeakMap<Tokens, Map<Under, number | null>>();
  veils.set(map, ofPhoto);
  const known = ofPhoto.get(tokens) ?? new Map<Under, number | null>();
  ofPhoto.set(tokens, known);
  if (!known.has(under)) known.set(under, weakestVeil(map, tokens, pairsOn(under, tokens), layerOf(under)));
  return known.get(under)!;
}

const maps = new WeakMap<SeenFile, Promise<LightMap | null>>();

/** How light a photo is in every place, read once for whoever asks. Null when that is not known, or did not come: then it is asked for again the next time. */
export function lightOf(file: FoundFile): Promise<LightMap | null> {
  const known = maps.get(file.info);
  if (known) return known;
  const read = file.light().then(lightFrom, () => null);
  maps.set(file.info, read);
  void read.then((map) => { if (map === null) maps.delete(file.info); });
  return read;
}

/** As light as a photo can be, for as long as nothing is known of it. */
const LIGHTEST: LightMap = { cols: 1, rows: 1, cells: new Uint8Array(6).fill(255) };
/** As dark as one can be. */
const DARKEST: LightMap = { cols: 1, rows: 1, cells: new Uint8Array(6) };
const TEXT = 4.5;
const LARGE = 3;
/** What dark letters on a photo have to stand out: they are not on it to be looked for. */
const EASY = 7;
/** So many times less one kind of letters has to change the photo than the other to be the better one without a doubt. */
const CLEARLY = 2.25;

/** A part of a photo that something lies on, and how light that photo is; null for as long as that is not known. */
export interface Spot { light: LightMap | null; area: Area }

/** How strong the black behind a text has to be at least, 0–1, for it to read on every part of a photo it lies on. */
const leastShade = (spots: readonly Spot[], text: string): number =>
  spots.reduce((most, { light, area }) => Math.max(most, shadeFor(light ?? LIGHTEST, area, text, TEXT)), 0);
/** So many percents more than measured: a screen rounds off, and a photo is kept with its thin light lines a few steps lighter than they were. */
const MORE = 2;
/** How strong it is drawn, where there is any. */
export const shadeBehind = (spots: readonly Spot[], text: string): number => {
  const least = leastShade(spots, text);
  return least > 0 ? Math.min(100, Math.round(least * 100) + MORE) / 100 : 0;
};

const [INK, FAINT] = [rustigExpressive.system['frame-fg-dark']!, Number(rustigExpressive.system['frame-glow-most'])];

/** How strong the white behind the dark letters has to be, 0–1, for them to read easily on every part of a photo they lie on, and the grey among them, if any, to read. */
export const glowBehind = (spots: readonly Spot[], grey: string | null = null): number =>
  spots.reduce((most, { light, area }) => Math.max(most, glowFor(light ?? DARKEST, area, INK, EASY), grey === null ? 0 : glowFor(light ?? DARKEST, area, grey, TEXT)), 0);

/** The letters on a photo: white on a shade, or dark on nothing, or on a light so faint that nobody sees it. */
export type Letters = 'light' | 'dark';

/** How much a photo changes in some places, 0–1, by the shade that white letters need there and by the light that dark ones do. */
interface Changes { shade: number; glow: number }

/**
 * What the letters of one place ask of the photo. Null: only white ones can be there, as something black shows beside or
 * beneath it, or it is not known of it how dark it is, down to its thinnest lines.
 */
function changesBy(spots: readonly Spot[] | null): Changes & { faint: boolean } | null {
  if (!spots?.length) return null;
  let [lightness, size] = [0, 0];
  for (const { light, area } of spots) {
    if (light === null || light.seeThrough || !light.finest) return null;
    const own = area.width * area.height;
    lightness += lightnessOf(light, area) * own;
    size += own;
  }
  const glow = glowBehind(spots);
  // black takes away what is light, and white what is dark
  return { shade: leastShade(spots, '#ffffff') * (lightness / size), glow: glow * (1 - lightness / size), faint: glow <= FAINT };
}

/** The letters that clearly change the photo less; null when there is little between them. */
const better = ({ shade, glow }: Changes): Letters | null => (glow * CLEARLY <= shade ? 'dark' : shade * CLEARLY <= glow ? 'light' : null);
const wants = (own: Changes & { faint: boolean }): Letters | null => (own.faint ? 'dark' : better(own));

/**
 * Which letters stand best in each of some places, by the parts of photos they lie on: the ones for which the photo changes
 * least. So something small and dark on a light photo leaves them dark. Where there is little between the two a place goes
 * along with all of them together, and if that says nothing either the letters are white. Null: a place that is partly
 * beside a photo; black lies there, and only white letters can be read.
 */
export function lettersTogether(places: readonly (readonly Spot[] | null)[]): Letters[] {
  const asked = places.map(changesBy);
  const all = asked.reduce<Changes>((sum, own) => ({ shade: sum.shade + (own?.shade ?? 0), glow: sum.glow + (own?.glow ?? 0) }), { shade: 0, glow: 0 });
  return asked.map((own) => (own && (wants(own) ?? better(all)) === 'dark' ? 'dark' : 'light'));
}
/** Which letters stand best on these parts of photos, with nothing else to go along with. */
export const lettersOn = (spots: readonly Spot[] | null): Letters => lettersTogether([spots])[0]!;
/** Whether dark letters can be read there at all, with as much light behind them as that asks: on black, or on what nobody knows, they cannot. */
export const canBeDark = (spots: readonly Spot[] | null): boolean => changesBy(spots) !== null;

const [WHITE, BLACK]: readonly [Rgba, Rgba] = [{ r: 1, g: 1, b: 1, a: 1 }, { r: 0, g: 0, b: 0, a: 1 }];
const alarmVeil = Number(rustigExpressive.system['frame-alarm-veil']);
/** The lightest that a photo is under the veil of an alarm. */
const ALMOST_BLACK = mix(BLACK, alarmVeil, WHITE, 1 - alarmVeil);
const ON_IT = [['--rest-fg', TEXT], ['--rest-fg-muted', TEXT], ['--rest-accent', LARGE]] as const;

/** Whether these letters, each with how much it has to stand out, can all be read on one colour. */
const readOn = (tokens: Tokens, letters: readonly (readonly [name: string, min: number])[], ground: Rgba): boolean =>
  letters.every(([name, min]) => coloursOf(tokens[name] ?? '', tokens)?.every((colour) => contrastOf(over(colour, ground), ground) >= min) ?? false);
const readsThere = (tokens: Tokens): boolean => readOn(tokens, ON_IT, ALMOST_BLACK);

/**
 * What the rest screen is drawn in on a photo that is almost black, or, with `own`, what has a colour of its own there: the
 * theme in the dark, also while the house is light. A theme whose letters are dark then too cannot be read there: that gets
 * the ones of the dashboard itself, and so does a colour of its own that the theme draws too dark.
 */
export const styleOnAlmostBlack = (style: Style, seed: string, own: string | null = null): Style =>
  [null, own].every((colour) => readsThere(coloursOn(style, seed, 'dark', colour))) ? style : RUSTIG_STYLE;

/** The values the rest screen is drawn with on such a photo. */
export const onAlmostBlack = (style: Style, seed: string): Tokens => coloursOn(styleOnAlmostBlack(style, seed), seed, 'dark');

const MUTED = '--rest-fg-muted';
/** The values that have the grey for these letters: those of the rest screen in the dark for white ones and in the light for dark ones, or of the dashboard itself where a theme has one that cannot be read there. */
function greysFor(style: Style, seed: string, letters: Letters): Tokens {
  if (letters === 'light') return onAlmostBlack(style, seed);
  const own = coloursOn(style, seed, 'light');
  return readOn(own, [[MUTED, TEXT]], WHITE) ? own : coloursOn(RUSTIG_STYLE, seed, 'light');
}

/** The grey, as #rrggbb, of what may be old on a photo, among white letters or dark ones. */
export function greyOnPhoto(style: Style, seed: string, letters: Letters = 'light'): string {
  const tokens = greysFor(style, seed, letters);
  const { r, g, b } = over(coloursOf(tokens[MUTED]!, tokens)![0]!, letters === 'light' ? BLACK : WHITE);
  return `#${[r, g, b].map((part) => Math.round(part * 255).toString(16).padStart(2, '0')).join('')}`;
}
