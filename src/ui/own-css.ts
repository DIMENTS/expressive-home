import type { FileLookup } from '../files/resolve';
import type { LookRole } from '../theme/choose';
import { FREES_FROM, NOTHING_FREE, type FreePlaces } from '../theme/css/free-places';
import { KIND_STATES } from '../theme/css/parts';
import { sanitizeCss, type CssAssets, type SanitizedCss, type Sheets } from '../theme/css/sanitize';
import { textHash } from '../theme/css/text-hash';
import { ownFamily } from '../theme/letters';
import type { ThemeFile } from '../theme/look';
import type { CssFrom } from '../theme/looks-doc';
import type { ShapePick } from '../theme/picks';
import type { Style } from '../theme/styles';
import type { Mode } from '../theme/types';
import type { BoxContext } from './app/context';
import { fellOf, type InsideOutcomes } from './model/inside-check';
import { followsPlay } from './own-play';
import { watchConditions } from './parts/own-conditions';

/** What the page shows of own CSS: one sheet for the dashboard, one for the rest screen, and what goes on top of those. */
export interface OwnCss extends Sheets {
  /** Filters, glass and what keeps moving, over the two sheets. */
  effects: Sheets;
  /** What stands there in their place on a device that draws sparingly. */
  plain: Sheets;
  /** The places whose inside it draws itself. */
  free: FreePlaces;
  /** Of the theme that is shown; 0 without CSS. */
  version: number;
  /**
   * Another one for another theme, version or text, for CSS that is used in full or as the house's from now on, and for
   * another file behind a name in it; empty without CSS.
   */
  key: string;
  /** The files of the house that the CSS of the shown theme names, each with where it is on this page. */
  pictures: readonly { name: string; address: string }[];
  /** The CSS that is shown is of the house, or was written on this page: whoever made it sees it as it was meant. */
  house: boolean;
  /** Something on the dashboard takes work to draw all the time: worth measuring whether this device keeps up. */
  heavy: boolean;
  /** Something of it, also on the rest screen, stands still when the dashboard says so. */
  moves: boolean;
}

export interface OwnCssInput {
  /** The theme the dashboard shows (a dashboard's own, or the device's or the house's). */
  shown: ThemeFile;
  /** The theme of the device and the house, which the rest screen follows. */
  resting: ThemeFile;
  /** Where the CSS of each theme comes from. */
  cssFrom: Readonly<Record<string, CssFrom>>;
  /** Whether this device allowed exactly this CSS of someone else in full, in this version of own CSS. */
  allowed: (id: string, text: string, version: number) => boolean;
  /** Whether exactly this CSS was written on this page away from home, where it counts as someone else's; absent for never. */
  written?: (id: string, text: string) => boolean;
  role: LookRole;
  /** `#veilig` or Helder: no own CSS at all. */
  off: boolean;
  /** This device draws sparingly: CSS of version 1 is then read without what moves by itself. Later versions have a sheet for that (`ownCssSheets`). */
  calm?: boolean;
  /** The files of the house, which CSS from version 2 on can name; absent where there are none. */
  files?: FileLookup;
  /**
   * Whether the picture at this address came in on this page. Only asked of a mask: until that is there nothing is seen of
   * what it lies on, such as the name of a tile, and it is left out. Absent for never.
   */
  here?: (address: string) => boolean;
}

const EMPTY: Sheets = Object.freeze({ dashboard: '', rest: '' });
export const NO_CSS: OwnCss = Object.freeze({ ...EMPTY, effects: EMPTY, plain: EMPTY, free: NOTHING_FREE, version: 0, key: '', pictures: [], house: false, heavy: false, moves: false });

/** What the tiles hear where there is no own CSS: everything is drawn the plain way, and nobody listens to what is measured. */
export const PLAIN_BOX: BoxContext = Object.freeze({ free: NOTHING_FREE, version: 0, cssKey: '', house: false, calm: false, boxes: false, fell: new Set<string>(), report: () => {} });

/** A short name for a theme's keyframes, so that those of two themes never meet. */
const keyframesOf = (id: string): string => `k${id.replace(/[^a-z0-9]/g, '').slice(-8)}`;

/** Where a file is on this page, and its number, which stays when that changes; neither while it cannot be shown. */
export interface FileAt { address: string | null; id: string | null }
const NOWHERE: FileAt = Object.freeze({ address: null, id: null });

/** An address written out in full, so that nothing hangs on where a sheet that was made here thinks it stands; null when it leads elsewhere. */
function fullAddress(address: string): string | null {
  try {
    const own = new URL(address, document.baseURI);
    return own.protocol === 'blob:' || own.origin === new URL(document.baseURI).origin ? own.href : null;
  } catch {
    return null;
  }
}

