import { realStateOf } from '../controls/real-state';
import { assetName } from '../files/resolve';
import type { HistoryRef } from '../homey/client';
import type { Capability } from '../homey/types';
import { ICON_LIBRARY, isLibraryIcon } from '../ui/icons/library';
import { readWhen, type ReadWhen } from '../value-text/condition';
import { nearest } from '../value-text/errors';
import { NUMBER, parseValueText, type ParseError, type Parsed, type Place } from '../value-text/parse';
import type { ScopeName } from '../value-text/scope';
import { slotNameProblem } from '../value-text/types';
import { FACE_SIZES, insideOf, isBlock, isControl, isOwnProp, propsOf, YES_NO, type PropRule } from './block-rules';
import { offsetsOf, readMarkup, writeMarkup, type Markup, type MarkupNode, type MarkupProp, type TagNode, type TextNode } from './markup';
import { problemAt, type ProblemCode, type TemplateProblem } from './problems';
import { BLOCK_KINDS, TEMPLATE_KINDS, TEMPLATE_LIMITS, type Block, type BlockKind, type Face, type FaceSize, type ForKind, type Template, type TemplateSlot } from './types';
import {
  asksFirst, capOf, controlledOf, endsOf, goesWith, isEndless, isMain, isNumber, isOfTile, neededIn, numberOf, saysRealState, settableFor, spanOf, split, tellsLevel, valuesFor,
  type ControlKind, type OwnTile,
} from './values';

export { readWhen, type ReadWhen } from '../value-text/condition';

/** The condition and the text with values of a block, as they were read; null where it has none. */
export interface BlockTexts { when: ReadWhen | null; text: Parsed | null }
/**
 * A text read as a template. `template` is null with at least one error; `draft` is what could be read of it even then, for
 * what else there is to say while somebody writes it. `texts`: what was read of its blocks, so that nobody reads it again.
 */
export interface ReadTemplate { template: Template | null; draft: Template | null; texts: ReadonlyMap<Block, BlockTexts>; markup: Markup; problems: readonly TemplateProblem[] }

type Detail = Omit<TemplateProblem, 'code' | 'at' | 'line' | 'column'>;

/** So many problems are told at a time. */
const MOST_PROBLEMS = 50;
/** So many words are named of a longer list to choose from. */
const MOST_OPTIONS = 8;
const LONGEST_LIST = 12;

/** Where a place in what was read stands in the text it was read from; `pieces` are the texts it is made of, in their order. */
function placedIn(source: string, pieces: readonly (TextNode | MarkupProp)[], { from, to }: Place): Place {
  const offsets = pieces.flatMap((piece) => offsetsOf(source, piece));
  const last = pieces.at(-1);
  const end = last ? ('valueAt' in last ? last.valueAt.to : last.at.to) : 0;
  const start = offsets[from] ?? end;
  return { from: start, to: to > from ? (offsets[to - 1] ?? end - 1) + 1 : start };
}

const PART = /^[a-z][a-z0-9-]{0,23}$/;
const listed = (options: readonly string[]): string => (options.length > LONGEST_LIST ? [...options.slice(0, MOST_OPTIONS), '…'] : options).join(', ');
const ICONS: readonly string[] = ICON_LIBRARY.flatMap(({ icons }) => icons.map(({ name }) => name));

/** The words a property can be, where there is a list of them. */
function optionsOf(rule: PropRule): readonly string[] | null {
  switch (rule.is) {
    case 'option': return rule.options;
    case 'yes': return YES_NO;
    case 'icon': return ICONS;
    case 'number': return ['0', '1', '2', '…'];
    default: return null;
  }
}

/** Whether a property can say this; what is not one word, or is read by something else, is right here. */
export function canBe(rule: PropRule, value: string): boolean {
  switch (rule.is) {
    case 'icon': return isLibraryIcon(value);
    case 'number': return NUMBER.test(value.trim());
    case 'option': case 'yes': return optionsOf(rule)!.includes(value);
    case 'file': return assetName(value) !== null;
    case 'part': return PART.test(value);
    case 'sizes': return value.trim() !== '' && wordsOf(value).every((word) => (FACE_SIZES as readonly string[]).includes(word));
    case 'kinds': return wordsOf(value).every(isKind);
    case 'condition': return readWhen(value).ok;
    case 'value': case 'words': return true;
  }
}

