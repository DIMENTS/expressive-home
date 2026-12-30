import { legibility, pairOf, type Pair } from '../theme/legible';
import type { Mode } from '../theme/types';
import type { Block, BlockRole, Template } from './types';

/** A colour of a template that does not stand out enough; `dial`: the line of one that is not turned that far. */
export interface HardToRead { what: BlockRole | 'dial'; on: boolean; mode: Mode; ratio: number }

/** What letters have to reach, and what is enough for a mark, such as an icon and a line. */
const LETTERS = 4.5;
const MARKS = 3;

/**
 * With what it is drawn, as the ends of the names of the pairs, and how much each has to stand out. `inside`: a block works the
 * colour out itself, so what CSS says for all blocks reaches it. A plain colour was worked out above those, and what can be set
 * lies over the face.
 */
interface Drawn { what: HardToRead['what']; end: string; min: number; inside: boolean }

/** Whether there is a photo in a block, however deep. */
const hasPhoto = ({ kind, children }: Block): boolean => kind === 'image' || children.some(hasPhoto);

/** Every colour these faces draw letters and marks with. What can be set has colours that every tile has, but for a dial. */
function drawnWith({ faces }: Pick<Template, 'faces'>): { drawn: readonly Drawn[]; onPhoto: boolean } {
  const drawn = new Map<string, Drawn>();
  let onPhoto = false;
  const add = (what: Drawn['what'], end: string, min: number, inside: boolean): void => {
    const key = `${what}${end} ${inside}`;
    drawn.set(key, { what, end, min: Math.max(min, drawn.get(key)?.min ?? 0), inside });
  };
  const visit = (block: Block, around: BlockRole, inRound: boolean): void => {
    const { kind, size, colour = 'auto', children } = block;
    // a block that says nothing of its colour has that of what it is in
    const role = colour === 'auto' ? around : colour;
    const coloured = role !== 'auto';
    const quiet = !coloured && size === 's' ? 'muted' : role;
    // what is a drawing is in the main colour then
    const drawnIn = coloured ? role : 'primary';
    switch (kind) {
      case 'name': case 'state': case 'text': add(quiet, '', LETTERS, coloured); break;
      case 'value': add(role, '', LETTERS, coloured); break;
      case 'chart': add(drawnIn, '', LETTERS, coloured); break;
      case 'chip': add(role, '-pill', LETTERS, coloured); break;
      // in a ring it lies on a disc: without a colour that of the icon of a plain tile
      case 'icon': if (!inRound) add(quiet, '', MARKS, coloured); else if (coloured) add(role, '-pill', MARKS, coloured); break;
      case 'bar': add(drawnIn, '', MARKS, coloured); break;
      case 'dial': add('dial', '', MARKS, false); add(colour, '', MARKS, false); break;
      case 'ring': add(colour, '', MARKS, true); break;
      case 'layer': onPhoto ||= children.some(hasPhoto); break;
      default:
    }
    for (const child of children) visit(child, role, kind === 'dial' || kind === 'ring');
  };
  for (const { blocks } of faces) for (const block of blocks) visit(block, 'auto', false);
  return { drawn: [...drawn.values()], onPhoto };
}

/** What CSS says for all blocks of a colour of theirs, by a name of its own: the look goes on saying what is above them. */
const inFace = (name: string): string => `--tpl${name.slice(1)}`;

/** The pair that a colour is measured with, on a tile that is on or off. `own`: what CSS says for all blocks. */
function pairFor({ what, end, min, inside }: Drawn, on: boolean, own: Readonly<Record<string, string>>): Pair {
  const pair = pairOf(what === 'dial' ? `dial-${on ? 'on' : 'off'}` : `block-${on ? 'on-' : ''}${what}${end}`)!;
  const nameOf = (name: string): string => (inside && name.startsWith('--block-') && Object.hasOwn(own, name) ? inFace(name) : name);
  return { ...pair, fg: nameOf(pair.fg), stack: pair.stack.map(nameOf), min };
}

const FOR_ALL = /^\[part~="tpl"\]\{([^{}]*)\}$/gm;
/** What gives blocks another colour, or lets less of it be seen. */
const PAINTS = /(?:^|[{;])(?:color|background(?:-color|-image)?|opacity|filter|backdrop-filter|mix-blend-mode|--[\w-]+):/m;

/** The colours that checked CSS says for all blocks at once; `paints`: it colours more than those, which nobody can measure. */
function saidBy(css: string): { own: Record<string, string>; paints: boolean } {
  const own: Record<string, string> = {};
  const rest = css.replace(FOR_ALL, (_, block: string) => `{${block.split(';').filter((declaration) => {
    const [, name, value] = /^(--[\w-]+):(.*)$/.exec(declaration) ?? [];
    if (name === undefined || value === undefined) return true;
    own[name] = value;
    return false;
  }).join(';')}}`);
  return { own, paints: PAINTS.test(rest) };
}

/**
 * Whether nobody can say how a template reads: its own CSS colours its blocks, or letters can lie on a photo. One that draws
 * nothing with a colour has nothing to read. `css`: its checked CSS.
 */
export function cannotMeasure(template: Pick<Template, 'faces'>, css: string): boolean {
  const { drawn, onPhoto } = drawnWith(template);
  return saidBy(css).paints || (onPhoto && drawn.length > 0);
}

/**
 * Which colours of a template are hard to read on its tile, off and on, by day and at night. Null when nobody can say: its
 * own CSS colours its blocks, letters can lie on a photo, or it draws nothing with a colour. `css`: its checked CSS.
 */
export function hardToRead(template: Pick<Template, 'faces'>, css: string, looks: Readonly<Record<Mode, Record<string, string>>>): readonly HardToRead[] | null {
  const { drawn, onPhoto } = drawnWith(template);
  const { own, paints } = saidBy(css);
  if (drawn.length === 0 || onPhoto || paints) return null;
  // what one of those names is what the CSS says of that, and only else what the look does
  const said = Object.fromEntries(Object.entries(own).map(([name, value]) => [
    inFace(name), value.replace(/var\((--[\w-]+)\)/g, (typed, other: string) => (Object.hasOwn(own, other) ? `var(${inFace(other)})` : typed)),
  ]));
  const hard = new Map<string, HardToRead>();
  for (const colour of drawn) for (const on of [false, true]) for (const mode of ['light', 'dark'] as const) {
    const { ok, ratio } = legibility({ ...looks[mode], ...said }, [pairFor(colour, on, own)])[0]!;
    if (!ok) hard.set([colour.what, on, mode, ratio].join(' '), { what: colour.what, on, mode, ratio });
  }
  return [...hard.values()];
}
