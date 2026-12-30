import type { FoundFile } from '../../files/resolve';
import { lettersOf } from '../../theme/letters';
import { VALUE_LAYERS, type ThemeFile } from '../../theme/look';
import type { ShapePick } from '../../theme/picks';
import { shapeRoom, type ShapeName } from '../../theme/shapes';
import { styleOf, type Style } from '../../theme/styles';
import { applyTileShape } from '../apply-theme';
import { useIconSet } from '../icons/active';
import { ofOther } from '../model/tile-icon';
import { createOwnLetters } from '../own-letters';
import { ownShapeAddress, readRoom } from '../own-shape';
import type { FilesContext, StyleContext } from './context';

// What a theme chose of letters, icons and shapes, on this page: its set of icons, the letters of the house it names, and
// drawings of the house as shapes, which only cut something once their contents are here.

/** What tiles are cut to, with how words are written in there: what fits with one letter may not with another. */
type Cut = ShapePick & { letters: string };

export interface ShownPicks {
  /** For every tile: the same object for as long as nothing in it is another one, so that nothing is drawn again for nothing. */
  style: StyleContext;
  /** What tiles are cut to now, for `boxOf`; null leaves them as they are. */
  shape: ShapePick | null;
}

export interface StylePicks {
  /**
   * Puts the choices of the theme that is shown on the page, just before its values. Null is nothing of any theme: the safe
   * page, high contrast on this device, and a page that is not paired.
   */
  show(file: ThemeFile | null): ShownPicks;
  /** Takes everything off the page, for good. */
  stop(): void;
}

export interface StylePicksDeps {
  document: Document;
  /** Those of the page as they are now, which can come from somewhere else after a while. */
  files(): FilesContext | undefined;
  /** Something came in: the page asks for what tiles get now (`show`), and draws. */
  changed(): void;
}

type FilePick = Extract<ShapePick, { file: string }>;
type TileCut = NonNullable<StyleContext['shape']>;
/**
 * A drawing of the house as a shape. `id`: of the contents that are wanted now; `mask`: its address, also while newer contents
 * come; `cut`: what a tile gets of it, null when there is too little room in it; `asked`: contents are on their way; `at`: how
 * the files stood when they were last asked for.
 */
interface Drawing { pick: FilePick; id: string; mask: string | null; cut: TileCut | null; asked: boolean; at: number }

const PLAIN: StyleContext = Object.freeze({ iconFiles: Object.freeze({}), shape: null, ownLetters: false });
const NOTHING: StyleContext = Object.freeze({ ...PLAIN, plain: true });

const cuts = new Map<ShapeName, TileCut>();
/** An ordinary shape for the tiles: the same object each time. */
function cutOf(name: ShapeName): TileCut {
  const cut = cuts.get(name) ?? { name, room: shapeRoom(name), mask: null };
  cuts.set(name, cut);
  return cut;
}

/** What a theme chose, read once for as long as it is the same one. */
interface Read { picks: Style['picks']; names: readonly string[]; letters: string }
const read = new WeakMap<ThemeFile, Read>();
/** The values that make words wider, narrower or higher. */
const WORDS = /^(?:font|type|weight)-/;
function readOf(file: ThemeFile): Read {
  const known = read.get(file);
  if (known) return known;
  const { picks, system, values } = styleOf(file);
  const letters = [system, ...VALUE_LAYERS.map((layer) => values?.[layer] ?? {})].map((own) => Object.entries(own).filter(([name]) => WORDS.test(name)));
  const made = { picks, names: lettersOf(file), letters: JSON.stringify(letters) };
  read.set(file, made);
  return made;
}

