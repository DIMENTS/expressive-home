import { HOUSE_KINDS, type Section, type SectionSpan, type TileSpec } from '../../dashboard/types';
import { effectiveCols } from '../../layout/tiles';
import type { Column, GridColumns } from '../../layout/types';
import type { MessageKey, Translate } from '../../i18n/index';
import { sectionTitle, shownSectionIcon } from '../model/layout';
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
}

/** For a property that holds a place: only another place is a change, not the same one worked out again. */
export const placeChanged = (a: unknown, b: unknown): boolean => JSON.stringify(a) !== JSON.stringify(b);

/** What the menu of a section or hero asks for while editing; the dashboard does it. */
export type SectionAction =
  | 'rename' | 'show' | 'settings' | 'up' | 'down' | 'other' | 'remove'
  | 'span:1' | 'span:2' | 'span:3' | 'span:full' | 'toggle-frame' | 'toggle-heading';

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
    groups.push({
      kind: 'checks', id: 'display', title: t('edit.section.display'), items: [
        { id: 'toggle-frame', label: t('edit.section.frame'), checked: place.frame !== false },
        { id: 'toggle-heading', label: t('edit.section.heading'), checked: place.heading !== false },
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

/** The menu of a tile: its name, settings and width (a flow: when it is shown and its width), its place, and removing it. */
export function tileMenuGroups(spec: TileSpec, name: string, place: { index: number; count: number }, t: Translate): MenuGroup[] {
  const flow = spec.kind === 'flow';
  const [single, wide] = sizeLabels(spec.kind);
  const sizes = tileSizes(spec.kind);
  const cols = effectiveCols(spec.kind, spec.size, spec.cols);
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
        kind: 'items', id: 'size', title: t('edit.tile.size'), items: [
          { id: 'single', label: t(single), checked: cols === 1, disabled: !sizes.includes('single') },
          { id: 'wide', label: t(wide), checked: cols === 2, disabled: !sizes.includes('wide') },
          { id: 'cols:3', label: t('edit.tile.cols3'), checked: cols === 3, disabled: !sizes.includes('wide') },
          { id: 'cols:4', label: t('edit.tile.cols4'), checked: cols === 4, disabled: !sizes.includes('wide') },
        ],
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
    { kind: 'items', id: 'remove', title: '', items: [{ id: 'remove', label: t('edit.tile.remove'), checked: null, icon: 'delete' }] },
  ];
}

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
export type BoardAction = 'rename' | 'layout' | 'look' | 'up' | 'down' | 'remove' | 'reset';

/**
 * The menu of a dashboard in the edit bar: name and icon, its layout, its look, its place in the rail, and removing it.
 * The Overzicht always stays; instead it can go back to automatic, unless it still is.
 */
export function boardMenuGroups(name: string, place: { index: number; count: number }, overview: { automatic: boolean } | null, t: Translate): MenuGroup[] {
  return [
    {
      kind: 'items', id: 'board', title: name, items: [
        { id: 'rename', label: t('board.menu.rename'), checked: null, icon: 'edit' },
        { id: 'layout', label: t('board.menu.layout'), checked: null, icon: 'grid_view' },
        { id: 'look', label: t('board.menu.look'), checked: null, icon: 'palette' },
        { id: 'up', label: t('board.menu.up'), checked: null, icon: 'arrow_upward', disabled: place.index <= 0 },
        { id: 'down', label: t('board.menu.down'), checked: null, icon: 'arrow_downward', disabled: place.index >= place.count - 1 },
      ],
    },
    {
      kind: 'items', id: 'remove', title: '', items: [overview
        ? { id: 'reset', label: t('board.menu.reset'), checked: null, icon: 'restart_alt', disabled: overview.automatic }
        : { id: 'remove', label: t('board.menu.remove'), checked: null, icon: 'delete' }],
    },
  ];
}
