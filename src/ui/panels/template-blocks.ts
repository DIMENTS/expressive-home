import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { classMap } from 'lit/directives/class-map.js';
import { repeat } from 'lit/directives/repeat.js';
import { t as dutch, type MessageKey, type Translate } from '../../i18n';
import { FACE_SIZES, insideOf, isBlock, isControl } from '../../templates/block-rules';
import { askDevice, blockAt, blocksFor, blocksOf, type BlockPath, type MoveTo, type TemplateEditor } from '../../templates/edit';
import type { TagNode } from '../../templates/markup';
import { sayProblem } from '../../templates/problems';
import { TEMPLATE_KINDS, TEMPLATE_LIMITS, type BlockKind, type FaceSize, type ForKind, type TemplateSlot } from '../../templates/types';
import type { Place } from '../../value-text/parse';
import type { ValueScope } from '../../value-text/scope';
import { slotNameProblem } from '../../value-text/types';
import type { UiContext } from '../app/context';
import { TILE_GRID_WIDE_MIN_PX } from '../breakpoints';
import type { IconName } from '../icons/icons';
import type { MhFloatMenu } from '../parts/float-menu';
import type { MenuGroup, MenuItem } from '../parts/menu';
import { sharedStyles } from '../parts/shared-styles';
import { pixels } from '../pixels';
import { attachBlockDrag, LEVEL_STEP, type Landing, type TreeLine } from './block-drag';
import { BLOCK_ICONS, deviceWord, fieldStyles, fileOf, NO_TILE, propOf, sayBlock, type ShownOn } from './block-props';
import { pickFile } from './pick-file';
import '../parts/button';
import '../parts/float-menu';
import '../parts/icon';
import '../parts/note';
import '../parts/switch';
import '../parts/text-field';

/** The blocks by what they are for, in the order they are offered. */
const GROUPS: readonly { title: MessageKey; kinds: readonly BlockKind[] }[] = [
  { title: 'template.group.layout', kinds: ['stack', 'row', 'grid', 'layer', 'spacer'] },
  { title: 'template.group.content', kinds: ['icon', 'name', 'state', 'value', 'text', 'image', 'chart', 'bar', 'ring', 'chip'] },
  { title: 'template.group.control', kinds: ['slider', 'dial', 'toggle', 'buttons'] },
];
/** What a face can have only so many of, and what is said of one too many. */
const COUNTED: readonly { is(kind: string): boolean; most: number; why: MessageKey }[] = [
  { is: (kind) => isBlock(kind) && isControl(kind), most: TEMPLATE_LIMITS.controls, why: 'template.problem.tooManyControls' },
  { is: (kind) => kind === 'chart', most: TEMPLATE_LIMITS.charts, why: 'template.problem.tooManyCharts' },
  { is: (kind) => kind === 'image', most: TEMPLATE_LIMITS.images, why: 'template.problem.tooManyImages' },
  { is: () => true, most: TEMPLATE_LIMITS.blocks, why: 'template.problem.tooManyBlocks' },
];
const MOVES: readonly { id: 'up' | 'down' | 'in' | 'out'; icon: IconName }[] = [
  { id: 'up', icon: 'arrow_upward' }, { id: 'down', icon: 'arrow_downward' }, { id: 'in', icon: 'format_indent_increase' }, { id: 'out', icon: 'format_indent_decrease' },
];
const KINDS: readonly ForKind[] = [...TEMPLATE_KINDS, 'any'];

const foldIcon = (open: boolean): IconName => (open ? 'keyboard_arrow_down' : 'chevron_right');

const keyOf = (path: BlockPath): string => path.join('.');
const pathOf = (key: string): BlockPath => key.split('.').map(Number);
const isIn = (path: BlockPath, inside: BlockPath): boolean => inside.length <= path.length && inside.every((step, at) => path[at] === step);
/** A path after something came (1) or went (-1) at a place: what stands there and behind it has another number. */
const shifted = (path: BlockPath, at: BlockPath, by: 1 | -1): BlockPath =>
  (path.length >= at.length && isIn(path, at.slice(0, -1)) && path[at.length - 1]! >= at.at(-1)! ? path.map((step, deep) => (deep === at.length - 1 ? step + by : step)) : path);

