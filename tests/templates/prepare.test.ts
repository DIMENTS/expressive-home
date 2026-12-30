import { beforeEach, describe, expect, test, vi } from 'vitest';
import { readMarkup } from '../../src/templates/markup';
import { createPreparer } from '../../src/templates/prepare';
import type { PreparedBlock } from '../../src/templates/types';
import { fillText } from '../../src/value-text/evaluate';
import { parseValueText } from '../../src/value-text/parse';
import type { ValueScope } from '../../src/value-text/scope';
import { busyFor } from '../helpers/busy-for';
import { inFace, ROUND_DIMMER } from '../helpers/template-texts';

vi.mock('../../src/value-text/parse', async (original) => {
  const real = await original<typeof import('../../src/value-text/parse')>();
  return { ...real, parseValueText: vi.fn(real.parseValueText) };
});
vi.mock('../../src/templates/markup', async (original) => {
  const real = await original<typeof import('../../src/templates/markup')>();
  return { ...real, readMarkup: vi.fn(real.readMarkup) };
});
beforeEach(() => { vi.mocked(parseValueText).mockClear(); vi.mocked(readMarkup).mockClear(); });

const entry = (text: string, id = 'tpl-a', rev = 1) => ({ id, rev, text });
const readings = (): number => vi.mocked(readMarkup).mock.calls.length;
const all = (blocks: readonly PreparedBlock[]): PreparedBlock[] => blocks.flatMap((block) => [block, ...all(block.children)]);

describe('a template is read once', () => {
  test('with every text and every condition in it', () => {
    const text = inFace('<stack when="active"><text>{dim}</text><chip when="dim &gt; 5">{state}</chip></stack><name/>');
    const { of } = createPreparer();
    const prepared = of(entry(text));
    expect(vi.mocked(parseValueText).mock.calls.map(([one]) => one).sort()).toEqual(['{dim}', '{if active}x{end}', '{if dim > 5}x{end}', '{state}']);
    for (let i = 0; i < 100; i += 1) expect(of(entry(text))).toBe(prepared);
    expect(parseValueText).toHaveBeenCalledTimes(4);
    expect(readings()).toBe(1);
  });

  test('another version is read anew, and the one before is let go', () => {
    const { of } = createPreparer();
    const first = of(entry(ROUND_DIMMER));
    const second = of(entry(ROUND_DIMMER.replace('Ronde', 'Dikke'), 'tpl-a', 2));
    expect(second).toMatchObject({ id: 'tpl-a', rev: 2, template: { name: 'Dikke dimmer' } });
    expect(of(entry(ROUND_DIMMER, 'tpl-a', 2))).toBe(second);
    expect(of(entry(ROUND_DIMMER))).not.toBe(first);
    expect(of(entry(ROUND_DIMMER, 'tpl-b'))).toMatchObject({ id: 'tpl-b' });
    expect(readings()).toBe(4);
  });

  test('one with a mistake is none, and is not read over and over', () => {
    const { of } = createPreparer();
    const wrong = entry(inFace('<text>{if dim}aan</text>'));
    expect([of(wrong), of(wrong), of(wrong)]).toEqual([null, null, null]);
    expect(readings()).toBe(1);
    expect(of(entry(ROUND_DIMMER, 'tpl-a', 2))).not.toBeNull();
  });

  test('so many are kept, and the one that was not asked for the longest goes', () => {
    const { of } = createPreparer(3);
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((id) => entry(ROUND_DIMMER, id)) as [ReturnType<typeof entry>, ReturnType<typeof entry>, ReturnType<typeof entry>, ReturnType<typeof entry>];
    const first = of(a);
    of(b); of(c);
    expect(of(a)).toBe(first);
    of(d);
    expect(readings()).toBe(4);
    expect(of(a)).toBe(first);
    of(c); of(d);
    expect(readings()).toBe(4);
    of(b);
    expect(readings()).toBe(5);
  });

  test('that is sixty by itself', () => {
    const { of } = createPreparer();
    for (let i = 0; i < 60; i += 1) of(entry(ROUND_DIMMER, `tpl-${i}`));
    of(entry(ROUND_DIMMER, 'tpl-0'));
    expect(readings()).toBe(60);
    of(entry(ROUND_DIMMER, 'tpl-60'));
    of(entry(ROUND_DIMMER, 'tpl-0'));
    expect(readings()).toBe(61);
    of(entry(ROUND_DIMMER, 'tpl-1'));
    expect(readings()).toBe(62);
  });

  test('a hundred tiles with one that is as large as it can be are ready at once', () => {
    const face = (size: string): string => `<face size="${size}">${`<text when="dim &gt; 5">${'{dim}'.repeat(8)}</text>`.repeat(40)}</face>`;
    const text = `<template name="A" for="any">${['small', 'wide', 'tall', 'large'].map(face).join('')}</template>`;
    const { of } = createPreparer();
    expect(of(entry(text))).not.toBeNull();
    expect(busyFor(() => { for (let i = 0; i < 100; i += 1) of(entry(text)); }, 5)).toBeLessThan(5);
  });
});

