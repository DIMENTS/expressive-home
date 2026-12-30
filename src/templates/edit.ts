import { renameSlot, suggestSlotName } from '../value-text/fields';
import { slotNameProblem } from '../value-text/types';
import { insideOf, isBlock, isControl } from './block-rules';
import { readTemplate, type ReadTemplate } from './check';
import { faceFor } from './faces';
import { writeMarkup, type Markup, type MarkupNode, type MarkupProp, type TagNode } from './markup';
import type { TemplateProblem } from './problems';
import { BLOCK_KINDS, TEMPLATE_LIMITS, type BlockKind, type FaceSize, type ForKind, type TemplateKind, type TemplateSlot } from './types';

// What somebody does to a template while writing it. There is only its text: a block that is moved is a text that is written
// anew, so that the blocks and the text can never say something else.

/** Where a block stands: its face first, and then the place in every block it is in. Only the face: the face itself. */
export type BlockPath = readonly number[];
/** `to`: before what stands there now, or behind the last one. */
export type MoveTo = 'up' | 'down' | 'in' | 'out' | { to: BlockPath };
/**
 * `tree`: what stands in it, and while that cannot be read what stood in it the last time somebody saw that it could; null
 * before that. `changed`: it says something else than it began with.
 */
export interface TemplateDraft { id: string; text: string; read: ReadTemplate; tree: TagNode | null; canUndo: boolean; canRedo: boolean; changed: boolean }
/** What a new block begins with. */
export interface NewBlock { props?: Readonly<Record<string, string>>; text?: string }

/**
 * One template that is being written. What is done to its blocks does nothing while it is not `readable()`, for then nobody
 * knows what stands where; typing always goes on. What moves, adds or takes away answers with the block to choose after it,
 * or with null when it could not be done. One after the other with the same `group` are undone together, for what is typed.
 */
export interface TemplateEditor {
  draft(): TemplateDraft;
  readable(): boolean;
  subscribe(run: () => void): () => void;
  /** Another text. */
  type(text: string, group?: string): void;
  undo(): void;
  redo(): void;
  /** Writes it in the one way it is kept, which changes nothing of what it says and is no step to undo. */
  tidy(): void;
  /** This text of it is kept now: what differs from that is what is changed. All steps stay. */
  saved(text: string): void;
  /** Does what a problem says that makes it right. */
  mend(fix: NonNullable<TemplateProblem['fix']>): void;
  canMove(path: BlockPath, where: MoveTo): boolean;
  move(path: BlockPath, where: MoveTo): BlockPath | null;
  canAdd(at: BlockPath, kind: BlockKind): boolean;
  /** Adds a block as the last one in another, or beside that where it cannot be in it. */
  add(at: BlockPath, kind: BlockKind, how?: NewBlock): BlockPath | null;
  /** The next block comes in its place, or else the one it stood in. */
  remove(path: BlockPath): BlockPath | null;
  /** What a block or a face says; null takes it away, and what it cannot say is kept, as a mistake. */
  set(path: BlockPath, prop: string, value: string | null, group?: string): void;
  /** What belongs together, as one step. */
  setAll(path: BlockPath, props: Readonly<Record<string, string | null>>): void;
  setText(path: BlockPath, text: string, group?: string): void;
  rename(name: string, group?: string): void;
  kinds(kinds: readonly ForKind[]): void;
  css(text: string, group?: string): void;
  /**
   * A device it asks for: a new one, or the one at this place among them, which null takes away. What is not said stays as
   * it is, and a name it cannot have is not taken over. The blocks go along with a new name, unless the old one says
   * something else too: another device has it, or a value of the tile.
   */
  setSlot(at: number | null, to: Partial<Omit<TemplateSlot, 'at'>> | null, group?: string): void;
  /** A face of its own for a size, which begins as what is drawn there now. */
  addFace(size: FaceSize): BlockPath | null;
  removeFace(index: number): void;
}

const MOST_STEPS = 100;
const NOWHERE = { from: 0, to: 0 };

/** A tag that can be changed. */
interface Tag extends Omit<TagNode, 'props' | 'children'> { props: MarkupProp[]; children: Child[] }
type Child = Tag | Exclude<MarkupNode, TagNode>;

const copyOf = (node: TagNode): Tag => ({ ...node, props: [...node.props], children: node.children.map((child) => (child.type === 'tag' ? copyOf(child) : child)) });
const newTag = (tag: string, props: Readonly<Record<string, string>> = {}): Tag => {
  const made: Tag = { type: 'tag', tag, props: [], children: [], at: NOWHERE, head: NOWHERE };
  for (const [name, value] of Object.entries(props)) setProp(made, name, value);
  return made;
};

