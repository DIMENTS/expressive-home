import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { ICON_NAMES, ICONS, type IconName } from '../../../src/ui/icons/icons';
import { loadSet, SET_COUNTS } from '../../../src/ui/icons/sets/index';
import { DRAWINGS as LUCIDE } from '../../../src/ui/icons/sets/lucide';
import { DRAWINGS as PHOSPHOR } from '../../../src/ui/icons/sets/phosphor';
import { DRAWINGS as TABLER } from '../../../src/ui/icons/sets/tabler';
import type { IconSet } from '../../../src/ui/icons/sets/types';
import { NEVER_ALIKE, SET_NAMES } from '../../../tools/icon-names.mjs';
import { BUILDS, builtApp } from '../../helpers/built';

// The sets of icons that can be chosen beside Material: drawings that were fetched once, under the names the app has for them.

const SETS = [['phosphor', PHOSPHOR], ['lucide', LUCIDE], ['tabler', TABLER]] as const;

/**
 * The pairs of icons that may never be taken for each other, as they were looked at beside each other at 16, 20 and 24 px: a sum of their
 * drawings, or Material where the set has neither. Only eyes can say whether two drawings look alike. So when a sum changes, look again
 * (node tools/fetch-icon-sets.mjs --sheet=<folder>), and put it here when nobody can take the one for the other.
 */
const LOOKED_AT: Readonly<Record<IconSet, Readonly<Record<string, string>>>> = {
  phosphor: {
    'lock lock_open': 'adcd13d72aea', 'door_front door_open': 'Material', 'sensor_door door_open': 'Material',
    'shield shield_lock': '2659c6a75973', 'wifi wifi_off': '91d5eba9ebe5', 'cloud cloud_off': 'a68734e6de0b',
    'volume_up volume_off': 'aca4758fe31a', 'videocam videocam_off': '728314f617ed', 'visibility visibility_off': 'f266abee1fbd',
    'notifications notifications_active': '03b3142b11fb', 'key key_off': 'Material', 'link link_off': 'fe663078cdaa',
    'check_box check_box_outline_blank': '8fe1a0b86c3c', 'radio_button_checked radio_button_unchecked': '5a13db8a2fae', 'play_arrow pause': '786b3bf5e1cd',
    'add remove': '48fed53eeeaa', 'arrow_back arrow_forward': 'f20cf3f6486c', 'arrow_upward arrow_downward': 'e0cd50d093af',
    'keyboard_arrow_up keyboard_arrow_down': '33fb6397532c', 'chevron_left chevron_right': 'de6c7831b7c0', 'skip_previous skip_next': '3aa48cd9e031',
    'trending_up trending_down': 'a16c615f1b8f', 'humidity_low humidity_high': 'Material', 'zoom_in zoom_out': '2c2692ee7cb0',
  },
  lucide: {
    'lock lock_open': 'f04fd0f4cc84', 'door_front door_open': '0a0013f7106f', 'sensor_door door_open': '0a0013f7106f',
    'shield shield_lock': 'c314b0f28cf3', 'wifi wifi_off': '533cdb441eca', 'cloud cloud_off': '700b8a7f4827',
    'volume_up volume_off': 'bd74022d419c', 'videocam videocam_off': 'f64282c981f4', 'visibility visibility_off': '8c755ce018f0',
    'notifications notifications_active': 'd6733a2a7dcc', 'key key_off': 'Material', 'link link_off': '3bc0c4b84c36',
    'check_box check_box_outline_blank': 'dd672d4da08f', 'radio_button_checked radio_button_unchecked': '290b6a73f068', 'play_arrow pause': '5f3d16b51a2b',
    'add remove': 'beb16c2d58e6', 'arrow_back arrow_forward': 'f5153f0cf729', 'arrow_upward arrow_downward': '76a0fd291074',
    'keyboard_arrow_up keyboard_arrow_down': '34e9feba3a8d', 'chevron_left chevron_right': 'a031ba58fa5e', 'skip_previous skip_next': '346f45241303',
    'trending_up trending_down': 'd1227b684424', 'humidity_low humidity_high': 'Material', 'zoom_in zoom_out': '7de66b1fd369',
  },
  tabler: {
    'lock lock_open': '68c59ea5fce1', 'door_front door_open': 'Material', 'sensor_door door_open': 'Material',
    'shield shield_lock': '8e77b23d785d', 'wifi wifi_off': 'e3a1f017d41a', 'cloud cloud_off': '5a244c74ce1a',
    'volume_up volume_off': '8ea725032906', 'videocam videocam_off': '5218c0711458', 'visibility visibility_off': '457b2e93ab95',
    'notifications notifications_active': 'b8d28084399a', 'key key_off': '0d7bd4c0ef9c', 'link link_off': 'cf4cafc6bd30',
    'check_box check_box_outline_blank': '3687a5b1cbb5', 'radio_button_checked radio_button_unchecked': 'eb9171e5c6ee', 'play_arrow pause': 'd31c5ace08ac',
    'add remove': 'f334471d5ba8', 'arrow_back arrow_forward': '20308e5c9917', 'arrow_upward arrow_downward': '199d64b624d8',
    'keyboard_arrow_up keyboard_arrow_down': 'c2967788f2f9', 'chevron_left chevron_right': 'ab25b1721d27', 'skip_previous skip_next': '188334059321',
    'trending_up trending_down': 'cd06979657cb', 'humidity_low humidity_high': 'Material', 'zoom_in zoom_out': 'a96356ca38bf',
  },
};
/** Two of our icons that mean the same, and look the same in Material too, may have one drawing in a set. Every other drawing stands for one icon. */
const TWINS: readonly (readonly IconName[])[] = [['door_front', 'sensor_door'], ['door_open', 'meeting_room']];

