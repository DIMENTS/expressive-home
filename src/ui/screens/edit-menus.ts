import { HOUSE_KINDS, type Section, type SectionSpan, type TileCols, type TileSpec } from '../../dashboard/types';
import { effectiveCols } from '../../layout/tiles';
import { LIMITS, type Column, type GridColumns } from '../../layout/types';
import type { MessageKey, Translate } from '../../i18n/index';
import type { WidgetSpan } from '../../widgets/widget-file';
import { sectionTitle, shownSectionIcon } from '../model/layout';
import type { NoPlan } from '../model/new-plan';
import type { MenuGroup, MenuItem } from '../parts/menu';
import { tileSizes } from '../tiles/registry';

/** Where a section or hero stands in its column or flowing grid, and its display options. */
export interface SectionPlace {
  column: Column;
  first: boolean;
  last: boolean;
  flow?: { columns: GridColumns; span?: SectionSpan };
  frame?: boolean;
  heading?: boolean;
  /** Collapsed to one row on the page. */
  folded?: boolean;
  /** The photo behind it: whether it has one, and how many of the other sections here have. Absent: this page has no files to choose from. */
  photo?: { own: boolean; others: number };
  /** Its floor plan: whether it has one, and otherwise why there is no room for one. Absent: it cannot have one, or none can be made here. */
  plan?: { own: boolean; no: NoPlan | null };
}

/** For a property that holds a place: only another place is a change, not the same one worked out again. */
export const placeChanged = (a: unknown, b: unknown): boolean => JSON.stringify(a) !== JSON.stringify(b);

/** What the menu of a section or hero asks for while editing; the dashboard does it. */
export type SectionAction =
  | 'rename' | 'show' | 'backdrop' | 'settings' | 'up' | 'down' | 'other' | 'remove' | 'make-plan' | 'remove-plan'
  | 'span:1' | 'span:2' | 'span:3' | 'span:full' | 'toggle-frame' | 'toggle-heading' | 'toggle-folded';

/** The photo behind a section: that lies in its frame, and only so many sections of a dashboard have one. */
function photoItem({ photo, frame }: SectionPlace, t: Translate): MenuItem[] {
  if (!photo) return [];
  const why = frame === false ? t('backdrop.needsFrame') : !photo.own && photo.others >= LIMITS.photoSections ? t('backdrop.full', { n: LIMITS.photoSections }) : null;
  return [{ id: 'backdrop', label: t('backdrop.menu'), checked: null, icon: 'wallpaper', ...(why === null ? {} : { disabled: true, reason: why }) }];
}

/** What a section can do with a floor plan while editing: get one, or lose the one it has. */
export function planItems({ plan }: SectionPlace, t: Translate): MenuItem[] {
  if (!plan) return [];
  if (plan.own) return [{ id: 'remove-plan', label: t('plan.remove'), checked: null, icon: 'delete' }];
  return [{ id: 'make-plan', label: t('plan.make'), checked: null, icon: 'map', ...(plan.no === null ? {} : { disabled: true, reason: t(plan.no) }) }];
}

/** The group "Indeling" of the menu of a section, or of the hero. */
export function layoutGroup(kind: 'section' | 'hero', place: SectionPlace, t: Translate): MenuGroup {
  const hero = kind === 'hero';
  const flow = place.flow !== undefined;
  const move: MenuItem[] = flow
    ? [
      { id: 'up', label: t('edit.section.earlier'), checked: null, icon: 'arrow_back', disabled: place.first },
      { id: 'down', label: t('edit.section.later'), checked: null, icon: 'arrow_forward', disabled: place.last },
    ]
    : [
      { id: 'up', label: t('edit.section.up'), checked: null, icon: 'arrow_upward', disabled: place.first },
      { id: 'down', label: t('edit.section.down'), checked: null, icon: 'arrow_downward', disabled: place.last },
      { id: 'other', label: t('edit.section.otherColumn'), checked: null, icon: place.column === 'left' ? 'arrow_forward' : 'arrow_back' },
    ];
  return {
    kind: 'items', id: 'layout', title: t('edit.group.layout'), items: [
      ...(hero ? [{ id: 'settings', label: t('edit.hero.settings'), checked: null, icon: 'tune' as const }] : [
        { id: 'rename', label: t('edit.section.rename'), checked: null, icon: 'edit' as const },
        { id: 'show', label: t('edit.section.show'), checked: null, icon: 'visibility' as const },
        ...photoItem(place, t),
      ]),
      ...move,
      { id: 'remove', label: t(hero ? 'edit.hero.remove' : 'edit.section.remove'), checked: null, icon: 'delete' },
    ],
  };
}

