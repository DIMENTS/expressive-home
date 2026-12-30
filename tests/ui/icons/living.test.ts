import { readFileSync, readdirSync } from 'node:fs';
import { expect, test } from 'vitest';
import { rustigExpressive } from '../../../src/theme/rustig-expressive';
import type { TileSpec } from '../../../src/dashboard/types';
import { ICON_NAMES } from '../../../src/ui/icons/icons';
import { PULSES, TURNS, livingFor, readLiving, type LivingName } from '../../../src/ui/icons/living/index';
import { livingStyles } from '../../../src/ui/icons/living/styles';
import { iconFor } from '../../../src/ui/model/icon-for';

const NAMES: readonly LivingName[] = ['fan', 'washer', 'dishwasher', 'robot', 'lamp', 'heating', 'charging', 'sun', 'rain', 'snow', 'wind', 'music'];
const { LIVING } = await readLiving();
const drawings = Object.entries(LIVING);
const css = livingStyles.cssText.replace(/\/\*[\s\S]*?\*\//g, '');

/** Every element of a drawing, in order, with what it says. */
const elements = (svg: string) => [...svg.matchAll(/<([a-z]+)((?: [\w:-]+="[^"]*")*) ?\/?>/gi)].map(([, tag, said]) => ({
  tag: tag!, said: Object.fromEntries([...said!.matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, name, value]) => [name!, value!])),
}));
const classesIn = (svg: string): string[] => elements(svg).flatMap(({ said }) => (said['class'] ?? '').split(' ').filter(Boolean));

