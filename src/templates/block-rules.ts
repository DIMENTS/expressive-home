import type { BlockKind, FaceSize } from './types';

// What a template is made of: for every tag what can stand in it and which properties it has. The check, the editor and
// what is offered while typing all read it here.

/** What can stand between the begin and the end of a tag: other tags, only one of them, a text with values, CSS, or nothing. */
export type Inside = 'blocks' | 'one' | 'text' | 'css' | 'nothing';

/**
 * What a property can say. `option`: one of these words; `sizes` and `kinds`: one or more, with spaces between; `yes`: yes or
 * no, where its name alone is a yes; `icon`: one of the dashboard; `file`: one of the house; `condition`: of a text with
 * values, without its braces; `value`: the name of one; `part`: a name for CSS; `words`: anything.
 */
export type PropRule =
  | { is: 'option'; options: readonly string[] }
  | { is: 'sizes' | 'kinds' | 'yes' | 'number' | 'icon' | 'file' | 'condition' | 'value' | 'part' | 'words' };
/** The properties of a tag by name, in the order they are written. */
export type PropRules = Readonly<Record<string, PropRule>>;

const oneOf = (...options: string[]): PropRule => ({ is: 'option', options });

export const FACE_SIZES: readonly FaceSize[] = ['small', 'wide', 'tall', 'large'];
export const YES_NO: readonly string[] = ['true', 'false'];

const SIZE = oneOf('s', 'm', 'l', 'xl');
/** What every block can have. */
export const EVERY_BLOCK: PropRules = {
  of: { is: 'value' }, size: SIZE, align: oneOf('start', 'center', 'end', 'stretch'),
  colour: oneOf('auto', 'primary', 'secondary', 'tertiary', 'surface', 'muted'), when: { is: 'condition' }, part: { is: 'part' },
};
const GAP = oneOf('none', 's', 'm', 'l');
const JUSTIFY = oneOf('start', 'center', 'end', 'between');
const RANGE: PropRules = { min: { is: 'number' }, max: { is: 'number' } };

interface TagRule { inside: Inside; props: PropRules }

const BLOCKS: Readonly<Record<BlockKind, TagRule>> = {
  stack: { inside: 'blocks', props: { gap: GAP, justify: JUSTIFY } },
  row: { inside: 'blocks', props: { gap: GAP, justify: JUSTIFY, wrap: { is: 'yes' } } },
  grid: { inside: 'blocks', props: { gap: GAP, columns: oneOf('2', '3', '4') } },
  layer: { inside: 'blocks', props: {} },
  spacer: { inside: 'nothing', props: {} },
  icon: { inside: 'nothing', props: { name: { is: 'icon' }, src: { is: 'file' } } },
  name: { inside: 'nothing', props: {} },
  state: { inside: 'nothing', props: {} },
  value: { inside: 'nothing', props: { unit: oneOf('normal', 'small', 'none'), places: oneOf('0', '1', '2', '3') } },
  text: { inside: 'text', props: { lines: oneOf('1', '2', '3') } },
  image: { inside: 'nothing', props: { src: { is: 'file' }, fit: oneOf('cover', 'contain'), ratio: oneOf('1:1', '4:3', '16:9', 'auto') } },
  chart: { inside: 'nothing', props: { range: oneOf('24h'), fill: { is: 'yes' } } },
  bar: { inside: 'nothing', props: RANGE },
  ring: { inside: 'one', props: RANGE },
  chip: { inside: 'text', props: { icon: { is: 'icon' } } },
  slider: { inside: 'nothing', props: {} },
  dial: { inside: 'one', props: {} },
  toggle: { inside: 'nothing', props: {} },
  buttons: { inside: 'nothing', props: {} },
};

const TAGS: Readonly<Record<string, TagRule>> = {
  template: { inside: 'blocks', props: { name: { is: 'words' }, for: { is: 'kinds' } } },
  face: { inside: 'blocks', props: { size: { is: 'sizes' } } },
  slot: { inside: 'nothing', props: { name: { is: 'words' }, label: { is: 'words' }, for: { is: 'kinds' }, optional: { is: 'yes' } } },
  css: { inside: 'css', props: {} },
};

/** What sets a value of the device. */
export const CONTROL_KINDS: readonly BlockKind[] = ['slider', 'dial', 'toggle', 'buttons'];

export const isBlock = (tag: string): tag is BlockKind => Object.hasOwn(BLOCKS, tag);
export const isControl = (kind: BlockKind): boolean => CONTROL_KINDS.includes(kind);

/** The properties of a kind of block, those of its own first. */
export const blockRules = (kind: BlockKind): PropRules => ({ ...BLOCKS[kind].props, ...EVERY_BLOCK });
/** The properties of any tag; null for one that there is not. */
export const propsOf = (tag: string): PropRules | null => (isBlock(tag) ? blockRules(tag) : Object.hasOwn(TAGS, tag) ? TAGS[tag]!.props : null);
/** Whether a property is one that only some kinds of block have. */
export const isOwnProp = (kind: BlockKind, name: string): boolean => Object.hasOwn(BLOCKS[kind].props, name);
/** What can stand in a tag; null for one that there is not. */
export const insideOf = (tag: string): Inside | null => (isBlock(tag) ? BLOCKS[tag].inside : Object.hasOwn(TAGS, tag) ? TAGS[tag]!.inside : null);