/** All layout, span and display groups for a section or hero menu while editing. */
export function sectionMenuGroups(kind: 'section' | 'hero', place: SectionPlace, t: Translate): MenuGroup[] {
  const groups: MenuGroup[] = [layoutGroup(kind, place, t)];
  if (place.flow && place.flow.columns > 1) {
    const active: SectionSpan = place.flow.span ?? 1;
    const items: MenuItem[] = [{ id: 'span:1', label: t('edit.section.span1'), checked: active === 1 }];
    if (place.flow.columns >= 3) items.push({ id: 'span:2', label: t('edit.section.span2'), checked: active === 2 });
    if (place.flow.columns >= 4) items.push({ id: 'span:3', label: t('edit.section.span3'), checked: active === 3 });
    items.push({ id: 'span:full', label: t('edit.section.spanFull'), checked: active === 'full' });
    groups.push({ kind: 'items', id: 'span', title: t('edit.section.width'), items });
  }
  if (kind === 'section' && (place.frame !== undefined || place.heading !== undefined)) {
    // the row a collapsed section is, is its heading; what was chosen for that comes back with the rest of it
    const always = place.folded ? { checked: true, disabled: true, reason: t('edit.section.headingAlways') } : { checked: place.heading !== false };
    groups.push({
      kind: 'checks', id: 'display', title: t('edit.section.display'), items: [
        { id: 'toggle-frame', label: t('edit.section.frame'), checked: place.frame !== false },
        { id: 'toggle-heading', label: t('edit.section.heading'), ...always },
        ...(place.folded === undefined ? [] : [{ id: 'toggle-folded', label: t('edit.section.folded'), checked: place.folded }]),
      ],
    });
  }
  return groups;
}

/** What the two sizes of a kind of tile are called: what comes with the wide one. */
export function sizeLabels(kind: TileSpec['kind']): readonly [single: MessageKey, wide: MessageKey] {
  if (kind === 'light') return ['edit.tile.singleLight', 'edit.tile.wideLight'];
  return HOUSE_KINDS.some((house) => house === kind) ? ['edit.tile.singleHouse', 'edit.tile.wideHouse'] : ['edit.tile.single', 'edit.tile.wide'];
}

/**
 * The menu of a tile: its name, settings and width (a flow: when it is shown and its width), its place, and removing it.
 * With `span`, what an own widget says of its sizes, the widths it cannot have are off.
 */
export function tileMenuGroups(spec: TileSpec, name: string, place: { index: number; count: number }, t: Translate, span?: WidgetSpan): MenuGroup[] {
  const flow = spec.kind === 'flow';
  const [single, wide] = sizeLabels(spec.kind);
  const sizes = tileSizes(spec.kind);
  const cols = effectiveCols(spec.kind, spec.size, spec.cols);
  const width = (id: string, label: MessageKey, n: TileCols): MenuItem => ({
    id, label: t(label), checked: cols === n,
    ...(span && (n < span.cols[0] || n > span.cols[1]) ? { disabled: true, reason: t('ownWidgets.noSize') } : { disabled: !sizes.includes(n === 1 ? 'single' : 'wide') }),
  });
  const top: MenuGroup[] = flow
    ? [
      { kind: 'items', id: 'tile', title: name, items: [{ id: 'show', label: t('edit.tile.show'), checked: null, icon: 'visibility' }] },
      {
        kind: 'items', id: 'size', title: t('edit.tile.width'), items: [
          { id: 'cols:auto', label: t('edit.tile.colsAuto'), checked: spec.cols === undefined },
          { id: 'cols:1', label: t('edit.tile.cols1'), checked: spec.cols === 1 },
          { id: 'cols:2', label: t('edit.tile.cols2'), checked: spec.cols === 2 },
          { id: 'cols:3', label: t('edit.tile.cols3'), checked: spec.cols === 3 },
          { id: 'cols:4', label: t('edit.tile.cols4'), checked: spec.cols === 4 },
        ],
      },
    ]
    : [
      { kind: 'items', id: 'tile', title: name, items: [{ id: 'settings', label: t('edit.tile.settings'), checked: null, icon: 'tune' }] },
      {
        kind: 'items', id: 'size', title: t('edit.tile.size'),
        items: [width('single', single, 1), width('wide', wide, 2), width('cols:3', 'edit.tile.cols3', 3), width('cols:4', 'edit.tile.cols4', 4)],
      },
    ];
  return [
    ...top,
    {
      kind: 'items', id: 'move', title: '', items: [
        { id: 'forward', label: t('edit.tile.forward'), checked: null, icon: 'arrow_back', disabled: place.index <= 0 },
        { id: 'back', label: t('edit.tile.back'), checked: null, icon: 'arrow_forward', disabled: place.index >= place.count - 1 },
        { id: 'to', label: t('edit.tile.moveTo'), checked: null, icon: 'drive_file_move' },
      ],
    },
    removeGroup('', t),
  ];
}

