import { describe, expect, test } from 'vitest';
import type { ChosenLook } from '../../../src/theme/choose';
import { coloursOf, type Rgba } from '../../../src/theme/legible';
import { liveStep } from '../../../src/theme/live';
import type { LiveValue } from '../../../src/theme/live-file';
import { BUILT_IN, type ThemeFile } from '../../../src/theme/look';
import { shownVeil, type LightMap } from '../../../src/theme/photo-light';
import { SKY_THEME } from '../../../src/theme/starters';
import { computeLook, overPhoto, overPhotoTokens, styleOf } from '../../../src/theme/styles';
import { livePlan, type LiveFacts } from '../../../src/ui/app/live-plan';
import { coloursOn, veilUnder } from '../../../src/ui/model/backdrop-view';
import { BY_LAMP, BY_SKY, PAGE_BY_SKY } from '../../helpers/live-themes';

// What the colours of a page follow now, and every reason that they follow nothing.

const RUSTIG = BUILT_IN.find(({ id }) => id === 'rustig')!;
const OWN: ThemeFile = { ...RUSTIG, id: 't-eigeneigeneigen1', name: 'Eigen', seed: '#5aa9e6', userSeed: false };
const chosen = (file: ThemeFile = RUSTIG, more: Partial<ChosenLook> = {}): ChosenLook => ({ file, seed: '#3b6939', mode: 'light', why: 'house', seedFrom: 'house', seedChosen: true, ...more });
const [style, otherStyle] = [styleOf(RUSTIG), styleOf(BUILT_IN[1]!)];
const settings = { seed: '#3b6939', mode: 'light', density: 'comfortable' } as const;

/** A page of a house whose base colour follows the sky, on which nothing is in the way of that. */
const facts = (more: Partial<LiveFacts> = {}): LiveFacts => ({
  safe: false, contrast: false, off: false, night: false, pairing: false, changing: false, trying: false,
  chosen: chosen(), live: { house: { seed: BY_SKY } }, device: null, slots: {}, style, settings, dark: false, calm: false, photos: [], ...more,
});

/** A photo of one colour. */
const photoOf = (...colour: [number, number, number]): LightMap => ({ cols: 1, rows: 1, cells: new Uint8Array([...colour, ...colour]) });
const behind = (more: Partial<LiveFacts['photos'][number]> = {}): LiveFacts['photos'] => [{ id: 'foto-1', under: 'page', veil: 60, light: photoOf(120, 120, 120), ...more }];