const wordsOf = (value: string): string[] => value.split(/\s+/).filter(Boolean);
const KINDS: readonly string[] = [...TEMPLATE_KINDS, 'any'];
const isKind = (word: string): word is ForKind => KINDS.includes(word);
/** What a tile can be that draws itself. */
const NEVER: readonly string[] = ['camera', 'widget'];

/** What a face has so much of, and what is said when it has more. */
const COUNTED: readonly { kinds: readonly BlockKind[]; most: number; code: ProblemCode }[] = [
  { kinds: BLOCK_KINDS, most: TEMPLATE_LIMITS.blocks, code: 'tooManyBlocks' }, { kinds: BLOCK_KINDS.filter(isControl), most: TEMPLATE_LIMITS.controls, code: 'tooManyControls' },
  { kinds: ['chart'], most: TEMPLATE_LIMITS.charts, code: 'tooManyCharts' }, { kinds: ['image'], most: TEMPLATE_LIMITS.images, code: 'tooManyImages' },
];

/** Where a block stands: how deep, and in which dial or ring. */
interface Around { deep: number; round: BlockKind | null; count: Map<ProblemCode, number> }

/** Reads the tags of one text as a template, and says what is wrong with them. */
class Checker {
  private readonly text: string;
  /** Read only once the tags themselves are right: what stands where is not sure before that. */
  private readonly silent: boolean;
  readonly problems: TemplateProblem[] = [];
  readonly texts = new Map<Block, BlockTexts>();
  private readonly whens = new Map<MarkupProp, ReadWhen>();
  private readonly slots: TemplateSlot[] = [];
  private readonly sizes = new Set<FaceSize>();

  constructor(text: string, silent: boolean) {
    this.text = text;
    this.silent = silent;
  }

  /** Nothing more is told, so there is no need to look for the word that was meant either. */
  private get full(): boolean {
    return this.silent || this.problems.length >= MOST_PROBLEMS;
  }

  private wrong(code: ProblemCode, at: Place, detail: Partial<Detail> = {}): void {
    if (!this.full) this.problems.push(problemAt(this.text, code, at, detail));
  }

  private replace(at: Place, near: string | null): Partial<Detail> {
    return near === null ? {} : { fix: { at, text: near, how: 'replace' } };
  }

  template(root: TagNode): Template {
    const props = this.props(root);
    const name = props.get('name');
    const said = name?.value.trim() ?? '';
    if (said === '') this.wrong('nameEmpty', name?.at ?? root.head);
    else if ([...said].length > TEMPLATE_LIMITS.name) this.wrong('nameLong', name!.valueAt, { with: { max: TEMPLATE_LIMITS.name } });
    const kinds = this.kinds(props.get('for'));
    const asked = props.get('for');
    if (!asked || wordsOf(asked.value).length === 0) this.wrong('kindEmpty', asked?.at ?? root.head);

    const children = this.tagsIn(root);
    // a face can name a device that is only asked for behind it
    const slots = children.filter(({ tag }) => tag === 'slot');
    slots.forEach((node, at) => {
      if (at < TEMPLATE_LIMITS.slots) this.slot(node);
      else if (at === TEMPLATE_LIMITS.slots) this.wrong('tooManySlots', node.head, { with: { max: TEMPLATE_LIMITS.slots } });
    });
    const written = children.filter(({ tag }) => tag === 'face');
    if (written.length === 0) this.wrong('noFace', root.head);
    if (written.length > TEMPLATE_LIMITS.faces) this.wrong('tooManyFaces', written[TEMPLATE_LIMITS.faces]!.head, { with: { max: TEMPLATE_LIMITS.faces } });
    const faces = written.slice(0, TEMPLATE_LIMITS.faces).map((node) => this.face(node));
    for (const node of children) {
      if (node.tag === 'css') this.props(node);
      else if (node.tag !== 'slot' && node.tag !== 'face') this.misplaced(node, root, ['face', 'slot', 'css']);
    }
    // with one end of lines, so that it is known again after it was in a field to type in
    const css = children.flatMap((node) => (node.tag === 'css' ? node.children : [])).map((node) => (node.type === 'text' ? node.text : '')).join('\n').replace(/\r\n?/g, '\n');
    return { name: said, kinds, slots: this.slots, css, faces };
  }