function setProp({ props }: Tag, name: string, value: string | null): void {
  const at = props.findIndex((prop) => prop.name === name);
  const now = props[at];
  if (value === null) { if (now) props.splice(at, 1); return; }
  if (now && value === (now.bare ? 'true' : now.value)) return;
  props.splice(now ? at : props.length, now ? 1 : 0, { name, value, at: NOWHERE, valueAt: NOWHERE });
}

function setWords(node: Tag, text: string): void {
  const at = node.children.findIndex(({ type }) => type === 'text');
  const rest = node.children.filter(({ type }) => type !== 'text');
  if (text !== '') rest.splice(at === -1 ? rest.length : at, 0, { type: 'text', text, at: NOWHERE });
  node.children = rest;
}

const tagsIn = (node: Tag, tag: string): Tag[] => node.children.filter((child): child is Tag => child.type === 'tag' && child.tag === tag);
/** What can be chosen in a tag: of the template its faces, and else its blocks. */
function blocksIn(node: Tag): Tag[] {
  if (node.tag === 'template') return tagsIn(node, 'face');
  const inside = insideOf(node.tag);
  return inside === 'blocks' || inside === 'one' ? node.children.filter((child): child is Tag => child.type === 'tag' && isBlock(child.tag)) : [];
}
/** What can be chosen in a tag as it was read, counted as a path counts it. */
export const blocksOf = (node: TagNode): readonly TagNode[] => blocksIn(node as Tag);
const deepIn = (node: Tag): Tag[] => [node, ...blocksIn(node).flatMap(deepIn)];
const heightOf = (node: Tag): number => 1 + Math.max(0, ...blocksIn(node).map(heightOf));

/** The tags from the template to the one at a path; null when there is none. */
function wayTo(root: Tag, path: BlockPath): Tag[] | null {
  const way = [root];
  for (const index of path) {
    const next = blocksIn(way.at(-1)!)[index];
    if (!next) return null;
    way.push(next);
  }
  return way;
}

/** What stands at a path in a template as it was read; null when there is nothing. */
export const blockAt = (root: TagNode, path: BlockPath): TagNode | null => wayTo(root as Tag, path)?.at(-1) ?? null;

function pathOf(node: Tag, from: Tag): BlockPath | null {
  if (node === from) return [];
  for (const [index, child] of blocksIn(from).entries()) {
    const path = pathOf(node, child);
    if (path) return [index, ...path];
  }
  return null;
}

/** What a face can have only so many of. */
const COUNTED: readonly { is: (kind: string) => boolean; most: number }[] = [
  { is: () => true, most: TEMPLATE_LIMITS.blocks }, { is: (kind) => isBlock(kind) && isControl(kind), most: TEMPLATE_LIMITS.controls },
  { is: (kind) => kind === 'chart', most: TEMPLATE_LIMITS.charts }, { is: (kind) => kind === 'image', most: TEMPLATE_LIMITS.images },
];

/** Whether a block can come in the last tag of a way: it holds blocks, has room, and nothing gets too deep or too much. */
function fits(way: readonly Tag[], node: Tag): boolean {
  const [, face, ...blocks] = way;
  const parent = way.at(-1);
  if (!face || !parent || way.includes(node)) return false;
  const inside = insideOf(parent.tag);
  const others = blocksIn(parent).filter((block) => block !== node);
  if (inside !== 'blocks' && !(inside === 'one' && others.length === 0)) return false;
  const added = deepIn(node).map(({ tag }) => tag);
  if (blocks.some(({ tag }) => insideOf(tag) === 'one') && added.some((kind) => isBlock(kind) && isControl(kind))) return false;
  if (blocks.length + heightOf(node) > TEMPLATE_LIMITS.depth) return false;
  const there = deepIn(face).slice(1);
  return there.includes(node) || COUNTED.every(({ is, most }) => {
    const more = added.filter(is).length;
    return more === 0 || there.filter(({ tag }) => is(tag)).length + more <= most;
  });
}

/** A place among the blocks of a tag, as they are counted without the one that comes there. */
interface Spot { parent: Tag; index: number }