export function createStylePicks({ document, files, changed }: StylePicksDeps): StylePicks {
  const root = document.documentElement;
  const letters = createOwnLetters(document, files);
  /** By what the theme says of each: with other room in it, it is another one. */
  const drawings = new Map<string, Drawing>();
  let from: FilesContext['source'] | undefined;
  let style = PLAIN;
  /** How words are written on the page, '' for as the app has it by itself; null while nothing was shown yet. */
  let written: string | null = null;
  let stopped = false;

  /**
   * All that fits words in their room listens to the browser loading letters. That says nothing of letters that it has
   * already, nor of one that is put on the page whole; the values of the theme are on the page by then.
   */
  const fitAgain = (): void => queueMicrotask(() => { document.fonts?.dispatchEvent(new Event('loadingdone')); });
  letters.onChange(() => {
    fitAgain();
    changed();
  });

  async function load(key: string, drawing: Drawing, file: FoundFile): Promise<void> {
    const { id } = file.info;
    const over = (): boolean => drawings.get(key) !== drawing || drawing.id !== id;
    const bytes = await file.bytes().catch(() => null);
    if (over()) return;
    if (!bytes) {
      // not here yet: once the files stand otherwise it can be asked for again
      drawing.asked = false;
      return;
    }
    const mask = ownShapeAddress(new TextDecoder().decode(bytes));
    // measured here: the theme can have been made with another drawing behind this name
    const room = await readRoom(mask, drawing.pick.room);
    if (over()) return;
    Object.assign(drawing, { mask, cut: room && { room, mask }, asked: false, at: Infinity } satisfies Partial<Drawing>);
    changed();
  }

  /** A drawing, as far as it is here; it is asked for when it is not. */
  function drawingOf(pick: FilePick): Drawing | null {
    const context = files();
    const file = context?.find(pick.file, 'icon');
    if (!context || !file) return null;
    const key = JSON.stringify(pick);
    const drawing = drawings.get(key) ?? { pick, id: '', mask: null, cut: null, asked: false, at: -1 };
    drawings.set(key, drawing);
    if (drawing.id !== file.info.id || (!drawing.asked && drawing.at < context.version())) {
      Object.assign(drawing, { id: file.info.id, asked: true, at: context.version() } satisfies Partial<Drawing>);
      void load(key, drawing, file);
    }
    return drawing;
  }
  const maskOf = (pick: ShapePick | null): string | null => (pick && 'file' in pick ? drawingOf(pick)?.mask ?? null : null);

  const otherOf = (pick: ShapePick | null): boolean => {
    const file = pick && 'file' in pick ? files()?.find(pick.file, 'icon') : null;
    return file ? ofOther(file.info) : false;
  };

  /** The object of before, and in another one the parts of before, for all that is the same. */
  function keep(next: StyleContext): StyleContext {
    const iconFiles = JSON.stringify(next.iconFiles) === JSON.stringify(style.iconFiles) ? style.iconFiles : next.iconFiles;
    const sameCuts = next.iconShape?.off === style.iconShape?.off && next.iconShape?.on === style.iconShape?.on
      && next.iconOther?.off === style.iconOther?.off && next.iconOther?.on === style.iconOther?.on;
    if (iconFiles !== style.iconFiles || !sameCuts || next.shape !== style.shape || next.ownLetters !== style.ownLetters || next.plain !== style.plain || next.iconChosen !== style.iconChosen) style = { ...next, iconFiles };
    return style;
  }

  function nothing(): ShownPicks {
    useIconSet(null);
    letters.want([]);
    drawings.clear();
    applyTileShape(root, null);
    return { style: keep(NOTHING), shape: null };
  }

  function write(own: string): void {
    if (written !== null && written !== own) fitAgain();
    written = own;
  }

  function show(file: ThemeFile | null): ShownPicks {
    // another page can be there by now
    if (stopped) return { style: keep(NOTHING), shape: null };
    if (file === null) {
      write('');
      return nothing();
    }
    const { picks: { icons, iconFiles, tileShape, iconShape }, names, letters: own } = readOf(file);
    useIconSet(icons);
    letters.want(names);
    write(own);
    // those of another house are other files, whatever they are called; what another theme has stays, for a dashboard that is opened again
    if (files()?.source !== from) drawings.clear();
    from = files()?.source;
    const shape = tileShape === null ? null : 'shape' in tileShape ? cutOf(tileShape.shape) : drawingOf(tileShape)?.cut ?? null;
    const [off, on] = [maskOf(iconShape.off), maskOf(iconShape.on)];
    const iconOther = { off: off !== null && otherOf(iconShape.off), on: on !== null && otherOf(iconShape.on) };
    applyTileShape(root, shape);
    // a letter of the house can be there or not, and be another one than its name stands for now, for as long as that is on its way
    const found = names.map((name) => [name, letters.shown(name)]);
    const cut: Cut | null = shape && { ...tileShape!, ...(shape.name ? {} : { room: shape.room }), letters: JSON.stringify([own, found]) };
    return { style: keep({ iconFiles, shape, ...(off === null && on === null ? {} : { iconShape: { off, on } }), ...(iconOther.off || iconOther.on ? { iconOther } : {}), ...(iconShape.off || iconShape.on ? { iconChosen: true } : {}), ownLetters: names.length > 0 }), shape: cut };
  }

  return {
    show,
    stop() {
      stopped = true;
      letters.stop();
      nothing();
    },
  };
}