/** A file as the CSS asks for it. */
export interface Asked { name: string; size: 'whole' | 'small'; cuts: boolean }

/** Where a photo or an icon is. Only for a tile the small version is asked for: a file that looks like an alarm may not lie there. */
export function fileAt({ files, here }: Pick<OwnCssInput, 'files' | 'here'>, { name, size, cuts }: Asked): FileAt {
  const file = files?.(`asset:${name}`, 'photo') ?? files?.(`asset:${name}`, 'icon');
  if (!file || (size === 'small' && file.info.noTile)) return NOWHERE;
  const address = file.address(size);
  const own = address === null ? null : fullAddress(address);
  return own === null || (cuts && !here?.(own)) ? NOWHERE : { address: own, id: file.info.id };
}

/** The number of a letter of the house, whoever put it there; null while there is none. */
const letterAt = ({ files }: OwnCssInput, name: string): string | null => files?.(`asset:${name}`, 'font')?.info.id ?? null;

/** The CSS of a theme as it was read, and whose it is, with where every picture was that it asked for, and the number of each letter by its name. */
interface Read { css: SanitizedCss; key: string; house: boolean; files: readonly (FileAt & Asked)[]; letters: ReadonlyMap<string, string | null> }

/** What was read last: the page asks again at every change of the theme, the CSS seldom changes. */
const read = new Map<string, Read>();
const REMEMBERED = 8;

function sanitized(file: ThemeFile, input: OwnCssInput): Read | null {
  const { text, version } = file.css ?? { text: '', version: 1 };
  if (text.trim() === '') return null;
  const ofHouse = input.cssFrom[file.id] === 'house';
  // the house's own CSS, or someone else's that this device (one that may edit, or a browser of its own) allowed
  const wide = ofHouse || (input.role !== 'use' && input.allowed(file.id, text, version));
  const house = ofHouse || (wide && input.written?.(file.id, text) === true);
  const name = `${house ? 'h' : wide ? 'w' : 'n'}${version} ${file.id}\u0000${text}`;
  const still = input.calm === true && version < FREES_FROM;
  const under = still ? `still ${name}` : name;
  const known = read.get(under);
  if (known?.files.every((asked) => fileAt(input, asked).address === asked.address) && [...known.letters].every(([called, id]) => letterAt(input, called) === id)) return known;
  const asked = new Map<string, Read['files'][number]>();
  const picture: CssAssets['picture'] = (called, size, cuts) => {
    const at = { name: called, size, cuts, ...fileAt(input, { name: called, size, cuts }) };
    asked.set(`${size} ${cuts} ${called}`, at);
    return at.address;
  };
  const letters = new Map<string, string | null>();
  const letter = (called: string): string | null => {
    letters.set(called, letterAt(input, called));
    return letters.get(called) === null ? null : ownFamily(called);
  };
  const css = sanitizeCss(text, { list: wide ? 'wide' : 'narrow', keyframes: keyframesOf(file.id), version, still, ends: true, assets: { picture, letter } });
  const files = [...asked.values()];
  // the number and not the address, which can be another one after a reload: what was measured before still counts then
  const numbers = [...files.map((at) => `${at.name} ${at.id ?? '-'}`), ...[...letters].map(([called, id]) => `letter ${called} ${id ?? '-'}`)];
  const out: Read = { css, key: textHash([name, ...numbers].join('\u0000')), house, files, letters };
  read.delete(under);
  if (read.size >= REMEMBERED) read.delete(read.keys().next().value!);
  read.set(under, out);
  return out;
}

/** What the page shows of own CSS: the dashboard from the theme it shows, the rest screen from the device and the house. */
export function ownCss(input: OwnCssInput): OwnCss {
  if (input.off) return NO_CSS;
  const shown = sanitized(input.shown, input);
  const resting = sanitized(input.resting, input);
  const both = (of: (css: Sheets & Pick<OwnCss, 'effects' | 'plain'>) => Sheets): Sheets => ({ dashboard: of(shown?.css ?? NO_CSS).dashboard, rest: of(resting?.css ?? NO_CSS).rest });
  const [base, effects] = [both((css) => css), both((css) => css.effects)];
  return {
    ...base, effects, plain: both((css) => css.plain),
    free: { ...(shown?.css ?? NO_CSS).free, rest: (resting?.css ?? NO_CSS).free.rest },
    version: shown ? input.shown.css!.version : 0, key: shown?.key ?? '', house: shown?.house ?? false,
    pictures: shown?.files.flatMap(({ name, address }) => (address === null ? [] : [{ name, address }])) ?? [],
    heavy: effects.dashboard !== '',
    moves: [base, effects].some((own) => followsPlay(own.dashboard) || followsPlay(own.rest)),
  };
}