function spotFor(root: Tag, path: BlockPath, where: MoveTo): Spot | null {
  const way = path.length > 1 ? wayTo(root, path) : null;
  if (!way) return null;
  const [parent, node] = way.slice(-2) as [Tag, Tag];
  const index = path.at(-1)!;
  if (where === 'up') return index > 0 ? { parent, index: index - 1 } : null;
  if (where === 'down') return index + 1 < blocksIn(parent).length ? { parent, index: index + 1 } : null;
  if (where === 'in') {
    const above = blocksIn(parent)[index - 1];
    return above && fits([...way.slice(0, -1), above], node) ? { parent: above, index: blocksIn(above).length } : null;
  }
  if (where === 'out') return path.length > 2 && fits(way.slice(0, -2), node) ? { parent: way.at(-3)!, index: path.at(-2)! + 1 } : null;
  const to = where.to.at(-1);
  const into = to === undefined ? null : wayTo(root, where.to.slice(0, -1));
  if (!into || to! < 0 || to! > blocksIn(into.at(-1)!).length) return null;
  if (into.at(-1) === parent) return { parent, index: to! > index ? to! - 1 : to! };
  return fits(into, node) ? { parent: into.at(-1)!, index: to! } : null;
}

/** The place in a tag where a block begins, with the comments that stand right before it. */
function startOf({ children }: Tag, node: Tag): number {
  let at = children.indexOf(node);
  while (children[at - 1]?.type === 'comment') at -= 1;
  return at;
}

function insert({ parent, index }: Spot, pieces: readonly Child[]): void {
  const blocks = blocksIn(parent);
  const next = blocks[index];
  const last = blocks.at(-1);
  parent.children.splice(next ? startOf(parent, next) : last ? parent.children.indexOf(last) + 1 : parent.children.length, 0, ...pieces);
}

/** Where a new block comes that somebody asks for while this one is chosen. */
function spotForNew(root: Tag, at: BlockPath, node: Tag): Spot | null {
  const way = wayTo(root, at);
  if (!way) return null;
  for (let deep = at.length; deep > 0; deep -= 1) {
    const into = way.slice(0, deep + 1);
    const parent = into.at(-1)!;
    if (fits(into, node)) return { parent, index: deep === at.length ? blocksIn(parent).length : at[deep]! + 1 };
  }
  return null;
}

const NO_CONTROLS: readonly BlockKind[] = [];
const ANY_CONTROL: readonly BlockKind[] = ['slider', 'dial', 'toggle', 'buttons'];
/** What there can be to set on a kind of tile; where the dashboard asks first that is only with buttons. */
const CONTROLS: Readonly<Record<TemplateKind, readonly BlockKind[]>> = {
  light: ANY_CONTROL, switch: ['toggle', 'buttons'], button: NO_CONTROLS, sensor: NO_CONTROLS, multi: NO_CONTROLS, tank: NO_CONTROLS,
  climate: ANY_CONTROL, cover: ANY_CONTROL, media: ANY_CONTROL, fan: ANY_CONTROL, humidity: ANY_CONTROL, generic: ANY_CONTROL,
  guard: ['buttons'], vacuum: ['toggle', 'buttons'], appliance: ['buttons'], mower: ['buttons'], flow: NO_CONTROLS,
  charger: ['slider', 'dial', 'buttons'], car: ['slider', 'dial', 'buttons'], cooking: ['slider', 'dial', 'buttons'], fridge: ['slider', 'dial'],
};

/** The blocks that can stand in a face or in a kind of block, of a template for these kinds of tile. */
export function blocksFor(kinds: readonly ForKind[], into: BlockKind | 'face'): readonly BlockKind[] {
  const inside = insideOf(into);
  if (inside !== 'blocks' && inside !== 'one') return [];
  const works = (kind: BlockKind): boolean => kinds.length === 0 || kinds.some((one) => one === 'any' || CONTROLS[one].includes(kind));
  return BLOCK_KINDS.filter((kind) => !isControl(kind) || (inside === 'blocks' && works(kind)));
}

/** What a name for a device stands in: a value by itself, a condition, and a text with values. */
function renameIn(node: Tag, from: string, to: string): void {
  const within = (begin: string, said: string): string => renameSlot(`${begin}${said}}`, from, to).slice(begin.length, -1);
  for (const { name, value } of [...node.props]) {
    if (name === 'of') setProp(node, name, within('{', value));
    if (name === 'when') setProp(node, name, within('{if ', value));
  }
  if (insideOf(node.tag) === 'text') node.children = node.children.map((child) => (child.type === 'text' ? { ...child, text: renameSlot(child.text, from, to) } : child));
  blocksIn(node).forEach((child) => renameIn(child, from, to));
}

const written = (markup: Markup): string => writeMarkup(markup);

