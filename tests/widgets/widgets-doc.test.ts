import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { en } from '../../src/i18n/en';
import { WIDGET_PERMISSIONS } from '../../src/widgets/permissions';
import { HOMEY_API } from '../../src/widgets/workbench/complete';
import { STARTERS } from '../../src/widgets/workbench/starters';

// The manual for makers beside what the workbench knows: whoever reads one finds the same in the other.

const MANUAL = readFileSync('docs/widgets.md', 'utf8').replaceAll('\r\n', '\n');
const blocks = (kind: 'json' | 'js'): string[] => [...MANUAL.matchAll(new RegExp(`\`\`\`${kind}\\n([\\s\\S]*?)\`\`\``, 'g'))].map(([, text]) => text!);
/** The text below a heading, up to the next one. */
const chapter = (heading: string): string => MANUAL.split(/^## /m).find((part) => part.startsWith(`${heading}\n`)) ?? '';

test.each(HOMEY_API.map(({ name, event }) => (event ? `Homey.on('${name}'` : `Homey.${name}(`)))('the manual names %s', (name) => {
  expect(MANUAL).toContain(name);
});

test('the manual names every permission, and every file beside it', () => {
  for (const permission of WIDGET_PERMISSIONS) expect(MANUAL).toContain(`\`${permission}\``);
  for (const file of readdirSync('docs/widgets')) expect(MANUAL).toContain(`widgets/${file}`);
});

test('every piece of JSON in the manual can be read, and every piece of code uses only what there is', () => {
  expect(blocks('json').length).toBeGreaterThan(1);
  for (const text of blocks('json')) expect(() => JSON.parse(text) as unknown).not.toThrow();
  const known = new Set([...HOMEY_API.filter(({ event }) => !event).map(({ name }) => name), 'on']);
  const used = blocks('js').flatMap((text) => [...text.matchAll(/\bHomey\.([\w.]+)\(/g)].map(([, name]) => name!));
  expect(used.filter((name) => !known.has(name))).toEqual([]);
});

test('the manual says of the internet what the workbench says of it', () => {
  expect(MANUAL).toContain(en['workbench.secret']);
});

test('the manual tells of the workbench: what to begin with, by the names it has there, and where the work is kept', () => {
  const text = chapter('The workbench');
  for (const { id } of STARTERS) expect(text).toContain(`**${en[`workbench.starter.${id}`]}**`);
  for (const key of ['workbench.proof', 'workbench.log', 'pointAt.start', 'workbench.toLine', 'workbench.problem.permissionAdd', 'workbench.proof.alarm', 'workbench.install'] as const) expect(text).toContain(`**${en[key]}**`);
  expect(text).toMatch(/only (?:kept )?on this device/i);
});

test('the manual tells how to fill the whole screen, and says no longer that nothing does', () => {
  const text = chapter('Full screen');
  for (const words of ['"full": true', 'Homey.insets()', "Homey.on('insets'", 'Escape', 'Fully Kiosk', `**${en['boardLayout.full']}**`]) expect(text).toContain(words);
  expect(text).toMatch(/swip/i);
  expect(MANUAL).not.toMatch(/nothing uses it yet|always `false` for now/);
});

test('the manual names what a widget that draws a tile hears', () => {
  expect(MANUAL).toContain('Homey.tile.get()');
  expect(MANUAL).toContain("Homey.on('tile'");
});