  /** The tags in one, without its comments; what is said between them belongs in a text. */
  private tagsIn(node: TagNode): TagNode[] {
    return node.children.flatMap((child) => {
      if (child.type === 'text') this.wrong('strayText', child.at);
      return child.type === 'tag' ? [child] : [];
    });
  }

  /** A tag that cannot stand there, or that there is not at all. */
  private misplaced(node: TagNode, parent: TagNode, options: readonly string[]): void {
    if (this.full) return;
    const { tag, at, head } = node;
    if (propsOf(tag) !== null) { this.wrong('inside', head, { with: { block: parent.tag, word: tag } }); return; }
    const near = nearest(tag, options);
    const [from, to] = [head.from + 1, head.from + 1 + tag.length];
    // its end has the same name
    const fix = near === null ? {} : head.to === at.to ? this.replace({ from, to }, near)
      : this.replace(at, `<${near}${this.text.slice(to, at.to).replace(new RegExp(`</${tag}(\\s*>)$`), `</${near}$1`)}`);
    this.wrong('unknownBlock', head, { with: { word: tag, ...(near === null ? {} : { near }) }, ...fix });
  }

  /** The properties of a tag that say something it understands. */
  private props(node: TagNode): Map<string, MarkupProp> {
    const rules = propsOf(node.tag)!;
    const right = new Map<string, MarkupProp>();
    for (const prop of node.props) {
      const { name } = prop;
      const rule = Object.hasOwn(rules, name) ? rules[name]! : null;
      if (!rule) {
        if (this.full) continue;
        const near = nearest(name, Object.keys(rules).filter((one) => !node.props.some((other) => other.name === one)));
        const fits = near !== null && (prop.bare ? rules[near]!.is === 'yes' : canBe(rules[near]!, prop.value));
        this.wrong('unknownProp', prop.at, {
          with: { block: node.tag, word: name, ...(near === null ? {} : { near }) }, ...(fits ? this.replace({ from: prop.at.from, to: prop.at.from + name.length }, near) : {}),
        });
      } else if (this.fits(rule, prop)) right.set(name, rule.is === 'yes' && prop.bare ? { ...prop, value: 'true' } : prop);
    }
    return right;
  }

  /** Whether a property says something it can; what is wrong with it is said. */
  private fits(rule: PropRule, prop: MarkupProp): boolean {
    const { name, value, bare, valueAt } = prop;
    const at = bare ? prop.at : valueAt;
    // these say what is wrong with them where they are read
    if (rule.is === 'words' || rule.is === 'kinds' || rule.is === 'sizes') return true;
    if (rule.is === 'condition') return this.condition(prop);
    if ((rule.is === 'yes' && bare) || canBe(rule, value)) return true;
    if (rule.is === 'file') this.wrong('address', at);
    else if (rule.is === 'part') this.wrong('partName', at);
    else this.badOption(name, value, at, optionsOf(rule)!);
    return false;
  }

  private badOption(prop: string, word: string, at: Place, options: readonly string[]): void {
    const near = nearest(word, options);
    this.wrong('badOption', at, { with: { prop, word, options: listed(options), ...(near === null ? {} : { near }) }, ...this.replace(at, near) });
  }

  private condition(prop: MarkupProp): boolean {
    const read = readWhen(prop.value);
    this.whens.set(prop, read);
    if (!read.ok) this.unread(prop.value, read.error, [prop]);
    return read.ok;
  }