/** The rules of the sheet with what they say, and its keyframes by name; the rules of a condition stand among them. */
const keyframes = new Map([...css.matchAll(/@keyframes ([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)].map(([, name, inside]) => [name!, inside!]));
const outside = css.replace(/@keyframes [\w-]+\s*\{(?:[^{}]*\{[^{}]*\})*\s*\}/g, '');
const rules = [...outside.matchAll(/([^{};]+)\{([^{}]*)\}/g)].map(([, selector, inside]) => ({
  selector: selector!.trim(), says: Object.fromEntries(inside!.split(';').map((one) => one.split(/:(.*)/s).map((part) => part.trim())).filter(([name]) => name).map(([name, value]) => [name!, value!])),
}));
const moving = rules.filter(({ says }) => 'animation' in says && !says['animation']!.startsWith('none'));
const classesOf = (selector: string): string[] => [...selector.matchAll(/\.([\w-]+)/g)].map(([, name]) => name!);
const sorted = (list: Iterable<string>): string[] => [...new Set(list)].sort();

test('there are twelve icons that move, each drawn of its own', () => {
  expect(sorted(Object.keys(LIVING))).toEqual(sorted(NAMES));
  expect(new Set(Object.values(LIVING)).size).toBe(12);
});

test('each is a drawing on the field of the other icons, of a few plain shapes in the colour of the text, and small', () => {
  for (const [name, svg] of drawings) {
    expect([name, svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960">'), svg.endsWith('</svg>')]).toEqual([name, true, true]);
    const found = elements(svg);
    expect([name, sorted(found.map(({ tag }) => tag)).filter((tag) => !['svg', 'g', 'path', 'circle'].includes(tag))]).toEqual([name, []]);
    const said = sorted(found.flatMap((element) => Object.keys(element.said)));
    expect([name, said.filter((one) => !['xmlns', 'viewBox', 'class', 'd', 'cx', 'cy', 'r', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin'].includes(one))]).toEqual([name, []]);
    expect([name, sorted(found.flatMap((element) => [element.said['fill'], element.said['stroke']]).filter((one) => one !== undefined)).filter((one) => !['none', 'currentColor'].includes(one))]).toEqual([name, []]);
    // nothing in it that was not seen above
    expect([name, svg.replace(/<\/?(?:svg|g|path|circle)(?: [\w:-]+="[^"]*")* ?\/?>/g, '')]).toEqual([name, '']);
    expect([name, svg.split('<g').length, new TextEncoder().encode(svg).length <= 3000]).toEqual([name, svg.split('</g>').length, true]);
  }
});

test('each has a part of its own that moves, never the whole of it, and the sheet moves those parts and no others', () => {
  for (const [name, svg] of drawings) {
    expect([name, classesIn(svg).length > 0]).toEqual([name, true]);
    // the drawing itself and the lines of all of it stay where they are
    expect([name, elements(svg).slice(0, 2).map(({ tag, said }) => [tag, said['class']])]).toEqual([name, [['svg', undefined], ['g', undefined]]]);
  }
  expect(sorted(moving.flatMap(({ selector }) => classesOf(selector)))).toEqual(sorted(drawings.flatMap(([, svg]) => classesIn(svg))));
});

test('every round takes one of the times of the theme for it, is long enough not to flash, and stands still when the rest of the page does', () => {
  const times = Object.entries(rustigExpressive.system).filter(([name]) => name.startsWith('living-') && name !== 'living-dim');
  expect(times.map(([name]) => name)).toEqual(['living-turn', 'living-roll', 'living-pulse', 'living-fall']);
  for (const [name, time] of times) expect([name, Number.parseFloat(time) * 1000 >= 334, time.endsWith('s') && !time.endsWith('ms')]).toEqual([name, true, true]);
  for (const { selector, says } of moving) {
    const [, time, times2, name] = /^(?:var\(--(living-\w+)\)|calc\(var\(--living-\w+\) \* (\d+)\)) [\w-]+(?:\([^)]*\)+)? infinite ([\w-]+)$/.exec(says['animation']!) ?? [];
    expect([selector, says['animation'], time !== undefined || Number(times2) >= 1, keyframes.has(name ?? '')]).toEqual([selector, says['animation'], true, true]);
    expect([selector, says['animation-play-state']]).toEqual([selector, 'var(--own-play, running)']);
  }
  // no other time anywhere, and no motion that is never used
  expect(css.match(/[\d.]m?s\b/g)).toBeNull();
  expect(sorted(keyframes.keys())).toEqual(sorted(moving.map(({ says }) => says['animation']!.split(' ').at(-1)!)));
});

test('where less motion is asked for nothing moves, whatever else is set', () => {
  const less = /@media \(prefers-reduced-motion: reduce\)\s*\{\s*([^{]+)\{\s*animation: none !important;\s*\}\s*\}/.exec(css);
  expect(sorted(classesOf(less?.[1] ?? ''))).toEqual(sorted(drawings.flatMap(([, svg]) => classesIn(svg))));
});

test('what moves shifts, turns or fades a little: nothing else is drawn again, and wherever it is stopped the icon is whole', () => {
  for (const [name, inside] of keyframes) {
    const says = [...inside.matchAll(/([\w-]+):\s*([^;}]+)/g)].map(([, what, value]) => [what!, value!.trim()] as const);
    expect([name, sorted(says.map(([what]) => what)).filter((what) => what !== 'transform' && what !== 'opacity')]).toEqual([name, []]);
    expect([name, says.filter(([what, value]) => what === 'opacity' && value !== 'var(--living-dim)')]).toEqual([name, []]);
  }
  expect(Number(rustigExpressive.system['living-dim'])).toBeGreaterThanOrEqual(1 / 3);
});

test('a part that turns does so around its own middle', () => {
  const turning = [...keyframes].filter(([, inside]) => inside.includes('rotate(')).map(([name]) => name);
  const found = moving.filter(({ says }) => turning.includes(says['animation']!.split(' ').at(-1)!));
  expect(found.length).toBeGreaterThan(0);
  for (const { selector } of found) {
    const all = Object.assign({}, ...rules.filter((rule) => rule.selector.split(/,\s*/).includes(selector)).map(({ says }) => says)) as Record<string, string>;
    expect([selector, all['transform-box'], all['transform-origin']]).toEqual([selector, 'fill-box', 'center']);
  }
});

test('which icon moves, and only while its device is on', () => {
  const moves: Record<string, LivingName> = {
    mode_fan: 'fan', local_laundry_service: 'washer', dishwasher: 'dishwasher', cleaning_services: 'robot', lightbulb: 'lamp', mode_heat: 'heating', ev_station: 'charging',
    sunny: 'sun', rainy: 'rain', weather_snowy: 'snow', air: 'wind', speaker: 'music', music_note: 'music',
  };
  expect(Object.keys(moves).filter((icon) => !(ICON_NAMES as readonly string[]).includes(icon))).toEqual([]);
  expect(Object.fromEntries(ICON_NAMES.map((icon) => [icon, livingFor(icon, true)] as const).filter(([, living]) => living !== null))).toEqual(moves);
  expect(ICON_NAMES.filter((icon) => livingFor(icon, false) !== null)).toEqual([]);
  // a name that is no icon, also one that every object has
  expect(['', 'constructor', 'toString', '__proto__', 'fan'].map((icon) => livingFor(icon, true))).toEqual([null, null, null, null, null]);
});

test('a lock, a garage door, a detector and an alarm never have an icon that moves', () => {
  const alarms = ['smoke', 'co', 'co2', 'fire', 'heat', 'water', 'motion', 'contact', 'tamper', 'generic', 'battery', 'vibration', 'occupancy'];
  const icons = [
    iconFor({ kind: 'guard' } as TileSpec, undefined), 'lock', 'lock_open', 'garage_home', 'shield', 'shield_lock', 'detector_smoke', 'water_damage', 'warning', 'battery_alert', 'door_front', 'door_open', 'sensors',
    ...alarms.map((alarm) => iconFor({ kind: 'sensor', capabilityId: `alarm_${alarm}` } as TileSpec, undefined)),
  ];
  expect(icons.filter((icon) => livingFor(icon, true) !== null)).toEqual([]);
});

test('with a set of icons by others the whole icon turns or fades, for two of them each', () => {
  expect([[...TURNS], [...PULSES]]).toEqual([['fan', 'washer'], ['lamp', 'charging']]);
});

test('the drawings are a part of the app of their own: nothing asks for them before they are needed', () => {
  const files = readdirSync('src', { recursive: true }).map(String).filter((file) => file.endsWith('.ts')).map((file) => `src/${file}`);
  const asking = files.filter((file) => /from '[^']*(?:living|\.)\/drawings'/.test(readFileSync(file, 'utf8').replace(/import type [^;]+;/g, '')));
  expect(asking).toEqual([]);
  expect(readFileSync('src/ui/icons/living/index.ts', 'utf8')).toContain("import('./drawings')");
});
