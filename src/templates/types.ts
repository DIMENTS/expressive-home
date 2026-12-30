import type { TileSpec } from '../dashboard/types';
import type { PackTemplate } from '../theme/package-file';
import type { Condition, Parsed, Place } from '../value-text/parse';
import type { Slots } from '../value-text/types';

/** The kinds of tile a template can draw: a camera and a widget draw themselves. */
export type TemplateKind = Exclude<TileSpec['kind'], 'camera' | 'widget'>;
/** What a template says it is for; `any`: every kind without one of its own. */
export type ForKind = TemplateKind | 'any';
/** Whether a template can draw it, for every kind there is: a new kind of tile does not build without an answer here. */
const DRAWN: Readonly<{ [K in TileSpec['kind']]: K extends TemplateKind ? true : false }> = {
  light: true, switch: true, button: true, sensor: true, multi: true, tank: true, climate: true, cover: true, media: true, guard: true, fan: true, vacuum: true, appliance: true,
  charger: true, car: true, mower: true, fridge: true, cooking: true, humidity: true, generic: true, flow: true, camera: false, widget: false,
};
export const TEMPLATE_KINDS: readonly TemplateKind[] = (Object.keys(DRAWN) as TileSpec['kind'][]).filter((kind): kind is TemplateKind => DRAWN[kind]);
/** Whether a tile drawn as this can have a template, or the plain tile in its place. */
export const canTemplate = (spec: TileSpec): boolean => (TEMPLATE_KINDS as readonly string[]).includes(spec.kind);

/** The size of a tile, which decides the face it gets. */
export type FaceSize = 'small' | 'wide' | 'tall' | 'large';
export type BlockKind = 'stack' | 'row' | 'grid' | 'layer' | 'spacer'
  | 'icon' | 'name' | 'state' | 'value' | 'text' | 'image' | 'chart' | 'bar' | 'ring' | 'chip'
  | 'slider' | 'dial' | 'toggle' | 'buttons';
export const BLOCK_KINDS: readonly BlockKind[] = [
  'stack', 'row', 'grid', 'layer', 'spacer',
  'icon', 'name', 'state', 'value', 'text', 'image', 'chart', 'bar', 'ring', 'chip',
  'slider', 'dial', 'toggle', 'buttons',
];
export type BlockSize = 's' | 'm' | 'l' | 'xl';
export type BlockRole = 'auto' | 'primary' | 'secondary' | 'tertiary' | 'surface' | 'muted';
/** A device a template asks for by name. */
export interface TemplateSlot { name: string; label: string; kinds: readonly ForKind[]; optional: boolean; at: Place }
/** `own`: the properties only this kind of block has, as written. */
export interface Block {
  kind: BlockKind; size?: BlockSize; align?: 'start' | 'center' | 'end' | 'stretch'; colour?: BlockRole;
  when?: string; part?: string; of?: string; own: Readonly<Record<string, string>>; text?: string;
  children: readonly Block[]; at: Place;
}
/** What is drawn in a tile of one of these sizes. */
export interface Face { sizes: readonly FaceSize[]; blocks: readonly Block[]; at: Place }
export interface Template { name: string; kinds: readonly ForKind[]; slots: readonly TemplateSlot[]; css: string; faces: readonly Face[] }

/**
 * The limits of templates. `templates` to `totalBytes`: of the house; `textBytes` to `slotLabel`: of one of them, its blocks
 * and controls per face; `shownCharts` and `shownImages`: of a dashboard as it is seen; `undone`: how many that were thrown
 * away can still come back as they were.
 */
export const TEMPLATE_LIMITS = {
  templates: 50, totalBytes: 512 * 1024, textBytes: 16 * 1024, name: 60, faces: 4, blocks: 40, depth: 6,
  controls: 3, charts: 2, images: 4, slots: 8, slotLabel: 60, shownCharts: 12, shownImages: 12, undone: 10,
} as const;

/** What a tile was given: a template or a widget by its id, or the plain tile. Absent is as the theme. */
export type TileTemplate = { use: string; slots?: Slots } | { use: false };
/** What a theme draws a kind of tile with: an id, or false for the plain tile. */
export type TemplateKinds = Partial<Record<ForKind, string | false>>;
/**
 * A template of the house. `rev`: the number of the library when its text changed last; `waiting`: it has not been allowed
 * yet; `consent`: the `rev` that was allowed.
 */
export interface TemplateEntry { id: string; text: string; from: 'house' | 'other'; rev: number; waiting?: true; consent?: number }
/** What a theme has of templates; `items` and `files`: what came along with it. */
export interface ThemeTemplates { kinds: TemplateKinds; items: readonly string[]; files: readonly string[] }
/** The templates of the house, and per theme what it draws with them; `paused`: none is drawn anywhere. */
export interface TemplatesDoc { revision: number; paused?: true; items: readonly TemplateEntry[]; themes: Readonly<Record<string, ThemeTemplates>> }
/** One change of the templates of the house; `pasted`: the text came from somebody else. */
export type TemplateOp =
  | { save: { id: string; text: string; pasted?: true } } | { remove: string } | { restore: { id: string; text: string } }
  | { consent: { id: string; rev: number } } | { revoke: string } | { resume: true }
  | { kinds: { theme: string; kinds: TemplateKinds } } | { dropPackage: string }
  /**
   * All that somebody else sent along with a theme, at once. `allow`: somebody at home said yes to these very texts; `look`:
   * the mark of the theme they go with (`lookMark`), as a next version of what is there waits for that.
   */
  | { takeIn: PackageParts & { allow: boolean; look?: string } }
  /** Puts back what `dropPackage` took, or what was there before a `takeIn`. */
  | { restorePackage: PackageParts };
/** What a theme brings along: its templates, what it draws each kind with, and the names of its files. */
export interface PackageParts { theme: string; items: readonly PackTemplate[]; kinds: TemplateKinds; files: readonly string[] }

/** A block with its texts and its condition read; `key`: its place in the tree, the same in every version it stays in. */
export interface PreparedBlock { block: Block; when: Condition | null; text: Parsed | null; key: string; children: readonly PreparedBlock[] }
/** One version of a template, read once for every tile that has it; `needs`: what it has to be drawn anew for besides its device. */
export interface PreparedTemplate {
  id: string; rev: number; template: Template; faces: ReadonlyMap<Face, readonly PreparedBlock[]>;
  needs: { slots: readonly string[]; net: boolean; clock: boolean };
}
/**
 * Why a tile is the plain one: nothing was chosen, or the plain tile was; the template is gone, has an error, waits for a
 * yes, or all of them are paused; the page is in safe mode or this device shows high contrast; it is for another kind of
 * tile, or misses a device it asks for; or this tile can never have one.
 */
export type TemplateWhy = 'none' | 'plain' | 'gone' | 'error' | 'waiting' | 'paused' | 'safe' | 'contrast' | 'kind' | 'slot' | 'cannot';
/** `by`: who chose it; `house`: it is of the house itself, not of somebody else. `name`: of the template, `label`: of the device that misses. */
export type ChosenTemplate =
  | { prepared: PreparedTemplate; slots: Slots; by: 'tile' | 'theme'; house: boolean }
  | { prepared: null; why: TemplateWhy; name?: string; label?: string };