  private unread(text: string, error: ParseError, pieces: readonly (TextNode | MarkupProp)[]): void {
    this.wrong('value', placedIn(this.text, pieces, error.at), { value: { text, error } });
  }

  /** The words of a property that has more than one, each with its place. */
  private wordsIn(prop: MarkupProp | undefined): { word: string; at: Place }[] {
    if (!prop) return [];
    return [...prop.value.matchAll(/\S+/g)].slice(0, MOST_PROBLEMS).map((found) => ({ word: found[0], at: placedIn(this.text, [prop], { from: found.index, to: found.index + found[0].length }) }));
  }

  private kinds(prop: MarkupProp | undefined): ForKind[] {
    const kinds = new Set<ForKind>();
    for (const { word, at } of this.wordsIn(prop)) {
      if (isKind(word)) kinds.add(word);
      else if (NEVER.includes(word)) this.wrong('kindNever', at, { with: { word } });
      else this.wrong('kindUnknown', at, { with: { word }, ...this.replace(at, nearest(word, KINDS)) });
    }
    return [...kinds];
  }

  private slot(node: TagNode): void {
    const props = this.props(node);
    this.tagsIn(node).forEach((child) => this.misplaced(child, node, []));
    const [name, label] = [props.get('name'), props.get('label')];
    const word = name?.value ?? '';
    if (word === '') { this.wrong('needs', name?.at ?? node.head, { with: { block: 'slot', prop: 'name' } }); return; }
    const problem = slotNameProblem(word, this.slots.map((slot) => slot.name));
    if (problem) this.wrong(problem === 'taken' ? 'slotTwice' : 'slotName', name!.valueAt, { with: { word } });
    const said = label?.value.trim() ?? '';
    if (said === '') this.wrong('slotLabel', label?.at ?? node.head, { with: { word } });
    else if ([...said].length > TEMPLATE_LIMITS.slotLabel) this.wrong('nameLong', label!.valueAt, { with: { max: TEMPLATE_LIMITS.slotLabel } });
    const kinds = this.kinds(props.get('for'));
    if (problem === null) this.slots.push({ name: word, label: said, kinds: kinds.length > 0 ? kinds : ['any'], optional: props.get('optional')?.value === 'true', at: node.at });
  }

  private face(node: TagNode): Face {
    const prop = this.props(node).get('size');
    const words = this.wordsIn(prop);
    if (words.length === 0) this.wrong('needs', prop?.at ?? node.head, { with: { block: 'face', prop: 'size' } });
    const sizes: FaceSize[] = [];
    for (const { word, at } of words) {
      const size = FACE_SIZES.find((one) => one === word);
      if (!size) this.badOption('size', word, at, FACE_SIZES);
      else if (this.sizes.has(size)) this.wrong('faceTwice', at, { with: { size } });
      else { this.sizes.add(size); sizes.push(size); }
    }
    return { sizes, blocks: this.blocks(node, { deep: 1, round: null, count: new Map() }), at: node.at };
  }

  private blocks(parent: TagNode, around: Around): Block[] {
    const children = this.tagsIn(parent);
    if (insideOf(parent.tag) === 'one' && children.length > 1) this.wrong('oneInside', children[1]!.head, { with: { block: parent.tag } });
    return children.flatMap((node) => {
      if (!isBlock(node.tag) || insideOf(parent.tag) === 'nothing') { this.misplaced(node, parent, BLOCK_KINDS); return []; }
      return this.block(node, node.tag, around) ?? [];
    });
  }