describe.each(SETS)('the icons of %s', (set, drawings) => {
  const names: Readonly<Record<string, string | null>> = SET_NAMES[set];
  const has = (name: IconName): boolean => drawings.icons[name] !== undefined;
  /** What is on the page for an icon that is off, and for one that is on. */
  const shown = (name: IconName): [string, string] => {
    const [line, fill = line] = drawings.icons[name] ?? [ICONS[name].outline, ICONS[name].fill];
    return [line, fill];
  };

  test('are looked up for every icon of the app, also where the answer is that it stays one of Material', () => {
    expect(Object.keys(names).sort()).toEqual([...ICON_NAMES].sort());
    for (const name of ICON_NAMES) expect([name, names[name] === null || /^[a-z0-9]+(-[a-z0-9]+)*$/.test(names[name] ?? '')]).toEqual([name, true]);
  });

  test('are drawn for every name that was found, and for no other', () => {
    expect(Object.keys(drawings.icons).sort()).toEqual(ICON_NAMES.filter((name) => names[name] !== null).sort());
    for (const name of Object.keys(drawings.icons) as IconName[]) for (const drawing of shown(name)) expect([name, drawing.length > 10]).toEqual([name, true]);
  });

  test('are counted, and take the place of most of those of Material', () => {
    expect(SET_COUNTS[set]).toBe(Object.keys(drawings.icons).length);
    expect(SET_COUNTS[set] / ICON_NAMES.length).toBeGreaterThanOrEqual(0.85);
  });

  test('that mean different things are never alike, off and on', () => {
    for (const [one, other] of NEVER_ALIKE) {
      // when a set has only one of the two, both stay as they were: one hand drew them, so they differ as they should
      expect([one, other, has(one) === has(other)]).toEqual([one, other, true]);
      expect([one, other, shown(one)[0] === shown(other)[0], shown(one)[1] === shown(other)[1]]).toEqual([one, other, false, false]);
    }
  });

  test('that mean different things are the ones that were looked at beside each other', () => {
    const sum = (names: readonly IconName[]): string => createHash('sha256').update(names.flatMap(shown).join('\n')).digest('hex').slice(0, 12);
    expect(Object.fromEntries(NEVER_ALIKE.map((pair) => [pair.join(' '), has(pair[0]) || has(pair[1]) ? sum(pair) : 'Material']))).toEqual(LOOKED_AT[set]);
  });

  test('have a drawing of their own each', () => {
    const icons = Object.keys(drawings.icons) as IconName[];
    for (const variant of [0, 1] as const) {
      const byDrawing = new Map<string, IconName[]>();
      for (const name of icons) byDrawing.set(shown(name)[variant], [...(byDrawing.get(shown(name)[variant]) ?? []), name]);
      expect([...byDrawing.values()].filter((same) => same.length > 1 && !TWINS.some((twins) => same.every((name) => twins.includes(name))))).toEqual([]);
    }
  });

  test('are filled only where that of Material is too: a sign of only lines would become a solid block', () => {
    for (const name of Object.keys(drawings.icons) as IconName[]) if (ICONS[name].outline === ICONS[name].fill) expect([name, drawings.icons[name]!.length]).toEqual([name, 1]);
  });

  test('are shapes alone, without anything that runs, points elsewhere or has a colour of its own', () => {
    const shape = /<(path|circle|rect|line|polyline|polygon|ellipse)((?: [a-z0-9-]+="[^"]*")*)\/>|<g((?: [a-z0-9-]+="[^"]*")*)>|<\/g>/g;
    const rules: Record<string, RegExp> = {
      d: /^[MLHVCSQTAZmlhvcsqtaz0-9 ,.-]+$/, points: /^[0-9 ,.-]+$/, transform: /^(rotate|translate|scale)\([0-9 ,.-]+\)$/,
      fill: /^(none|currentColor)$/, stroke: /^(none|currentColor)$/, 'fill-rule': /^evenodd$/, 'clip-rule': /^evenodd$/,
    };
    const number = /^-?[0-9]*\.?[0-9]+$/;
    const numbers = new Set(['cx', 'cy', 'r', 'x', 'y', 'width', 'height', 'rx', 'ry', 'x1', 'y1', 'x2', 'y2', 'stroke-width']);
    for (const [name, both] of Object.entries(drawings.icons)) {
      for (const drawing of both as readonly string[]) {
        expect([name, drawing.replace(shape, '')]).toEqual([name, '']);
        expect([name, drawing.split('<g').length]).toEqual([name, drawing.split('</g>').length]);
        for (const [, attribute, value] of drawing.matchAll(/ ([a-z0-9-]+)="([^"]*)"/g)) {
          const rule = numbers.has(attribute!) ? number : rules[attribute!];
          expect([name, attribute, value, rule?.test(value!)]).toEqual([name, attribute, value, true]);
        }
      }
    }
    expect(drawings.box).toMatch(/^0 0 (24 24|256 256)$/);
  });

  test('are what is loaded when the set is asked for', async () => {
    expect(await loadSet(set)).toBe(drawings);
  });

  test('are packed no more than 40 kB', () => {
    expect(gzipSync(JSON.stringify(drawings)).length).toBeLessThanOrEqual(40_000);
  });
});