describe('what is ready', () => {
  test('every block with its condition, its text and its place in the tree', () => {
    const prepared = createPreparer().of(entry(ROUND_DIMMER))!;
    const faces = [...prepared.faces];
    expect(faces.map(([face]) => face)).toEqual(prepared.template.faces);
    const blocks = faces.flatMap(([, own]) => all(own));
    expect(blocks.map(({ key, block }) => `${key} ${block.kind}`)).toEqual([
      '0.0 row', '0.0.0 dial', '0.0.0.0 icon', '0.0.1 stack', '0.0.1.0 text', '0.0.1.1 name', '0.0.1.2 text',
      '1.0 stack', '1.0.0 row', '1.0.0.0 dial', '1.0.0.0.0 icon', '1.0.0.1 text', '1.0.1 name',
    ]);
    for (const { block, text, when } of blocks) {
      expect(when).toBeNull();
      expect(text === null).toBe(block.kind !== 'text');
      expect(text?.ok ?? true).toBe(true);
    }
    const [warm] = createPreparer().of(entry(inFace('<chip when="dim &gt; 5">{dim}</chip>')))!.faces.values().next().value!;
    expect(warm).toMatchObject({ when: { op: '>', name: 'dim', to: 5 }, text: { ok: true, names: [{ name: 'dim' }] } });
    const scope = { read: () => ({ kind: 'words', text: 'ja' }) } as unknown as ValueScope;
    expect(warm!.text!.ok && fillText(warm!.text!, scope)).toBe('ja');
  });

  test('a block keeps its key in another version, whatever its texts say', () => {
    const { of } = createPreparer();
    const keys = (text: string, rev: number): string[] => [...of(entry(text, 'tpl-a', rev))!.faces.values()].flatMap(all).map(({ key }) => key);
    expect(keys(ROUND_DIMMER.replace('Aan', 'Brandt').replace('size="l"', 'size="m"'), 2)).toEqual(keys(ROUND_DIMMER, 1));
  });
});

describe('what it has to follow', () => {
  const slots = '<slot name="buiten" label="a"/><slot name="meter" label="b"/><slot name="over" label="c"/>';
  const needs = (blocks: string) => createPreparer().of(entry(inFace(blocks, { before: slots })))!.needs;

  test('the devices it names, wherever it does', () => {
    expect(needs('<name/>')).toEqual({ slots: [], net: false, clock: false });
    expect(needs('<text>{buiten.measure_temperature}</text>').slots).toEqual(['buiten']);
    expect(needs('<text>{if meter}x{end}</text>').slots).toEqual(['meter']);
    expect(needs('<name when="meter.onoff or buiten"/>').slots).toEqual(['buiten', 'meter']);
    expect(needs('<row><stack><value of="meter.measure_power"/></stack></row><chart of="meter"/>').slots).toEqual(['meter']);
    // a value of the tile with a dot in its name is none, and neither is a name it did not ask for
    expect(needs('<value of="measure_power.meter"/><text>{ander.dim}</text>').slots).toEqual([]);
  });

  test('the net power of the house and the clock', () => {
    for (const blocks of ['<text>{net}</text>', '<value of="net"/>', '<name when="net &gt; 0"/>']) expect(needs(blocks), blocks).toEqual({ slots: [], net: true, clock: false });
    for (const blocks of ['<text>{time}</text>', '<name when="hour &gt; 18"/>', '<text>{if weekday = 1}x{end}</text>', '<value of="date"/>', '<chip>{dim:age}</chip>']) expect(needs(blocks), blocks).toEqual({ slots: [], net: false, clock: true });
  });

  test('of every face', () => {
    const text = `<template name="A" for="any">${slots}<face size="small"><text>{net}</text></face><face size="wide"><text>{buiten} {time}</text></face></template>`;
    expect(createPreparer().of(entry(text))!.needs).toEqual({ slots: ['buiten'], net: true, clock: true });
  });
});