describe('what a page follows', () => {
  test('is nothing while nobody chose that, nor what no page can follow yet', () => {
    expect(livePlan(facts({ live: undefined }))).toBeNull();
    expect(livePlan(facts({ live: { house: { south: true }, themes: { [OWN.id]: PAGE_BY_SKY } } }))).toBeNull();
    expect(livePlan(facts({ live: { house: { seed: { source: 'season', colours: { winter: '#2b4c8c' } } } } }))).toBeNull();
  });

  test.each([
    ['on the safe page', { safe: true }],
    ['with high contrast on this device', { contrast: true }],
    ['with colours that live turned off on this device', { off: true }],
    ['at night on a tablet on the wall', { night: true }],
    ['on the pairing screen', { pairing: true }],
    ['while the look is being changed', { changing: true }],
    ['while a theme is tried out', { trying: true }],
  ] satisfies [string, Partial<LiveFacts>][])('is nothing %s', (_when, reason) => {
    for (const live of [facts().live, { themes: { [OWN.id]: PAGE_BY_SKY } }]) {
      const own = facts({ live, chosen: chosen(OWN) });
      expect(livePlan(own)).not.toBeNull();
      expect(livePlan({ ...own, ...reason })).toBeNull();
    }
  });

  test('is the choice of the house, over the look of now', () => {
    expect(livePlan(facts({ dark: true, calm: true }))).toMatchObject({ follow: { value: BY_SKY, lamp: null, place: 'house' }, values: {}, style, settings, dark: true, calm: true });
  });

  test('is what the theme follows when it keeps its own base colour, and else the choice of this device or the house', () => {
    const live = { house: { seed: BY_SKY }, themes: { [OWN.id]: { seed: BY_LAMP } } };
    const place = (more: Partial<LiveFacts>) => livePlan(facts({ live, ...more }))?.follow?.place;
    expect(place({ chosen: chosen(OWN, { seedFrom: 'theme' }) })).toBe('theme');
    expect(place({ chosen: chosen(OWN) })).toBe('house');
    expect(place({ chosen: chosen(OWN, { seedFrom: 'device' }), device: { seed: BY_SKY } })).toBe('device');
    // the house chose a fixed one
    expect(place({ chosen: chosen(OWN), live: { themes: live.themes } })).toBeUndefined();
    expect(place({ chosen: chosen(OWN, { seedChosen: false }), live: { themes: live.themes } })).toBe('theme');
  });

  test('is its own for a dashboard with a theme of its own, beside a house that follows a lamp', () => {
    const live = { house: { seed: BY_LAMP }, themes: { [OWN.id]: PAGE_BY_SKY } };
    const slots = { houseSlots: { lamp: { deviceId: 'lamp-1' } } };
    const [own, house] = [livePlan(facts({ live, slots, chosen: chosen(OWN, { seedFrom: 'theme', why: 'board' }) }))!, livePlan(facts({ live, slots }))!];
    expect([own.follow, own.values]).toEqual([{ value: BY_SKY, lamp: null, place: 'theme' }, PAGE_BY_SKY.both]);
    expect([house.follow, house.values]).toEqual([{ value: BY_LAMP, lamp: { deviceId: 'lamp-1' }, place: 'house' }, {}]);
    expect(own.key).not.toBe(house.key);
  });

  test('has the values of the theme for light or dark as it is now, over those for both', () => {
    const colour = (hex: string): LiveValue => ({ source: 'sky', colours: { day: hex } });
    const live = { themes: { [OWN.id]: { both: { 'page-bg': colour('#111111'), 'tile-bg': colour('#222222') }, light: { 'page-bg': colour('#333333') }, dark: { 'page-bg': colour('#444444') } } } };
    const values = (mode: 'light' | 'dark' | 'auto', dark: boolean) => livePlan(facts({ live, chosen: chosen(OWN), settings: { ...settings, mode }, dark }))!.values;
    expect(values('light', true)).toEqual({ 'page-bg': colour('#333333'), 'tile-bg': colour('#222222') });
    expect(values('dark', false)).toEqual({ 'page-bg': colour('#444444'), 'tile-bg': colour('#222222') });
    expect(values('auto', true)).toEqual(values('dark', false));
  });

  test('is the ground of the page and the base colour with the sky to begin with, in light and in dark, whose fixed colours are those of day and night', () => {
    const { file, live } = SKY_THEME;
    for (const mode of ['light', 'dark'] as const) {
      const plan = livePlan(facts({ chosen: chosen(file, { seedFrom: 'theme' }), live: { themes: { [file.id]: live } }, style: styleOf(file), settings: { ...settings, seed: file.seed!, mode } }))!;
      expect([mode, plan.follow?.value]).toEqual([mode, live.seed]);
      expect([mode, Object.entries(plan.values).map(([name, { source, colours }]) => [name, source, Object.keys(colours)])]).toEqual([mode, [['page-bg', 'sky', ['night', 'morning', 'day', 'evening']]]]);
    }
  });
});

describe('the name of a plan', () => {
  const live = { house: { seed: BY_SKY }, themes: { [OWN.id]: PAGE_BY_SKY } };
  const base = facts({ live, chosen: chosen(OWN), photos: behind() });

  test('stays the same while the same colours come of it, so that what was worked out still counts', () => {
    const first = livePlan(base)!;
    const again = livePlan({ ...base, live: structuredClone(live), chosen: chosen({ ...OWN }), settings: { ...settings }, photos: behind() })!;
    expect(again).toBe(first);
    expect(livePlan({ ...base, calm: true })).toMatchObject({ key: first.key, calm: true });
  });

  test.each([
    ['base colour', { settings: { ...settings, seed: '#a6422a' } }],
    ['light and dark', { settings: { ...settings, mode: 'dark' } }],
    ['what the device asks for', { dark: true }],
    ['density', { settings: { ...settings, density: 'compact' } }],
    ['style', { style: otherStyle }],
    ['colours of the sky', { live: { ...live, house: { seed: { ...BY_SKY, colours: { night: '#000033' } } } } }],
    ['lamp', { live: { ...live, house: { seed: BY_LAMP } } }],
    ['values of the theme', { live: { ...live, themes: {} }, photos: [] }],
    ['photo', { photos: behind({ id: 'foto-2' }) }],
    ['veil over it', { photos: behind({ veil: 61 }) }],
    ['place of it', { photos: behind({ under: 'section' }) }],
    ['knowledge of how light it is', { photos: behind({ light: null }) }],
    ['page without it', { photos: [] }],
  ] satisfies [string, Partial<LiveFacts>][])('is another one with another %s', (_what, other) => {
    expect(livePlan({ ...base, ...other })!.key).not.toBe(livePlan(base)!.key);
  });

  test('is another one for another lamp', () => {
    const of = (deviceId: string) => livePlan(facts({ live: { house: { seed: BY_LAMP } }, slots: { houseSlots: { lamp: { deviceId } } } }))!.key;
    expect(of('lamp-1')).not.toBe(of('lamp-2'));
  });
});