/** The parts whose drawing the bars lie on or take over: the bars themselves, what is in them, and the page behind them. */
const AT_BARS = /::part\([^)]*(?<![\w-])(?:page|page-backdrop|rail|rail-item|nav-bar|nav-item)(?![\w-])/;

/**
 * Whether it changes anything where the bars are, so that Thema and Instellingen need a ground of their own to stay readable.
 * CSS of version 1 always gave them one, and keeps the look it has.
 */
export function reachesBars({ version, dashboard, effects }: { version: number; dashboard: string; effects: Pick<Sheets, 'dashboard'> }): boolean {
  const said = [dashboard, effects.dashboard].filter((text) => text !== '');
  return said.length > 0 && (version < FREES_FROM || said.some((text) => AT_BARS.test(text)));
}

const styleKeys = new WeakMap<Style, string>();
/** A short name for the colours everything is drawn in: another one for another style, base colour, light and dark, or for other `photos` behind the texts (`photoGround`). */
export function coloursKey(style: Style, seed: string, mode: Mode, photos = ''): string {
  if (!styleKeys.has(style)) styleKeys.set(style, textHash(JSON.stringify(style)));
  return textHash(`${styleKeys.get(style)!} ${seed} ${mode}${photos === '' ? '' : ` ${photos}`}`);
}

const same = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => a.size === b.size && [...a].every((key) => b.has(key));

/** What a shape of the theme draws anew by itself, beside own CSS that can draw a camera but does not: it would cut pieces off the picture of that. */
const BUT_CAMERAS: readonly string[] = KIND_STATES.map((name) => name.slice('kind-'.length)).filter((kind) => kind !== 'camera');

/**
 * What the tiles hear of it, with the kinds that fell back to the plain drawing on this device in these colours: the object
 * of before while nothing of it changed, so that nothing is drawn again for nothing. `shape`: what the theme cuts tiles to
 * and this page can show now; every kind of tile is then drawn from the inside, whatever own CSS there is.
 */
export function boxOf(css: OwnCss, found: InsideOutcomes, colours: string, before: BoxContext, calm: boolean, shape: ShapePick | null = null): BoxContext {
  // nothing is measured where nothing can be free: another text is then nothing new for a tile. Drawn sparingly, a plain
  // colour stands where glass was: what was found of one says nothing of the other. A shape stays as it is.
  const measured = css.version >= FREES_FROM || shape !== null;
  const cssKey = measured ? [css.key, calm && css.effects.dashboard !== '' ? 'calm' : '', shape === null ? '' : `shape-${textHash(JSON.stringify(shape))}`].filter(Boolean).join('-') : '';
  const free: FreePlaces = shape === null ? css.free : { ...css.free, tile: css.version >= FREES_FROM && css.free.tile !== 'all' && !css.free.tile.includes('camera') ? BUT_CAMERAS : 'all' };
  const fell = fellOf(found, cssKey, colours);
  const unchanged = calm === before.calm && css.version === before.version && cssKey === before.cssKey && css.house === before.house
    && JSON.stringify(free) === JSON.stringify(before.free) && same(fell, before.fell);
  return unchanged ? before : { ...before, free, version: css.version, cssKey, house: css.house, calm, fell };
}

/**
 * The sheets on a document, after the ones it has; created once, and filled again when the CSS changes. What goes on top
 * of the first two is only there when there is any, and steps aside for what takes its place when the device draws sparingly.
 */
export function ownCssSheets(document: Document): (css: OwnCss, calm: boolean) => void {
  const make = (): CSSStyleSheet | null => {
    try {
      return new CSSStyleSheet();
    } catch {
      return null;
    }
  };
  const [dashboard, rest, effects, plain] = [make(), make(), make(), make()];
  if (!dashboard || !rest || !effects || !plain || !('adoptedStyleSheets' in document)) return () => {};
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, dashboard, rest];
  const written = new Map<CSSStyleSheet, string>();
  const write = (sheet: CSSStyleSheet, text: string): void => {
    if (text === (written.get(sheet) ?? '')) return;
    sheet.replaceSync(text);
    written.set(sheet, text);
  };
  const together = (own: Sheets): string => [own.dashboard, own.rest].filter((text) => text !== '').join('\n');
  let top: CSSStyleSheet | null = null;
  return (css, calm) => {
    write(dashboard, css.dashboard);
    write(rest, css.rest);
    write(effects, together(css.effects));
    write(plain, together(css.plain));
    watchConditions([...written.values()]);
    const next = calm ? plain : effects;
    const wanted = (written.get(next) ?? '') === '' ? null : next;
    if (wanted === top) return;
    const others = document.adoptedStyleSheets.filter((sheet) => sheet !== top);
    if (wanted) others.splice(others.indexOf(rest) + 1 || others.length, 0, wanted);
    document.adoptedStyleSheets = others;
    top = wanted;
  };
}