const removeGroup = (title: string, t: Translate): MenuGroup => ({ kind: 'items', id: 'remove', title, items: [{ id: 'remove', label: t('edit.tile.remove'), checked: null, icon: 'delete' }] });

/** The menu of a point on a floor plan whose device or flow is gone from the house: by the name it had, and only to take it away. */
export const goneMenuGroups = (name: string, t: Translate): MenuGroup[] => [removeGroup(name, t)];

/** The second stand of the menu of a tile: the sections it can go to, the current one ticked. */
export function moveToGroups(sections: Section[], currentId: string, name: string, t: Translate): MenuGroup[] {
  return [
    { kind: 'items', id: 'back', title: '', items: [{ id: 'back', label: t('edit.tile.moveBack'), checked: null, icon: 'arrow_back' }] },
    {
      kind: 'items', id: 'section', title: t('edit.tile.moveTitle', { name }),
      items: sections.map((section) => ({ id: section.id, label: sectionTitle(section, t), icon: shownSectionIcon(section), checked: section.id === currentId })),
    },
  ];
}

/** What the menu of a dashboard asks for; the app does it. */
export type BoardAction = 'rename' | 'greeting' | 'layout' | 'look' | 'up' | 'down' | 'bar' | 'remove' | 'reset';

/** The menu of a dashboard for a small panel: it has no greeting, no other layout and no place in the bar. */
export const panelMenuGroups = (name: string, t: Translate): MenuGroup[] => [
  { kind: 'items', id: 'board', title: name, items: [{ id: 'rename', label: t('board.menu.rename'), checked: null, icon: 'edit' }, { id: 'look', label: t('board.menu.look'), checked: null, icon: 'palette' }] },
  { kind: 'items', id: 'remove', title: '', items: [{ id: 'remove', label: t('board.menu.remove'), checked: null, icon: 'delete' }] },
];

/**
 * The menu of a dashboard in the edit bar: name and icon, its greeting, its layout, its look, its place in the rail, whether it stands
 * there at all, and removing it. The Overzicht always stays, also in the bar; it can go back to automatic, unless it still is.
 */
export function boardMenuGroups(name: string, place: { index: number; count: number; inBar?: boolean }, overview: { automatic: boolean } | null, t: Translate): MenuGroup[] {
  return [
    {
      kind: 'items', id: 'board', title: name, items: [
        { id: 'rename', label: t('board.menu.rename'), checked: null, icon: 'edit' },
        { id: 'greeting', label: t('board.menu.greeting'), checked: null, icon: 'sticky_note_2' },
        { id: 'layout', label: t('board.menu.layout'), checked: null, icon: 'grid_view' },
        { id: 'look', label: t('board.menu.look'), checked: null, icon: 'palette' },
        { id: 'up', label: t('board.menu.up'), checked: null, icon: 'arrow_upward', disabled: place.index <= 0 },
        { id: 'down', label: t('board.menu.down'), checked: null, icon: 'arrow_downward', disabled: place.index >= place.count - 1 },
      ],
    },
    ...(place.inBar === undefined ? [] : [{
      kind: 'checks' as const, id: 'bar', title: '', items: [
        { id: 'bar', label: t('board.menu.notInBar'), checked: !place.inBar, ...(overview ? { disabled: true, reason: t('board.menu.overviewInBar') } : {}) },
      ],
    }]),
    {
      kind: 'items', id: 'remove', title: '', items: [overview
        ? { id: 'reset', label: t('board.menu.reset'), checked: null, icon: 'restart_alt', disabled: overview.automatic }
        : { id: 'remove', label: t('board.menu.remove'), checked: null, icon: 'delete' }],
    },
  ];
}