describe('with a photo behind the page', () => {
  const colours = (tokens: Record<string, string>, name: string): Rgba[] => coloursOf(tokens[name]!, tokens)!;
  const themes: [string, ThemeFile][] = [
    ...BUILT_IN.map((file): [string, ThemeFile] => [file.id, file]),
    ['a gradient', { ...RUSTIG, knobs: { background: 'gradient' } }],
    ['a ground of its own', { ...OWN, values: { both: { 'page-bg': 'color-mix(in srgb, var(--c-primary) 30%, var(--c-surface))' }, dark: { 'page-bg': 'var(--c-primary-container)' } } }],
    ['a sky', SKY_THEME.file],
  ];

  test.each(themes)('its ground stands still and the base colour goes on: %s', (_name, file) => {
    for (const mode of ['light', 'dark'] as const) {
      const own = facts({ style: styleOf(file), settings: { ...settings, mode }, photos: behind() });
      const plan = livePlan(own)!;
      const [fixed, still, moved] = [computeLook(own.style, own.settings, false), computeLook(plan.style, plan.settings, false), computeLook(plan.style, plan.settings, false, { seed: '#c02080' })];
      expect(plan.follow).toEqual(livePlan({ ...own, photos: [] })!.follow);
      // the one that is drawn there: over a photo that can be another
      const ground = colours(computeLook(overPhoto(own.style), own.settings, false), '--page-bg');
      for (const tokens of [still, moved]) expect([mode, colours(tokens, '--page-bg')]).toEqual([mode, ground]);
      expect(plan.onPage).toEqual(['page-bg']);
      expect(colours(moved, '--c-primary')).not.toEqual(colours(fixed, '--c-primary'));
      // the rest of the look is as it was
      const { '--page-bg': _a, ...rest } = still;
      const { '--page-bg': _b, ...before } = fixed;
      expect(rest).toEqual(before);
    }
  });

  test('nothing but the base colour follows, and a theme of which only the ground does stands still', () => {
    const live = { house: { seed: BY_SKY }, themes: { [OWN.id]: PAGE_BY_SKY } };
    expect(livePlan(facts({ live, chosen: chosen(OWN), photos: behind() }))).toMatchObject({ follow: { value: BY_SKY }, values: {} });
    expect(livePlan(facts({ live: { themes: { [OWN.id]: { both: PAGE_BY_SKY.both! } } }, chosen: chosen(OWN), photos: behind() }))).toBeNull();
  });

  test('behind a section only, the page goes on as well', () => {
    const live = { themes: { [OWN.id]: PAGE_BY_SKY } };
    const own = facts({ live, chosen: chosen(OWN), photos: behind({ under: 'section' }) });
    expect(livePlan(own)).toMatchObject({ values: PAGE_BY_SKY.both!, style: own.style });
  });

  test('the texts have to read on it, under the veil it has', () => {
    const fixed = computeLook(style, settings, false);
    const reads = (photos: LiveFacts['photos'], tokens: Record<string, string>) => livePlan(facts({ photos }))!.reads?.(tokens) ?? true;
    const [dark, middle, white] = [behind({ id: 'dark', light: photoOf(40, 40, 40), veil: 85 }), behind({ id: 'middle', light: photoOf(130, 130, 130), veil: 0 }), behind({ id: 'white', light: photoOf(255, 255, 255), veil: 85 })];
    const paler = { ...fixed, '--page-fg': '#666666' };
    expect([reads(dark, fixed), reads(white, fixed)]).toEqual([true, true]);
    // letters that read on a light ground, and no longer where a dark photo shows through
    expect([reads(white, paler), reads(dark, paler), reads([...white, ...dark], paler)]).toEqual([true, false, false]);
    // under too weak a veil nothing reads as it should: then it gets no worse, for each text by itself
    expect([reads(middle, fixed), reads(middle, paler)]).toEqual([true, false]);
  });

  describe('in Glass, that is drawn in another way there', () => {
    const GLAS = BUILT_IN.find(({ id }) => id === 'glas')!;
    const glas = styleOf(GLAS);
    /** By day, on a dark photo, under the veil that is drawn there. */
    const light = photoOf(40, 60, 90);
    const veilOf = (under: 'page' | 'section') => shownVeil(undefined, veilUnder(light, coloursOn(overPhoto(glas), settings.seed, 'light'), under));
    const plan = (more: Partial<LiveFacts['photos'][number]>, facts_: Partial<LiveFacts> = {}) => livePlan(facts({ style: glas, chosen: chosen(GLAS), photos: behind({ light, veil: veilOf('page'), ...more }), ...facts_ }))!;
    const fixed = computeLook(glas, settings, false);

    test('the texts have to read on the panes there, and not as the look is without a photo', () => {
      const { reads } = plan({});
      expect(veilOf('page')).toBeLessThan(50);
      expect(reads!(fixed)).toBe(true);
      // nothing that is drawn in another way there is seen of the look without a photo
      expect(reads!({ ...fixed, '--tile-bg': '#000000c0', '--section-bg': '#000000c0', '--chip-bg': '#000000c0', '--tile-state-fg': '#ffffff' })).toBe(true);
      // letters that still read on what lies there without a photo, and not on a pane of glass
      expect(reads!({ ...fixed, '--tile-fg': '#6a6a6a' })).toBe(false);
      expect(reads!({ ...fixed, '--c-on-surface': '#6a6a6a' })).toBe(false);
    });

    test('behind a section only, what follows something shows there too, and all else is as it is drawn over a photo', () => {
      const live = { themes: { [GLAS.id]: { both: { 'tile-bg': { source: 'sky', colours: { day: '#9fcbee' } } } } } } as const;
      const { reads, onPage } = plan({ under: 'section', veil: veilOf('section') }, { live });
      expect(onPage).toEqual(['tile-bg']);
      expect(reads!(fixed)).toBe(true);
      expect(reads!({ ...fixed, '--tile-bg': '#101010c0' })).toBe(false);
      expect(reads!({ ...fixed, '--tile-on-bg': '#ffffffc0', '--section-bg': '#101010c0', '--tile-state-fg': '#ffffff' })).toBe(true);
    });

    test('what is tried out of a theme that is being made shows over a photo behind the page too', () => {
      const draft = { both: { 'tile-bg': { source: 'sky', colours: { day: '#9fcbee' } } }, dark: { 'tile-on-bg': { source: 'sky', colours: { day: '#304050' } } } } as const;
      const { reads, onPage, values } = plan({}, { trying: true, draft });
      expect([onPage, values]).toEqual([['tile-bg'], {}]);
      expect([reads!(fixed), reads!({ ...fixed, '--tile-bg': '#101010c0' })]).toEqual([true, false]);
    });

    test('the card of a room with a photo on a page without one is as it always is', () => {
      const { reads } = plan({ under: 'card', veil: 85 });
      expect([reads!(fixed), reads!({ ...fixed, '--section-bg': '#101010c0' })]).toEqual([true, false]);
      const both = livePlan(facts({ style: glas, chosen: chosen(GLAS), photos: [...behind({ light, veil: veilOf('page') }), ...behind({ id: 'foto-2', under: 'card', light, veil: 85 })] }))!;
      expect([both.reads!(fixed), both.reads!({ ...fixed, '--section-bg': '#101010c0' })]).toEqual([true, true]);
    });

    test('a step moves the panes with their base colour, and what the page says itself is not said again where the photo begins', () => {
      const { style: still, onPage } = plan({});
      const moved = computeLook(still, settings, false, { seed: '#c02080' });
      const there = { ...moved, ...overPhotoTokens(overPhoto(still), 'light', onPage) };
      const before = computeLook(overPhoto(glas), settings, false);
      expect(colours(there, '--page-bg')).toEqual(colours(before, '--page-bg'));
      expect(colours(there, '--tile-bg')).toEqual(colours({ ...before, ...Object.fromEntries(Object.entries(moved).filter(([name]) => name.startsWith('--c-'))) }, '--tile-bg'));
      expect(colours(there, '--tile-on-bg')).not.toEqual(colours(before, '--tile-on-bg'));
    });
  });

  test('a step that would not read on it is drawn back', () => {
    const [seed, mode] = ['#ffffff', 'light'] as const;
    const plan = livePlan(facts({ photos: behind({ id: 'dim', light: photoOf(40, 40, 40), veil: 40 }) }))!;
    const step = (reads: typeof plan.reads) => liveStep({ style: plan.style, settings: { ...settings, mode }, dark: false, live: { seed }, ...(reads ? { reads } : {}) });
    expect(step(undefined)!.pulled).toBe(0);
    expect(step(plan.reads)?.pulled).not.toBe(0);
  });

  test('one of which nobody knows how light it is says nothing, and without a photo there is nothing more to read', () => {
    const fixed = computeLook(style, settings, false);
    expect(livePlan(facts({ photos: behind({ light: null }) }))!.reads?.({ ...fixed, '--page-fg': '#666666' }) ?? true).toBe(true);
    expect(livePlan(facts())!.reads).toBeUndefined();
  });
});