/** A field to type in has only these ends of lines. */
const inField = (text: string): string => text.replace(/\r\n?/g, '\n');

export function createTemplateEditor(start: { id: string; text: string }): TemplateEditor {
  const { id } = start;
  /** The text that is kept somewhere, as far as this knows. */
  let first = inField(start.text);
  /** The same in the way it is kept. */
  let began: string | null = null;
  let steps = [first];
  let at = 0;
  /** What is typed on to in the same step. */
  let typing: string | null = null;
  let known: { text: string; read: ReadTemplate } | null = null;
  let draft: TemplateDraft | null = null;
  let seen: TagNode | null = null;
  const listeners = new Set<() => void>();

  const read = (): ReadTemplate => {
    const text = steps[at]!;
    if (known?.text !== text) known = { text, read: readTemplate(text) };
    return known.read;
  };
  const isChanged = (): boolean => {
    if (steps[at] === first) return false;
    began ??= written(readTemplate(first).markup);
    return written(read().markup) !== began;
  };
  const tell = (): void => {
    draft = null;
    for (const run of [...listeners]) run();
  };
  const commit = (text: string, group: string | null): void => {
    if (text === steps[at]) return;
    if (group !== null && group === typing) steps[at] = text;
    else {
      steps = [...steps.slice(0, at + 1), text].slice(-MOST_STEPS - 1);
      at = steps.length - 1;
    }
    typing = group;
    tell();
  };
  const goTo = (step: number): void => {
    if (step < 0 || step >= steps.length) return;
    at = step;
    typing = null;
    tell();
  };

  /** Its tags, or null while nobody knows what stands where. */
  const rootNow = (): TagNode | null => {
    const { root, problems } = read().markup;
    return problems.length === 0 ? root : null;
  };
  /** The same to change. */
  const tree = (): Tag | null => {
    const root = rootNow();
    return root && copyOf(root);
  };
  /** Does something to its tags; when that is null, or says nothing else than it did, there is no step. */
  const change = <T>(run: (root: Tag) => T | null, group?: string): T | null => {
    const root = tree();
    const done = root && run(root);
    if (root === null || done === null) return null;
    const { markup } = read();
    const text = written({ ...markup, root });
    if (text !== written(markup)) commit(text, group ?? null);
    return done;
  };
  const changeTag = (path: BlockPath, group: string | undefined, run: (node: Tag) => void): void => {
    change((root) => {
      const node = path.length > 0 ? wayTo(root, path)?.at(-1) : undefined;
      return node ? run(node) : null;
    }, group);
  };

  return {
    draft: () => (draft ??= { id, text: steps[at]!, read: read(), tree: seen = rootNow() ?? seen, canUndo: at > 0, canRedo: at < steps.length - 1, changed: isChanged() }),
    readable: () => rootNow() !== null,
    subscribe: (run) => { listeners.add(run); return () => { listeners.delete(run); }; },
    type: (text, group) => commit(inField(text), group ?? null),
    undo: () => goTo(at - 1),
    redo: () => goTo(at + 1),
    tidy: () => {
      const text = written(read().markup);
      typing = null;
      if (text === steps[at]) return;
      steps[at] = text;
      tell();
    },
    saved: (text) => {
      first = inField(text);
      began = null;
      typing = null;
      tell();
    },
    mend: ({ at: { from, to }, text }) => commit(steps[at]!.slice(0, from) + text + steps[at]!.slice(to), null),

    canMove: (path, where) => { const root = tree(); return root !== null && spotFor(root, path, where) !== null; },
    move: (path, where) => change((root) => {
      const spot = spotFor(root, path, where);
      const [parent, node] = (spot && wayTo(root, path)?.slice(-2)) ?? [];
      if (!spot || !parent || !node) return null;
      if (spot.parent !== parent || spot.index !== path.at(-1)) {
        const begin = startOf(parent, node);
        insert(spot, parent.children.splice(begin, parent.children.indexOf(node) + 1 - begin));
      }
      return pathOf(node, root);
    }),
    canAdd: (path, kind) => { const root = tree(); return root !== null && spotForNew(root, path, newTag(kind)) !== null; },
    add: (path, kind, { props, text } = {}) => change((root) => {
      const node = newTag(kind, props);
      if (text !== undefined && insideOf(kind) === 'text') setWords(node, text);
      const spot = spotForNew(root, path, node);
      if (!spot) return null;
      insert(spot, [node]);
      return pathOf(node, root);
    }),
    remove: (path) => change((root) => {
      const [parent, node] = (path.length > 1 && wayTo(root, path)?.slice(-2)) || [];
      if (!parent || !node) return null;
      parent.children.splice(parent.children.indexOf(node), 1);
      return blocksIn(parent).length > path.at(-1)! ? path : path.slice(0, -1);
    }),
    set: (path, prop, value, group) => changeTag(path, group, (node) => setProp(node, prop, value)),
    setAll: (path, props) => changeTag(path, undefined, (node) => { for (const [name, value] of Object.entries(props)) setProp(node, name, value); }),
    setText: (path, text, group) => changeTag(path, group, (node) => { if (insideOf(node.tag) === 'text') setWords(node, text); }),

    rename: (name, group) => { change((root) => setProp(root, 'name', name), group); },
    kinds: (kinds) => { change((root) => setProp(root, 'for', kinds.join(' '))); },
    css: (text, group) => {
      change((root) => {
        const [first, ...more] = tagsIn(root, 'css');
        root.children = root.children.filter((child) => !(more as Child[]).includes(child));
        if (text.trim() === '') { root.children = root.children.filter((child) => child !== first); return; }
        const node = first ?? newTag('css');
        // what would end it is written so that it says the same and does not
        setWords(node, text.replace(/<\/(?=css(?![\w-]))/g, '<\\/'));
        if (!first) root.children.push(node);
      }, group);
    },
    setSlot: (at, to, group) => {
      change((root) => {
        const all = tagsIn(root, 'slot');
        const slot = at === null ? null : all[at];
        if (slot === undefined || (slot === null && all.length >= TEMPLATE_LIMITS.slots)) return;
        if (to === null) { root.children = root.children.filter((child) => child !== slot); return; }
        const nameOf = (one: Tag): string => one.props.find((prop) => prop.name === 'name')?.value ?? '';
        const others = all.filter((one) => one !== slot).map(nameOf);
        const now = slot && nameOf(slot);
        const name = to.name !== undefined && slotNameProblem(to.name, others) === null ? to.name : now;
        if (name === null) return;
        const node = slot ?? newTag('slot');
        if (name !== now) setProp(node, 'name', name);
        if (to.label !== undefined) setProp(node, 'label', to.label);
        if (to.kinds) setProp(node, 'for', to.kinds.length === 0 || to.kinds.includes('any') ? null : to.kinds.join(' '));
        if (to.optional !== undefined) setProp(node, 'optional', to.optional ? 'true' : null);
        const last = all.at(-1);
        if (now === null) root.children.splice(last ? root.children.indexOf(last) + 1 : 0, 0, node);
        else if (name !== now && !others.includes(now) && [null, 'shape'].includes(slotNameProblem(now))) blocksIn(root).forEach((face) => renameIn(face, now, name));
      }, group);
    },
    addFace: (size) => change((root) => {
      const faces = blocksIn(root);
      const { draft: drawn } = read();
      const sizes = drawn?.faces.map((face) => face.sizes) ?? [];
      const own = sizes.findIndex((all) => all.includes(size));
      if (own !== -1 && sizes[own]!.length === 1) return [own];
      if (faces.length >= TEMPLATE_LIMITS.faces) return null;
      const like = drawn ? faceFor(drawn, size) : null;
      const from = faces[like ? drawn!.faces.indexOf(like) : 0];
      const face = from ? copyOf(from) : newTag('face');
      setProp(face, 'size', size);
      if (own !== -1) setProp(from!, 'size', sizes[own]!.filter((one) => one !== size).join(' '));
      root.children.splice(from ? root.children.indexOf(from) + 1 : root.children.length, 0, face);
      return pathOf(face, root);
    }),
    removeFace: (index) => {
      change((root) => {
        const faces = blocksIn(root);
        const face = faces.length > 1 ? faces[index] : undefined;
        if (face) root.children.splice(root.children.indexOf(face), 1);
      });
    },
  };
}

/** Lets the template ask for one more device, under a free name made of a word: that name, or null when it cannot ask for more. */
export function askDevice(editor: TemplateEditor, word: string): string | null {
  const { root } = editor.draft().read.markup;
  if (!root || !editor.readable()) return null;
  const taken = root.children.flatMap((child) => (child.type === 'tag' && child.tag === 'slot' ? child.props.find(({ name }) => name === 'name')?.value ?? '' : []));
  if (taken.length >= TEMPLATE_LIMITS.slots) return null;
  const name = suggestSlotName(word, taken);
  editor.setSlot(null, { name, label: word, kinds: [], optional: false });
  return name;
}