const wordsOf = (said: string | undefined): string[] => (said ?? '').split(/\s+/).filter(Boolean);
const kindsOf = (node: TagNode): ForKind[] => wordsOf(propOf(node, 'for')).filter((word): word is ForKind => (KINDS as readonly string[]).includes(word));
const sizesOf = (face: TagNode): FaceSize[] => { const words = wordsOf(propOf(face, 'size')); return FACE_SIZES.filter((size) => words.includes(size)); };
const slotsIn = (root: TagNode): TagNode[] => root.children.filter((child): child is TagNode => child.type === 'tag' && child.tag === 'slot');
const slotOf = (node: TagNode): Omit<TemplateSlot, 'at'> =>
  ({ name: propOf(node, 'name') ?? '', label: propOf(node, 'label') ?? '', kinds: kindsOf(node), optional: propOf(node, 'optional') === 'true' });
const deepIn = (node: TagNode): TagNode[] => blocksOf(node).flatMap((child) => [child, ...deepIn(child)]);
const holds = (node: TagNode): boolean => { const inside = insideOf(node.tag); return inside === 'blocks' || inside === 'one'; };

/** A block as it stands in the tree: `at` of `count` in the one around it. */
interface Row { path: BlockPath; node: TagNode; at: number; count: number; open: boolean | null }

/**
 * A template as blocks: a tree for every face, with what the chosen block says beside it, and under it what the template
 * is for and which devices it asks for. Everything can be done with the keyboard; a mouse and a finger can drag. It
 * changes the template through its model alone. While its text cannot be read the tree stays as it was and does nothing;
 * `show-text` { at } asks for the text, at that place.
 */
export class MhTemplateBlocks extends LitElement {
  static override properties = {
    editor: { attribute: false }, ctx: { attribute: false }, scope: { attribute: false }, device: { attribute: false },
    chosen: { state: true }, closed: { state: true }, said: { state: true }, dragged: { state: true }, landing: { state: true }, typed: { state: true }, refused: { state: true },
  };

  declare editor: TemplateEditor;
  declare ctx: UiContext;
  /** What a text with values knows on the tile it is shown on. */
  declare scope: ValueScope | null;
  declare device: ShownOn;
  private declare chosen: BlockPath;
  /** The faces and the blocks that are closed. */
  private declare closed: ReadonlySet<string>;
  /** What a screen reader hears of what was just done. */
  private declare said: string;
  private declare dragged: BlockPath | null;
  private declare landing: Landing | null;
  /** What stands in the fields of the devices that the template cannot have, by their number and what it is of. */
  private declare typed: Readonly<Record<string, string>>;
  /** A photo that was chosen for a new block of a face and cannot lie on a tile. */
  private declare refused: { face: number; name: string } | null;

  private stop: (() => void) | null = null;
  private stopDrag: (() => void) | null = null;
  private changing = false;
  /** Over everything: in a window that scrolls or moves it would be cut off. */
  private menu: MhFloatMenu | null = null;

  constructor() {
    super();
    this.scope = null;
    this.device = null;
    this.chosen = [];
    this.closed = new Set();
    this.said = '';
    this.dragged = null;
    this.landing = null;
    this.typed = {};
    this.refused = null;
  }