  private block(node: TagNode, kind: BlockKind, { deep, round, count }: Around): Block | null {
    if (deep > TEMPLATE_LIMITS.depth) { this.wrong('tooDeep', node.head, { with: { max: TEMPLATE_LIMITS.depth } }); return null; }
    for (const { kinds, most, code } of COUNTED) {
      if (!kinds.includes(kind)) continue;
      const now = (count.get(code) ?? 0) + 1;
      count.set(code, now);
      if (now === most + 1) this.wrong(code, node.head, { with: { max: most } });
    }
    if (round && isControl(kind)) this.wrong('inside', node.head, { with: { block: round, word: kind } });

    const props = this.props(node);
    if (kind === 'image' && !node.props.some(({ name }) => name === 'src')) this.wrong('needs', node.head, { with: { block: kind, prop: 'src' } });
    const of = props.get('of');
    if (of && isControl(kind) && this.slots.some(({ name }) => of.value === name || of.value.startsWith(`${name}.`))) this.wrong('controlSlot', of.valueAt, { with: { word: of.value } });

    const said = insideOf(kind) === 'text' ? this.said(node) : null;
    const children = said === null ? this.blocks(node, { deep: deep + 1, round: insideOf(kind) === 'one' ? round ?? kind : round, count }) : [];
    const own = Object.fromEntries([...props].filter(([name]) => isOwnProp(kind, name)).map(([name, { value }]) => [name, value]));
    const one = (name: string): Record<string, string> => { const value = props.get(name)?.value; return value ? { [name]: value } : {}; };
    // each of these was found to be one of the words it can be
    const shared = { ...one('size'), ...one('align'), ...one('colour'), ...one('when'), ...one('part'), ...one('of') } as Partial<Block>;
    const block: Block = { kind, ...shared, own, ...(said === null ? {} : { text: said.text }), children, at: node.at };
    const when = props.get('when');
    this.texts.set(block, { when: (when && this.whens.get(when)) ?? null, text: said?.parsed ?? null });
    return block;
  }

  /** What a text says, with its values. */
  private said(node: TagNode): { text: string; parsed: Parsed } {
    const pieces = node.children.filter((child): child is TextNode => child.type === 'text');
    for (const child of node.children) if (child.type === 'tag') this.wrong('inside', child.head, { with: { block: node.tag, word: child.tag } });
    const text = pieces.map((piece) => piece.text).join('');
    const parsed = parseValueText(text);
    if (!parsed.ok) this.unread(text, parsed.error, pieces);
    return { text, parsed };
  }
}

const byPlace = (a: TemplateProblem, b: TemplateProblem): number => a.at.from - b.at.from || a.at.to - b.at.to;

/** Whether the tags of a text make a template that can be drawn, and what is wrong with it when they do not. */
export function checkTemplate(markup: Markup): ReadTemplate {
  const { text, root } = markup;
  const checker = new Checker(text, markup.problems.length > 0);
  const draft = root && checker.template(root);
  const bytes = new TextEncoder().encode(text).length;
  const tooBig = bytes > TEMPLATE_LIMITS.textBytes
    ? [problemAt(text, 'tooBig', { from: 0, to: 0 }, { with: { size: Math.ceil((bytes / 1024) * 10) / 10, max: TEMPLATE_LIMITS.textBytes / 1024 } })] : [];
  const problems = [...tooBig, ...[...markup.problems, ...checker.problems].sort(byPlace)].slice(0, MOST_PROBLEMS);
  return { template: problems.length > 0 ? null : draft, draft, texts: checker.texts, markup, problems };
}

/** Reads a text as a template and looks it over. Never throws. */
export const readTemplate = (text: string): ReadTemplate => checkTemplate(readMarkup(text));

/** The text of a template in the one way it is kept, with its comments unless they are not wanted. */
export const writeTemplate = ({ markup }: ReadTemplate, options: { comments?: boolean } = {}): string => writeMarkup(markup, options);

/**
 * A tile with everything a text on it can name. `history`: the values of which the hub keeps what they were, where that is
 * known; without it every number counts as one of those.
 */
export interface OnDevice extends OwnTile { names: readonly ScopeName[]; history?: readonly HistoryRef[] }

/** A block of the template with its tag, and what is said of it: every word once. */
interface Placed { block: Block; node: TagNode; said: Set<string> }

/** What is said of a device that is known by name to the text; the rest of it is its values. */
const ABOUT_DEVICE: readonly string[] = ['name', 'room', 'state'];