test('Phosphor is drawn as solid shapes, the other two with a pen', () => {
  expect(SETS.map(([set, { line }]) => [set, line])).toEqual([['phosphor', false], ['lucide', true], ['tabler', true]]);
});

test('Lucide has lines alone, the other two are filled where they can be', () => {
  const filled = (icons: object): number => Object.values(icons).filter((both: readonly string[]) => both.length === 2).length;
  expect(filled(LUCIDE.icons)).toBe(0);
  for (const { icons } of [PHOSPHOR, TABLER]) for (const name of ['lightbulb', 'lock', 'notifications', 'home', 'mode_heat'] as const) expect([name, icons[name]?.length]).toEqual([name, 2]);
  expect(filled(PHOSPHOR.icons)).toBeGreaterThan(100);
  expect(filled(TABLER.icons)).toBeGreaterThan(50);
});

test.each(BUILDS)('a page of the build of %s does not start with any of the sets', (config) => {
  const { folder, files } = builtApp(config);
  const text = (path: string): string => readFileSync(join(folder, path), 'utf8');
  const first = [...text('index.html').matchAll(/(?:src|href)="(?:\.?\/)?([^"]+\.js)"/g)].map(([, path]) => path!.replace(/^.*(?=assets\/)/, ''));
  expect(first.length).toBeGreaterThan(0);
  for (const [set, { icons }] of SETS) {
    const [mark] = icons.lightbulb!;
    const holding = files.filter((path) => path.endsWith('.js') && text(path).includes(mark));
    expect([set, holding.filter((path) => first.includes(path))]).toEqual([set, []]);
    // a set that is chosen is one file more, not a part of something else that is loaded later
    expect([set, holding.length]).toEqual([set, 1]);
    for (const path of holding) expect([set, gzipSync(text(path)).length <= 40_000]).toEqual([set, true]);
  }
}, 120_000);

test('none of the three is a package of the project', () => {
  for (const path of ['package.json', 'package-lock.json', 'homey-app/package.json']) {
    const text = readFileSync(path, 'utf8');
    for (const name of ['@phosphor-icons/', 'lucide-static', '@tabler/']) expect([path, name, text.includes(name)]).toEqual([path, name, false]);
  }
});

test('the licences of all three go with the app, whole', () => {
  const text = readFileSync('public/licences.txt', 'utf8');
  const part = (title: string): string => text.split(`\n${title}\n${'='.repeat(72)}\n`)[1]?.split('='.repeat(72))[0] ?? '';
  const words = (one: string): string => one.replace(/\s+/g, ' ');
  for (const [title, maker] of [['The icons: Phosphor', 'Copyright (c) 2023 Phosphor Icons'], ['The icons: Tabler', 'Copyright (c) 2020-2026 Paweł Kuna']] as const) {
    expect(part(title)).toContain('MIT License');
    expect(part(title)).toContain(maker);
    expect(words(part(title))).toContain('Permission is hereby granted, free of charge, to any person obtaining a copy of this software');
    expect(words(part(title))).toContain('The above copyright notice and this permission notice shall be included in all copies');
    expect(part(title).trimEnd()).toMatch(/SOFTWARE\.$/);
  }
  const lucide = part('The icons: Lucide');
  expect(lucide).toContain('ISC License');
  expect(lucide).toContain('Copyright (c) 2026 Lucide Icons and Contributors');
  expect(words(lucide)).toContain('Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted');
  // some of its drawings come from an older set, which has a licence of its own
  expect(lucide).toContain('derived from the Feather project');
  expect(lucide).toContain('Copyright (c) 2013-present Cole Bemis');
  expect(words(lucide)).toContain('Permission is hereby granted, free of charge, to any person obtaining a copy of this software');
});