  static override styles = [sharedStyles, fieldStyles, css`
    :host { display: block; }
    .all { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-16); container-type: inline-size; }
    .all[inert] { opacity: var(--state-disabled-content); }
    .both { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-16); align-items: start; }
    @container (min-width: ${TILE_GRID_WIDE_MIN_PX}px) { .both { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); } }
    .faces { position: relative; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-8); }
    .face, .props, details { border-radius: var(--sheet-row-radius); background: var(--sheet-row-bg); }
    .face { display: grid; grid-template-columns: minmax(0, 1fr); padding: var(--space-6); }
    .props { padding: var(--space-16); --field-bg: var(--c-surface); --choice-bg: var(--c-surface); }
    button { all: unset; box-sizing: border-box; cursor: pointer; }
    button:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: calc(-1 * var(--focus-width)); }
    .head { display: flex; align-items: center; }
    .open {
      flex: 1; min-width: 0; display: flex; align-items: center; gap: var(--space-8); min-height: var(--target-min); padding: 0 var(--space-8); border-radius: var(--shape-lg);
      font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong); color: var(--c-on-surface-variant); --icon-size: var(--icon-m);
    }
    summary mh-icon { flex: none; }
    details[open] > summary .shut, details:not([open]) > summary .opened { display: none; }
    .open small, summary small { font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); font-weight: var(--weight-regular); }
    .row {
      display: flex; align-items: center; gap: var(--space-8); min-height: var(--target-min); padding-left: calc(var(--_deep) * var(--space-20)); border-radius: var(--shape-lg); cursor: pointer; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
      font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); --icon-size: var(--icon-m); --_deep: 0;
    }
    .row[aria-level="2"] { --_deep: 1; }
    .row[aria-level="3"] { --_deep: 2; }
    .row[aria-level="4"] { --_deep: 3; }
    .row[aria-level="5"] { --_deep: 4; }
    .row[aria-level="6"] { --_deep: 5; }
    .row:hover { background: color-mix(in srgb, currentColor var(--state-hover), transparent); }
    .row[aria-selected="true"] { background: var(--c-secondary-container); color: var(--c-on-secondary-container); }
    .row:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: calc(-1 * var(--focus-width)); }
    .row.dragged { opacity: var(--state-disabled-content); }
    .row mh-icon { flex: none; color: var(--c-on-surface-variant); }
    .row[aria-selected="true"] mh-icon { color: inherit; }
    .grip { flex: none; align-self: stretch; display: grid; place-items: center; padding: 0 var(--space-6); cursor: grab; touch-action: none; }
    .says { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .says b { font-weight: var(--weight-strong); }
    code { font-family: var(--share-code-font); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); }
    /* it has room of its own around it */
    .fold { flex: none; align-self: stretch; width: var(--target-min); margin-left: calc(-1 * var(--space-8)); display: grid; place-items: center; }
    .dots { flex: none; width: var(--target-min); height: var(--target-min); display: grid; place-items: center; border-radius: var(--shape-full); color: inherit; --icon-size: var(--icon-m); }
    .dots:hover, .open:hover { background: color-mix(in srgb, currentColor var(--state-hover), transparent); }
    .line { position: absolute; left: var(--_x); right: 0; top: var(--_y); height: var(--field-outline-width); margin-top: calc(var(--field-outline-width) / -2); border-radius: var(--shape-full); background: var(--c-primary); pointer-events: none; }
    .add {
      display: flex; align-items: center; justify-content: center; gap: var(--space-8); min-height: var(--add-slot-height); margin-top: var(--space-4); padding: var(--space-8) var(--space-16); border-radius: var(--shape-lg);
      border: var(--add-slot-border-width) dashed var(--add-slot-border); color: var(--add-slot-fg); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong); text-align: center; --icon-size: var(--icon-m);
    }
    .add:hover { background: color-mix(in srgb, currentColor var(--state-hover), transparent); }
    .add[aria-disabled="true"] { cursor: default; opacity: var(--state-disabled-content); }
    .faces > .add { margin-top: 0; }
    .face > mh-note { margin-top: var(--space-6); }
    summary {
      cursor: pointer; list-style: none; display: flex; align-items: center; gap: var(--space-8); min-height: var(--target-min); padding: var(--space-6) var(--space-14); border-radius: inherit;
      font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong); color: var(--c-on-surface-variant); --icon-size: var(--icon-m);
    }
    summary::-webkit-details-marker { display: none; }
    summary:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: calc(-1 * var(--focus-width)); }
    .more { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-12); padding: 0 var(--space-14) var(--space-14); --field-bg: var(--c-surface); }
    .checks { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(var(--style-card-min), 100%), 1fr)); column-gap: var(--space-12); }
    .check { display: flex; align-items: center; gap: var(--space-10); min-height: var(--target-min); border-radius: var(--shape-sm); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); --icon-size: var(--icon-l); }
    .check mh-icon { flex: none; color: var(--c-outline); }
    .check[aria-checked="true"] mh-icon { color: var(--c-primary); }
    .check[aria-disabled="true"] { cursor: default; opacity: var(--state-disabled-content); }
    .slot { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-10); padding-bottom: var(--space-12); border-bottom: var(--list-rule-width) solid var(--list-rule); }
    .away { justify-self: start; display: flex; align-items: center; gap: var(--space-8); min-height: var(--target-min); padding: 0 var(--space-12); border-radius: var(--shape-full); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong); color: var(--c-primary); --icon-size: var(--icon-m); }
    .broken { display: grid; justify-items: start; gap: var(--space-8); margin-bottom: var(--space-16); }
    .broken mh-note { justify-self: stretch; }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    this.menu = document.createElement('mh-float-menu');
    document.body.append(this.menu);
    this.stopDrag = attachBlockDrag(this.renderRoot as ShadowRoot, {
      lines: () => this.lines(),
      can: (path, to) => this.editor.canMove(path, { to }),
      preview: (path, landing) => { this.dragged = path; this.landing = landing; },
      drop: (path, to) => this.move(path, { to }),
    });
    this.follow();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stop?.();
    this.stopDrag?.();
    this.menu?.remove();
    this.stop = this.stopDrag = this.menu = null;
  }

  private follow(): void {
    this.stop?.();
    this.stop = this.editor?.subscribe(() => {
      if (!this.changing) this.typed = {};
      this.refused = null;
      this.requestUpdate();
    }) ?? null;
  }

  private get t(): Translate {
    return this.ctx?.t ?? dutch;
  }

  /** What stands in the template, or stood in it when it could still be read. */
  private get root(): TagNode | null {
    return this.editor?.draft().tree ?? null;
  }

  private get faces(): readonly TagNode[] {
    const { root } = this;
    return root ? blocksOf(root) : [];
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    const { root } = this;
    if (changed.has('editor')) {
      if (this.isConnected) this.follow();
      this.closed = new Set(this.faces.slice(1).map((_, at) => String(at + 1)));
      this.chosen = [0, 0];
      this.typed = {};
      this.refused = null;
    }
    // what is chosen can have gone
    while (this.chosen.length > 1 && !(root && blockAt(root, this.chosen))) this.chosen = this.chosen.slice(0, -1);
    if (this.chosen[0]! >= this.faces.length) this.chosen = [0];
  }

  // --- the tree ---------------------------------------------------------------------------------------------------------

  /** The blocks of a face that can be seen, from top to bottom. */
  private rowsIn(parent: TagNode, at: BlockPath): Row[] {
    const blocks = blocksOf(parent);
    return blocks.flatMap((node, index): Row[] => {
      const path = [...at, index];
      const inside = blocksOf(node).length > 0;
      const open = inside ? !this.closed.has(keyOf(path)) : null;
      return [{ path, node, at: index + 1, count: blocks.length, open }, ...(open ? this.rowsIn(node, path) : [])];
    });
  }

  private lines(): TreeLine[] {
    const { root } = this;
    if (!root) return [];
    return [...this.shadowRoot!.querySelectorAll<HTMLElement>('[data-path]')].flatMap((element) => {
      const path = pathOf(element.dataset['path']!);
      const node = blockAt(root, path);
      const { left, top, width, height } = element.getBoundingClientRect();
      return node ? [{ path, holds: path.length === 1 || holds(node), count: blocksOf(node).length, rect: { id: keyOf(path), left, top, width, height } }] : [];
    });
  }

  private say({ node }: Row): string {
    const { name, about } = sayBlock(node, this.t);
    return `${name} ${about}`.trim();
  }

  private async focusAt(path: BlockPath): Promise<void> {
    await this.updateComplete;
    const element = this.shadowRoot?.querySelector<HTMLElement>(`[data-path="${keyOf(path)}"]`);
    (element?.querySelector<HTMLElement>('.open') ?? element)?.focus();
  }

  private choose(path: BlockPath): void {
    this.chosen = path;
    void this.focusAt(path);
  }

  private fold(path: BlockPath, open: boolean): void {
    const closed = new Set(this.closed);
    if (open) closed.delete(keyOf(path));
    else closed.add(keyOf(path));
    this.closed = closed;
    // what cannot be seen is not chosen
    if (!open && this.chosen.length > path.length && isIn(this.chosen, path)) this.chosen = path;
  }

  /** What is closed stays closed when something goes from one place to another, comes or goes; where it comes is open. */
  private carry(from: BlockPath | null, to: BlockPath | null): void {
    const closed = [...this.closed].map(pathOf).flatMap((path): BlockPath[] => {
      if (from && isIn(path, from)) return to ? [[...to, ...path.slice(from.length)]] : [];
      const without = from ? shifted(path, from, -1) : path;
      return [to ? shifted(without, to, 1) : without];
    });
    this.closed = new Set(closed.filter((path) => !(to && path.length < to.length && isIn(to, path))).map(keyOf));
  }

  private onKey(event: KeyboardEvent, row: Row, rows: readonly Row[]): void {
    if (event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey) return;
    const { path, open } = row;
    const at = rows.indexOf(row);
    const to = (next: Row | undefined): void => { if (next) this.choose(next.path); };
    switch (event.key) {
      case 'ArrowDown': to(rows[at + 1]); break;
      case 'ArrowUp': to(rows[at - 1]); break;
      case 'Home': to(rows[0]); break;
      case 'End': to(rows.at(-1)); break;
      case 'ArrowRight': if (open === false) this.fold(path, true); else if (open) to(rows[at + 1]); break;
      case 'ArrowLeft': if (open) this.fold(path, false); else if (path.length > 2) this.choose(path.slice(0, -1)); break;
      case 'Enter': case ' ': this.choose(path); break;
      default: return;
    }
    event.preventDefault();
  }

  private onTap(event: Event, { path, open }: Row): void {
    const on = event.composedPath().filter((node): node is HTMLElement => node instanceof HTMLElement);
    if (on.some((node) => node.classList.contains('dots'))) return;
    if (open !== null && on.some((node) => node.classList.contains('fold'))) this.fold(path, !open);
    this.choose(path);
  }

  // --- changing ---------------------------------------------------------------------------------------------------------

  private change<T>(run: (editor: TemplateEditor) => T): T {
    this.changing = true;
    try { return run(this.editor); } finally { this.changing = false; }
  }

  private ask(anchor: HTMLElement, label: string, groups: MenuGroup[]): Promise<string | null> {
    const { menu, t } = this;
    if (!menu) return Promise.resolve(null);
    menu.t = t;
    return menu.ask(anchor, label, groups);
  }

  private move(from: BlockPath, where: MoveTo): void {
    const to = this.editor.move(from, where);
    if (!to) return;
    if (keyOf(to) !== keyOf(from)) this.carry(from, to);
    this.choose(to);
    const { root, t } = this;
    const node = root && blockAt(root, to);
    if (!node) return;
    const count = blocksOf(blockAt(root, to.slice(0, -1))!).length;
    const { name, about } = sayBlock(node, t);
    this.said = t('template.moved', { block: `${name} ${about}`.trim(), at: to.at(-1)! + 1, count });
  }

  private takeAway(path: BlockPath): void {
    const next = this.editor.remove(path);
    if (!next) return;
    this.carry(path, null);
    this.said = '';
    this.choose(next);
  }

  private async openMenu(event: Event, { path, node }: Row): Promise<void> {
    const { t, editor } = this;
    const items: MenuItem[] = MOVES.map(({ id, icon }) => {
      const can = editor.canMove(path, id);
      return { id, label: t(`template.${id}`), checked: null, icon, ...(can ? {} : { disabled: true, reason: t('template.cannotMove') }) };
    });
    const { name } = sayBlock(node, t);
    const done = await this.ask(event.currentTarget as HTMLElement, t('menu.section', { name }), [
      { kind: 'items', id: 'move', title: name, items }, { kind: 'items', id: 'away', title: '', items: [{ id: 'remove', label: t('template.removeBlock'), checked: null, icon: 'delete' }] },
    ]);
    if (done === 'remove') this.takeAway(path);
    else if (done !== null) this.move(path, done as 'up' | 'down' | 'in' | 'out');
  }

  /** Why a block cannot come in a face or in what is chosen in it; null when it can. */
  private whyNot(face: TagNode, at: BlockPath, kind: BlockKind): string | null {
    const { t, editor, ctx: { files } } = this;
    if (kind === 'image' && (!files || files.source.where === 'none')) return t('template.problem.address');
    if (editor.canAdd(at, kind)) return null;
    const there = deepIn(face);
    const over = COUNTED.find(({ is, most }) => is(kind) && there.filter(({ tag }) => is(tag)).length >= most);
    return over ? t(over.why, { max: over.most }) : t('template.cannotMove');
  }

  private async addBlock(event: Event, index: number): Promise<void> {
    const { t, root, faces } = this;
    const face = faces[index];
    if (!root || !face) return;
    const at = this.chosen[0] === index ? this.chosen : [index];
    const works = blocksFor(kindsOf(root), 'face');
    const groups = GROUPS.map(({ title, kinds }): MenuGroup => ({
      kind: 'items', id: title, title: t(title), items: kinds.filter((kind) => works.includes(kind)).map((kind) => {
        const reason = this.whyNot(face, at, kind);
        return { id: kind, label: t(`template.block.${kind}`), checked: null, icon: BLOCK_ICONS[kind], ...(reason === null ? {} : { disabled: true, reason }) };
      }),
    }));
    const kind = await this.ask(event.currentTarget as HTMLElement, t('template.addBlock'), groups.filter((group) => group.kind === 'items' && group.items.length > 0)) as BlockKind | null;
    if (kind === null) return;
    // a photo is nothing without which one
    this.refused = null;
    const src = kind === 'image' ? await pickFile(this, 'photo') : null;
    if (!this.isConnected || (kind === 'image' && src === null)) return;
    const file = src === null ? undefined : fileOf(this.ctx.files, src, 'photo');
    if (file?.noTile) { this.refused = { face: index, name: file.name }; return; }
    const path = this.editor.add(at, kind, src === null ? {} : { props: { src } });
    if (!path) return;
    this.carry(null, path);
    this.said = '';
    this.choose(path);
  }

  /** The sizes that have no face of their own yet. */
  private sizesLeft(): FaceSize[] {
    const own = this.faces.map(sizesOf).flatMap((sizes) => (sizes.length === 1 ? sizes : []));
    return this.faces.length < TEMPLATE_LIMITS.faces ? FACE_SIZES.filter((size) => !own.includes(size)) : [];
  }

  private async addFace(event: Event): Promise<void> {
    const { t } = this;
    const sizes = this.sizesLeft();
    const size = sizes.length === 1 ? sizes[0]! : await this.ask(event.currentTarget as HTMLElement, t('template.addFace', { sizes: this.either(sizes) }), [
      { kind: 'items', id: 'size', title: '', items: sizes.map((id) => ({ id, label: t(`template.size.${id}`), checked: null })) },
    ]) as FaceSize | null;
    const before = this.faces.length;
    const path = size && this.editor.addFace(size);
    if (!path) return;
    if (this.faces.length > before) this.carry(null, path);
    this.fold(path, true);
    this.choose(path);
  }

  private async openFaceMenu(event: Event, index: number, name: string): Promise<void> {
    const { t } = this;
    const last = this.faces.length < 2;
    const done = await this.ask(event.currentTarget as HTMLElement, t('menu.section', { name }), [{ kind: 'items', id: 'face', title: name, items: [
      { id: 'remove', label: t('template.removeFace'), checked: null, icon: 'delete', ...(last ? { disabled: true, reason: t('template.problem.noFace') } : {}) },
    ] }]);
    if (done !== 'remove') return;
    this.editor.removeFace(index);
    this.carry([index], null);
    this.choose([Math.min(index, this.faces.length - 1)]);
  }

  // --- drawing ----------------------------------------------------------------------------------------------------------

  private listed(words: readonly string[], type: 'conjunction' | 'disjunction'): string {
    return new Intl.ListFormat(this.t.locale, { type }).format(words);
  }

  private either(sizes: readonly FaceSize[]): string {
    return this.listed(sizes.map((size) => this.t(`template.size.${size}`)), 'disjunction');
  }

  private renderRow(row: Row, rows: readonly Row[], stop: string): TemplateResult {
    const { t } = this;
    const { path, node, at, count, open } = row;
    const key = keyOf(path);
    const { name, about, text } = sayBlock(node, t);
    const isChosen = key === keyOf(this.chosen);
    return html`<div class=${classMap({ row: true, dragged: this.dragged !== null && isIn(path, this.dragged) })} role="treeitem" data-path=${key} tabindex=${key === stop ? '0' : '-1'} aria-labelledby=${`says-${key}`}
        aria-level=${path.length - 1} aria-posinset=${at} aria-setsize=${count} aria-selected=${isChosen ? 'true' : 'false'} aria-expanded=${open === null ? nothing : open ? 'true' : 'false'}
        @click=${(event: Event) => this.onTap(event, row)} @keydown=${(event: KeyboardEvent) => this.onKey(event, row, rows)}>
      <span class="grip" data-grip aria-hidden="true"><mh-icon name="drag_indicator"></mh-icon></span>
      <mh-icon name=${BLOCK_ICONS[node.tag as BlockKind]}></mh-icon>
      <span class="says" id=${`says-${key}`}><b>${name}</b>${text === '' ? nothing : html` <code>${text}</code>`}${about === '' ? nothing : html` <span>${about}</span>`}</span>
      ${open === null ? nothing : html`<span class="fold" aria-hidden="true"><mh-icon name=${foldIcon(open)}></mh-icon></span>`}
      ${isChosen ? html`<button type="button" class="dots" aria-haspopup="menu" aria-label=${t('menu.section', { name })} @click=${(event: Event) => { void this.openMenu(event, row); }}><mh-icon name="more_vert"></mh-icon></button>` : nothing}
    </div>`;
  }

  private renderFace(face: TagNode, index: number): TemplateResult {
    const { t } = this;
    const sizes = this.listed(sizesOf(face).map((size) => t(`template.size.${size}`)), 'conjunction') || '…';
    const name = t('template.face', { sizes });
    const count = deepIn(face).length;
    const open = !this.closed.has(String(index));
    const rows = open ? this.rowsIn(face, [index]) : [];
    const stop = rows.some(({ path }) => keyOf(path) === keyOf(this.chosen)) ? keyOf(this.chosen) : rows[0] ? keyOf(rows[0].path) : '';
    return html`<div class="face">
      <div class="head" data-path=${index}>
        <button type="button" class="open" id=${`face-${index}`} aria-expanded=${open ? 'true' : 'false'} @click=${() => this.fold([index], !open)}><mh-icon name=${foldIcon(open)}></mh-icon>
          <span>${name}</span> <small>${count === 1 ? t('template.faceCount.one') : t('template.faceCount.many', { count })}</small></button>
        <button type="button" class="dots" aria-haspopup="menu" aria-label=${t('menu.section', { name })} @click=${(event: Event) => { void this.openFaceMenu(event, index, name); }}><mh-icon name="more_vert"></mh-icon></button>
      </div>
      ${rows.length === 0 ? nothing : html`<div role="tree" aria-label=${t('template.tree', { sizes })}>${repeat(rows, ({ path }) => keyOf(path), (row) => this.renderRow(row, rows, stop))}</div>`}
      ${open ? html`<button type="button" class="add" aria-haspopup="menu" aria-describedby=${`face-${index}`} @click=${(event: Event) => { void this.addBlock(event, index); }}><mh-icon name="add"></mh-icon>${t('template.addBlock')}</button>` : nothing}
      ${this.refused?.face === index ? html`<mh-note icon="warning" role="alert"><b>${this.refused.name}</b> ${t(NO_TILE.photo)}</mh-note>` : nothing}
    </div>`;
  }

  /** `need`: one of them at least has to stay. */
  private renderKinds(label: string, chosen: readonly ForKind[], need: boolean, choose: (kinds: ForKind[]) => void): TemplateResult {
    const { t } = this;
    const toggle = (kind: ForKind): void => {
      if (chosen.includes(kind)) choose(chosen.filter((one) => one !== kind));
      // any is all of them
      else choose(kind === 'any' ? ['any'] : [...chosen.filter((one) => one !== 'any'), kind]);
    };
    return html`<div class="checks" role="group" aria-label=${label}>${KINDS.map((kind) => {
      const on = chosen.includes(kind);
      const stays = need && on && chosen.length === 1;
      return html`<button type="button" class="check" role="checkbox" aria-checked=${on ? 'true' : 'false'} aria-disabled=${stays ? 'true' : nothing} @click=${() => { if (!stays) toggle(kind); }}>
        <mh-icon name=${on ? 'check_box' : 'check_box_outline_blank'} ?filled=${on}></mh-icon><span>${t(kind === 'any' ? 'templateKinds.any' : `css.kind.${kind}`)}</span></button>`;
    })}</div>`;
  }

  private renderFor(root: TagNode): TemplateResult {
    const { t } = this;
    const kinds = kindsOf(root);
    const named = this.listed(kinds.map((kind) => t(kind === 'any' ? 'templateKinds.any' : `css.kind.${kind}`)), 'conjunction');
    return html`<details><summary><mh-icon class="shut" name=${foldIcon(false)}></mh-icon><mh-icon class="opened" name=${foldIcon(true)}></mh-icon><span>${t('template.kinds')} <small>${named}</small></span></summary>
      <div class="more">${this.renderKinds(t('template.kinds'), kinds, true, (next) => this.editor.kinds(next))}</div></details>`;
  }

  private renderSlot(slot: TagNode, index: number, taken: readonly string[]): TemplateResult {
    const { t } = this;
    const now = slotOf(slot);
    const { name } = now;
    const set = (next: Partial<typeof now>, group?: string): void => this.change((editor) => editor.setSlot(index, next, group));
    const type = (what: 'name' | 'label', text: string): void => {
      this.typed = { ...this.typed, [`${index} ${what}`]: text };
      if (what === 'name' ? slotNameProblem(text, taken) === null : text.trim() !== '') set({ [what]: text }, `slot ${index} ${what}`);
    };
    const [typedName, typedLabel] = [this.typed[`${index} name`] ?? name, this.typed[`${index} label`] ?? now.label];
    const problem = slotNameProblem(typedName, taken);
    const unnamed = typedLabel.trim() === '';
    return html`<div class="slot" role="group" aria-label=${name}>
      <mh-text-field label=${t('template.slot.name')} .value=${typedName} state=${problem ? 'error' : 'idle'} help=${problem ? t(`valueSlots.error.${problem}`) : ''}
        @input=${(event: CustomEvent<{ value: string }>) => { event.stopPropagation(); type('name', event.detail.value); }}></mh-text-field>
      <mh-text-field label=${t('template.slot.label')} .value=${typedLabel} words maxlength=${TEMPLATE_LIMITS.slotLabel} state=${unnamed ? 'error' : 'idle'} help=${unnamed ? t('template.problem.slotLabel', { word: name }) : ''}
        @input=${(event: CustomEvent<{ value: string }>) => { event.stopPropagation(); type('label', event.detail.value); }}></mh-text-field>
      <div class="field"><span class="label" aria-hidden="true">${t('template.slot.kinds')}</span>${this.renderKinds(t('template.slot.kinds'), now.kinds.length === 0 ? ['any'] : now.kinds, false, (kinds) => set({ kinds }))}</div>
      <div class="switch"><span class="label" aria-hidden="true">${t('template.slot.optional')}</span><mh-switch label=${t('template.slot.optional')} .checked=${now.optional}
        @change=${(event: CustomEvent<{ checked: boolean }>) => { event.stopPropagation(); set({ optional: event.detail.checked }); }}></mh-switch></div>
      <button type="button" class="away" aria-label=${t('stores.removeLabel', { name })} @click=${() => { void this.removeSlot(index); }}><mh-icon name="delete"></mh-icon>${t('template.removeBlock')}</button>
    </div>`;
  }

  private async removeSlot(index: number): Promise<void> {
    this.editor.setSlot(index, null);
    await this.updateComplete;
    this.shadowRoot?.querySelector<HTMLElement>('.add-slot')?.focus();
  }

  private renderSlots(root: TagNode): TemplateResult {
    const { t } = this;
    const slots = slotsIn(root);
    const names = slots.map((slot) => propOf(slot, 'name') ?? '');
    const full = slots.length >= TEMPLATE_LIMITS.slots;
    return html`<details><summary><mh-icon class="shut" name=${foldIcon(false)}></mh-icon><mh-icon class="opened" name=${foldIcon(true)}></mh-icon><span>${t('template.slots')} <small>${slots.length === 0 ? nothing : slots.length}</small></span></summary>
      <div class="more">${slots.map((slot, index) => this.renderSlot(slot, index, names.filter((_, at) => at !== index)))}
        ${full ? html`<mh-note icon="info">${t('template.problem.tooManySlots', { max: TEMPLATE_LIMITS.slots })}</mh-note>` : nothing}
        <button type="button" class="add add-slot" aria-disabled=${full ? 'true' : nothing} @click=${() => { if (!full) askDevice(this.editor, deviceWord(t)); }}><mh-icon name="add"></mh-icon>${t('template.slot.add')}</button></div></details>`;
  }

  /** What is wrong with a text that cannot be read, with the way to it. */
  private renderBroken(): TemplateResult | typeof nothing {
    const { t, editor } = this;
    const [problem] = editor.draft().read.problems;
    if (editor.readable() || !problem) return nothing;
    const at: Place = problem.at;
    return html`<div class="broken" role="alert"><mh-note tone="error" icon="error">${t('template.line', { line: problem.line, text: sayProblem(problem, t) })}</mh-note>
      <mh-button variant="tonal" small icon="code" @click=${() => this.dispatchEvent(new CustomEvent('show-text', { detail: { at }, bubbles: true, composed: true }))}>${t('template.tab.text')}</mh-button></div>`;
  }

  protected override updated(): void {
    const { landing } = this;
    const line = this.shadowRoot!.querySelector<HTMLElement>('.line');
    if (!landing || !line) return;
    const around = this.shadowRoot!.querySelector('.faces')!.getBoundingClientRect();
    line.style.setProperty('--_x', pixels((landing.to.length - 2) * LEVEL_STEP));
    line.style.setProperty('--_y', pixels(landing.top - around.top));
  }

  override render() {
    const { t, root, editor, chosen } = this;
    if (!editor) return nothing;
    const left = root ? this.sizesLeft() : [];
    const node = root && chosen.length > 1 ? blockAt(root, chosen) : null;
    return html`${this.renderBroken()}
      ${root ? html`<div class="all" ?inert=${!editor.readable()}>
        <div class="both">
          <div class="faces">${this.faces.map((face, index) => this.renderFace(face, index))}
            ${left.length === 0 ? nothing : html`<button type="button" class="add add-face" aria-haspopup=${left.length > 1 ? 'menu' : nothing} @click=${(event: Event) => { void this.addFace(event); }}><mh-icon name="add"></mh-icon>${t('template.addFace', { sizes: this.either(left) })}</button>`}
            ${this.landing ? html`<div class="line"></div>` : nothing}</div>
          ${node ? html`<div class="props" role="region" aria-label=${t('template.chosen', { block: t(`template.block.${node.tag as BlockKind}`) })}>
            <mh-block-props .editor=${editor} .path=${chosen} .ctx=${this.ctx} .scope=${this.scope} .device=${this.device}></mh-block-props></div>` : nothing}
        </div>
        ${this.renderFor(root)}${this.renderSlots(root)}
      </div>` : nothing}
      <span class="unseen" role="status">${this.said}</span>`;
  }
}

if (!customElements.get('mh-template-blocks')) customElements.define('mh-template-blocks', MhTemplateBlocks);

declare global {
  interface HTMLElementTagNameMap { 'mh-template-blocks': MhTemplateBlocks }
}