/** Looks over a template on one tile. */
class DeviceChecker {
  private readonly text: string;
  private readonly slots: readonly string[];
  private readonly on: OnDevice;
  readonly problems: TemplateProblem[] = [];

  constructor(text: string, slots: readonly string[], on: OnDevice) {
    this.text = text;
    this.slots = slots;
    this.on = on;
  }

  private warn({ said }: Placed, code: ProblemCode, at: Place, about: TemplateProblem['with'] | null, near: string | null = null): void {
    const key = `${code} ${about?.word ?? ''}`;
    if (said.has(key)) return;
    said.add(key);
    this.problems.push(problemAt(this.text, code, at, {
      level: 'warning', ...(about ? { with: { ...about, ...(near === null ? {} : { near }) } } : {}), ...(near === null ? {} : { fix: { at, text: near, how: 'replace' } }),
    }));
  }

  /** What is known under a name of this device or of one that was asked for; null as long as that is right, or not known. */
  private lacks(name: string, own?: readonly string[]): { device: string; near: string | null } | null {
    const { device, slots, names } = this.on;
    if (names.some((one) => one.name === name) || Object.hasOwn(device.capabilities, name)) return null;
    const { base, of } = split(name);
    if (!this.slots.includes(base)) return { device: device.name, near: nearest(name, own ?? names.flatMap((one) => (one.group === 'slot' ? [] : [one.name]))) };
    // there is nothing to say of a device that is still to be chosen, or that is gone
    const values = names.flatMap((one) => (one.name.startsWith(`${base}.`) ? [one.name.slice(base.length + 1)] : []));
    if (of === null || !Object.hasOwn(slots, base) || values.every((value) => ABOUT_DEVICE.includes(value))) return null;
    const near = nearest(of, values);
    return { device: names.find((one) => one.name === base)?.about ?? base, near: near && `${base}.${near}` };
  }

  private missing(placed: Placed, name: string, at: Place, own?: readonly string[]): boolean {
    const lacks = this.lacks(name, own);
    if (lacks) this.warn(placed, 'notOnDevice', at, { word: name, device: lacks.device }, lacks.near);
    return lacks !== null;
  }

  check(block: Block, node: TagNode, { when, text }: BlockTexts): void {
    const { on } = this;
    const { kind, of } = block;
    const placed: Placed = { block, node, said: new Set() };
    const real = realStateOf(on.spec, on.device);
    const says = (name: string): boolean => real !== null && saysRealState(name, real, on);
    const place = (prop: string): Place => node.props.find(({ name }) => name === prop)?.valueAt ?? node.head;

    const asked = when?.ok ? when.names : [];
    const prop = node.props.find(({ name }) => name === 'when');
    for (const { name, at } of asked) this.missing(placed, name, placedIn(this.text, [prop!], at));

    if (kind === 'text' || kind === 'chip') {
      if (!text?.ok) return;
      const pieces = node.children.filter((child): child is TextNode => child.type === 'text');
      for (const { name, at } of neededIn(text)) this.missing(placed, name, placedIn(this.text, pieces, at));
      if ([...text.names, ...asked].some(({ name }) => says(name))) this.warn(placed, 'realState', node.head, null);
    } else if (isControl(kind)) this.control(placed, kind as ControlKind, place('of'));
    else if (of !== undefined && this.missing(placed, of, place('of'))) return;
    else if (kind === 'state') {
      // the state is of a device as a whole, whichever value of it is named
      const base = of === undefined ? null : split(of).base;
      if (base === null || !this.slots.includes(base) ? real !== null : says(`${base}.state`)) this.warn(placed, 'realState', node.head, null);
    } else if (kind === 'value') {
      if (says(of ?? 'value')) this.warn(placed, 'realState', node.head, null);
      else if (of === undefined) this.missing(placed, 'value', node.head);
    } else if (kind === 'chart' || kind === 'bar' || kind === 'ring') this.number(placed, kind, place('of'), says);
  }

