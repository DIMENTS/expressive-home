import type { FoundFile } from '../files/resolve';
import type { FileSource } from '../files/source';
import { ownFamily } from '../theme/letters';
import type { FilesContext } from './app/context';

// The fonts among the files of the house, on the page itself. They come there as contents and never by an address in CSS, so
// the policy of the page stays as strict as it is, and they show wherever the contents can be had.

type LetterState = 'loading' | 'ready' | 'broken' | 'missing';

export interface OwnLetters {
  /** Exactly these, by the name of their file: what is new is loaded, what is not among them goes off the page. */
  want(names: readonly string[]): void;
  /** Of what is wanted now. `broken`: it is there, and this page cannot load it. */
  state(name: string): LetterState;
  /** Of which contents its letters on the page are (`SeenFile.id`), null while there are none: those of before until newer ones are in. */
  shown(name: string): string | null;
  /** Hears when the state of one that is wanted is another one, or its contents are, without anybody asking for it. */
  onChange(run: () => void): () => void;
  /** Takes everything off the page, for good. */
  stop(): void;
}

/** No more than this are on the page: each of them stays in the memory of a wall tablet. */
export const MOST_LETTERS = 4;
/** One that knows every weight is as bold as asked; of any other the browser makes the bold itself. */
const ANY_WEIGHT: FontFaceDescriptors = { weight: '1 1000' };
/** No file can have this name on the page: those begin otherwise. */
const TRIAL = 'trial-letters';
/** What is drawn to see whether it is bolder, on a square of so many dots. */
const SAMPLE = [...'an0'];
const SQUARE = 32;

/** `id`: of the contents it is about now; `face`: what is on the page, also while newer contents come, and `of` which those are; `asked`: of the question that is out; `done`: these contents were tried. */
interface Letter { id: string; face: FontFace | null; of: string | null; asked: object | null; done: boolean }

/**
 * Whether the letters of a font that changes by degrees, which is loaded and not on the page, are bolder when that is asked.
 * Some only become wider or more slanted, and nothing but how they look says so. One letter that stays the same is enough: what
 * a font lacks is drawn from another one. Where nothing can be drawn it counts as one that does, as most of them do.
 */
function growsBolder(document: Document, face: FontFace): boolean {
  const pen = Object.assign(document.createElement('canvas'), { width: SQUARE, height: SQUARE }).getContext('2d', { willReadFrequently: true });
  if (!pen) return true;
  const drawn = (letter: string, weight: number): string => {
    pen.clearRect(0, 0, SQUARE, SQUARE);
    pen.font = `${weight} ${SQUARE / 2}px ${TRIAL}`;
    pen.fillText(letter, SQUARE / 4, SQUARE * 0.75);
    return pen.getImageData(0, 0, SQUARE, SQUARE).data.join();
  };
  // on the page and off it again in one go, under a name that nothing asks for, so that nothing is ever shown with it
  const { family } = face;
  face.family = TRIAL;
  document.fonts.add(face);
  try {
    return SAMPLE.every((letter) => drawn(letter, 400) !== drawn(letter, 700));
  } finally {
    document.fonts.delete(face);
    face.family = family;
  }
}

/** `files`: those of the page as they are now, which can come from somewhere else after a while. */
export function createOwnLetters(document: Document, files: () => FilesContext | undefined): OwnLetters {
  const listeners = new Set<() => void>();
  const letters = new Map<string, Letter>();
  let wanted: readonly string[] = [];
  /** How each that is wanted was when it was last told, or first asked for: once there is news, the files no longer say how it was. */
  let known = new Map<string, LetterState>();
  let heard: { source: FileSource; off(): void } | null = null;
  let stopped = false;

  const able = (): boolean => typeof FontFace === 'function';
  const tell = (): void => {
    known = new Map(wanted.map((name) => [name, state(name)]));
    for (const run of [...listeners]) run();
  };

  function listen(source: FileSource | undefined): void {
    if (heard?.source === source) return;
    heard?.off();
    heard = source ? { source, off: source.onChange(news) } : null;
  }

  async function load(name: string, letter: Letter, file: FoundFile): Promise<void> {
    const question = letter.asked = {};
    const over = (): boolean => letters.get(name) !== letter || letter.asked !== question;
    const bytes = await file.bytes().catch(() => null);
    if (over()) return;
    if (!bytes) {
      // not here yet: the files say when it can be asked for again
      letter.asked = null;
      return;
    }
    let face: FontFace | null = null;
    try {
      const [family, whole, { variable }] = [ownFamily(name), bytes as BufferSource, file.info];
      face = new FontFace(family, whole, variable ? ANY_WEIGHT : {});
      await face.load();
      if (variable && !growsBolder(document, face)) {
        face = new FontFace(family, whole);
        await face.load();
      }
    } catch {
      face = null;
    }
    if (over()) return;
    // the new one first, so that no text is without it
    if (face) document.fonts.add(face);
    if (letter.face) document.fonts.delete(letter.face);
    Object.assign(letter, { face, of: face && file.info.id, asked: null, done: true } satisfies Partial<Letter>);
    tell();
  }

  /** Brings the page in line with what is wanted and which files there are; `again`: what did not come can be asked for once more. */
  function follow(again: boolean): void {
    const context = files();
    const there = new Map<string, FoundFile>();
    for (const name of able() ? wanted : []) {
      const file = there.size < MOST_LETTERS ? context?.find(name, 'font') : null;
      if (file) there.set(name, file);
    }
    for (const [name, { face }] of [...letters]) {
      if (there.has(name)) continue;
      letters.delete(name);
      if (face) document.fonts.delete(face);
    }
    for (const [name, file] of there) {
      const had = letters.get(name);
      if (had?.id === file.info.id && (had.done || had.asked || !again)) continue;
      const letter = had ?? { id: '', face: null, of: null, asked: null, done: false };
      Object.assign(letter, { id: file.info.id, done: false } satisfies Partial<Letter>);
      letters.set(name, letter);
      void load(name, letter, file);
    }
    listen(wanted.length > 0 ? context?.source : undefined);
  }

  function news(): void {
    follow(true);
    if (wanted.some((name) => known.get(name) !== state(name))) tell();
  }

  function state(name: string): LetterState {
    const letter = letters.get(name);
    if (letter) return letter.face ? 'ready' : letter.done ? 'broken' : 'loading';
    const context = wanted.includes(name) ? files() : undefined;
    // there is such a font, and no room for it or no way to load it
    if (context?.find(name, 'font')) return 'broken';
    return context?.source.why() === 'wait' ? 'loading' : 'missing';
  }

  return {
    want(names) {
      if (stopped) return;
      wanted = [...new Set(names)];
      follow(false);
      known = new Map(wanted.map((name) => [name, known.get(name) ?? state(name)]));
    },
    state,
    shown: (name) => letters.get(name)?.of ?? null,
    onChange(run) {
      listeners.add(run);
      return () => { listeners.delete(run); };
    },
    stop() {
      stopped = true;
      listeners.clear();
      wanted = [];
      follow(false);
    },
  };
}