  /** Whether a name is of the device of the tile, and not of one it was given. */
  private isOwn(name: string): boolean {
    return isOfTile(name, this.on.device) || !this.slots.includes(split(name).base);
  }

  /** A block that draws a number. */
  private number(placed: Placed, kind: 'chart' | 'bar' | 'ring', at: Place, says: (name: string) => boolean): void {
    const { block: { of }, node } = placed;
    const { spec, device, slots, history } = this.on;
    const own = of === undefined || this.isOwn(of);
    const cap = !own ? null : isMain(of) ? numberOf(spec, device) : capOf(device, of);
    if (says(own ? cap?.id ?? of ?? 'value' : of!)) { this.warn(placed, 'realState', node.head, null); return; }
    const word = of ?? cap?.id ?? 'value';
    if (kind === 'chart') {
      const slot = own ? undefined : slots[split(of!).base];
      const [deviceId, capabilityId] = own ? [device.id, cap?.id] : [slot?.deviceId, split(of!).of ?? slot?.capabilityId];
      const kept = !history || (own ? false : capabilityId === undefined) || history.some((one) => one.deviceId === deviceId && one.capabilityId === capabilityId);
      if ((own && !(cap && isNumber(cap))) || !kept) this.warn(placed, 'noHistory', at, { word });
    } else if (own && !(cap && isNumber(cap))) this.other(placed, at, of, valuesFor(device, isNumber), () => this.warn(placed, 'needs', node.head, { block: kind, prop: 'of' }));
    // a tile that says how far it is does so in percent; any other number needs an end
    else if (own && !(isMain(of) && tellsLevel(spec, device)) && !endsOf(placed.block.own, spanOf(cap!))) {
      if (of === undefined) this.missing(placed, 'level', node.head);
      else this.warn(placed, 'needs', node.head, { block: kind, prop: 'max' });
    }
  }

  /** What sets a value: one that there is, that can be set and that is of its kind; never what asks first, but with buttons. */
  private control(placed: Placed, kind: ControlKind, at: Place): void {
    const { spec, device } = this.on;
    const { of } = placed.block;
    const settable = settableFor(kind, spec, device);
    if (of !== undefined && this.missing(placed, of, at, settable)) return;
    const cap: Capability | null = isMain(of) ? controlledOf(kind, spec, device) : capOf(device, of);
    const word = of ?? cap?.id ?? 'value';
    const cannot = (): void => this.warn(placed, 'notSettable', at, { word, device: device.name });
    if (cap && asksFirst(kind, device, cap)) this.warn(placed, 'guarded', at, { word });
    else if (!cap?.setable) cannot();
    else if (!goesWith(kind, cap, spec)) this.other(placed, at, of, settable, cannot);
    else if (isEndless(device, cap)) cannot();
  }

  /** Another value would do, of those that there are. */
  private other(placed: Placed, at: Place, of: string | undefined, options: readonly string[], none: () => void): void {
    if (of === undefined || options.length === 0) none();
    else this.warn(placed, 'badOption', at, { prop: 'of', word: of, options: listed(options) }, nearest(of, options));
  }
}

/**
 * What of a template this device cannot show, or leaves to the dashboard: a value it does not have, a control it does not
 * allow, its real state. It is only said. Also of a template with a mistake elsewhere, as far as that could be read.
 */
export function checkOn({ draft, texts, markup }: ReadTemplate, on: OnDevice): readonly TemplateProblem[] {
  if (!draft || !markup.root) return [];
  const checker = new DeviceChecker(markup.text, draft.slots.map(({ name }) => name), on);
  // a block was read from the tag at the same place
  const tags = new Map<Place, TagNode>();
  const walk = (node: TagNode): void => { tags.set(node.at, node); for (const child of node.children) if (child.type === 'tag') walk(child); };
  walk(markup.root);
  const check = (block: Block): void => { checker.check(block, tags.get(block.at)!, texts.get(block)!); block.children.forEach(check); };
  for (const { blocks } of draft.faces) blocks.forEach(check);
  return checker.problems.sort(byPlace).slice(0, MOST_PROBLEMS);
}
