import { beforeEach, expect, test, vi } from 'vitest';
import { createFileLookup } from '../../../src/files/resolve';
import { OVERVIEW_ID, ROOMS_ID, roomBoardId, type HubLayout } from '../../../src/layout/types';
import { coloursOf, contrastOf, mix, over, type Rgba } from '../../../src/theme/legible';
import { BUILT_IN } from '../../../src/theme/look';
import { rustigExpressive } from '../../../src/theme/rustig-expressive';
import { lightMapOf, lightText, shadeFor, weakestVeil, type LightMap } from '../../../src/theme/photo-light';
import { layerOf, pairsOn, type Under } from '../../../src/theme/photo-pairs';
import { computeLook, sectionLook, styleOf } from '../../../src/theme/styles';
import { RUSTIG_STYLE } from '../../../src/ui/apply-theme';
import { canBeDark, coloursOn, glowBehind, greyOnPhoto, lettersOn, lettersTogether, lightOf, onAlmostBlack, photoBehind, shadeBehind, styleOnAlmostBlack, veilUnder } from '../../../src/ui/model/backdrop-view';
import { fakeFiles } from '../../helpers/files';
import { board, hubLayout, overview } from '../../helpers/layout';
import { LIGHT_SKY, WIRE, closely, drawn, eveningLake, lightWires, plain, whiteBeach, wires, type Picture } from '../../helpers/light-photos';
import { backdrop, roomPhoto } from '../../helpers/photos';

vi.mock('../../../src/theme/photo-light', async (original) => {
  const real = await original<typeof import('../../../src/theme/photo-light')>();
  return { ...real, weakestVeil: vi.fn(real.weakestVeil) };
});
beforeEach(() => { vi.mocked(weakestVeil).mockClear(); });

// ----- which photo -----

const NAMES = ['avondmeer', 'duinen', 'strand', 'keuken', 'zolder'];
const HOUSE = hubLayout([{ ...overview(null), backdrop: backdrop('avondmeer', { veil: 70 }) }, board('d-1', [], { backdrop: backdrop('duinen') }), board('d-2', [])], {
  backdrop: backdrop('strand', { focus: [20, 80] }), roomPhotos: { 'z-1': roomPhoto('keuken', { focus: [0, 100] }), 'z-2': roomPhoto('zolder', { page: false }) },
});
/** What lies behind a board, in a house that has these files. */
const behind = (boardId: string, { layout = HOUSE, there = NAMES, phone = false, off = false }: { layout?: HubLayout; there?: string[]; phone?: boolean; off?: boolean } = {}): string | null => {
  const found = photoBehind(layout, boardId, { phone, find: createFileLookup(fakeFiles(there.map((name) => ({ name }))), () => off) });
  return found && `${found.place} ${found.backdrop.file}`;
};

test('the photo of a dashboard goes before the one of all dashboards', () => {
  expect([behind(OVERVIEW_ID), behind('d-1'), behind('d-2')]).toEqual(['board asset:avondmeer', 'board asset:duinen', 'boards asset:strand']);
  const { backdrop: _none, ...bare } = HOUSE;
  expect([behind('d-1', { layout: bare }), behind('d-2', { layout: bare }), behind('d-gone', { layout: bare })]).toEqual(['board asset:duinen', null, null]);
});

test('behind the page of a room lies its own photo, unless that is only for its card; behind the screen with the rooms the one of all dashboards', () => {
  expect([behind(roomBoardId('z-1')), behind(roomBoardId('z-2')), behind(roomBoardId('z-3')), behind(ROOMS_ID)]).toEqual(['room asset:keuken', 'boards asset:strand', 'boards asset:strand', 'boards asset:strand']);
  const { backdrop: _all, ...bare } = HOUSE;
  expect([behind(roomBoardId('z-1'), { layout: bare }), behind(roomBoardId('z-2'), { layout: bare }), behind(ROOMS_ID, { layout: bare })]).toEqual(['room asset:keuken', null, null]);
  // a room can have any name on the hub
  expect(behind(roomBoardId('constructor'))).toBe('boards asset:strand');
});

test('it is given as it was chosen; that of a room is measured, and there on a phone too', () => {
  const found = (boardId: string) => photoBehind(HOUSE, boardId, { phone: true, find: createFileLookup(fakeFiles(NAMES.map((name) => ({ name })))) });
  expect(found(OVERVIEW_ID)).toEqual({ place: 'board', backdrop: { file: 'asset:avondmeer', veil: 70, focus: [50, 50], phone: true } });
  expect(found('d-2')).toEqual({ place: 'boards', backdrop: { file: 'asset:strand', focus: [20, 80], phone: true } });
  expect(found(roomBoardId('z-1'))).toEqual({ place: 'room', backdrop: { file: 'asset:keuken', focus: [0, 100], phone: true } });
});

test('a photo the house does not have does not count: the next one does', () => {
  expect([behind(OVERVIEW_ID, { there: ['strand'] }), behind(roomBoardId('z-1'), { there: ['strand'] })]).toEqual(['boards asset:strand', 'boards asset:strand']);
  expect([behind(OVERVIEW_ID, { there: ['avondmeer'] }), behind('d-2', { there: ['avondmeer'] })]).toEqual(['board asset:avondmeer', null]);
  // an icon with that name is no photo, and in the safe look there are none
  expect(photoBehind(HOUSE, 'd-2', { phone: false, find: createFileLookup(fakeFiles([{ name: 'strand', kind: 'icon' }])) })).toBeNull();
  expect(behind(OVERVIEW_ID, { off: true })).toBeNull();
});

test('a photo that is not for a phone does not count there', () => {
  const layout = hubLayout([board('d-1', [], { backdrop: backdrop('duinen', { phone: false }) }), board('d-2', [])], { backdrop: backdrop('strand') });
  expect([behind('d-1', { layout }), behind('d-1', { layout, phone: true })]).toEqual(['board asset:duinen', 'boards asset:strand']);
  const never = { ...layout, backdrop: backdrop('strand', { phone: false }) };
  expect([behind('d-1', { layout: never, phone: true }), behind('d-2', { layout: never, phone: true }), behind('d-2', { layout: never })]).toEqual([null, null, 'boards asset:strand']);
});

// ----- how strong the veil -----

const mapOf = (picture: Picture, step?: number): LightMap => { const { pixels, width, height } = drawn(picture, 1920, 1280, 96, step); return lightMapOf(pixels, width, height, closely(picture, 1920, 1280, step)); };
const [LAKE, BEACH] = [mapOf(eveningLake), mapOf(whiteBeach)];
const [RUSTIG, , GLAS] = BUILT_IN.map(styleOf);
const SEED = '#3b6939';
const PLACES: readonly Under[] = ['page', 'section', 'card', 'card-lit'];

test('the veil is the weakest one from which everything in that place reads', () => {
  for (const style of [RUSTIG!, GLAS!]) {
    const tokens = coloursOn(style, SEED, 'light');
    for (const under of PLACES) expect([under, veilUnder(LAKE, tokens, under)]).toEqual([under, weakestVeil(LAKE, tokens, pairsOn(under, tokens), layerOf(under))]);
  }
  expect(new Set(PLACES.map((under) => veilUnder(LAKE, coloursOn(RUSTIG!, SEED, 'dark'), under))).size).toBeGreaterThan(2);
});

test('once measured it is remembered, for each photo, place and look, also when 90 is not enough', () => {
  const dark = coloursOn(GLAS!, SEED, 'dark');
  const map = mapOf(whiteBeach);
  expect([veilUnder(map, dark, 'page'), veilUnder(map, dark, 'page')]).toEqual([null, null]);
  expect(weakestVeil).toHaveBeenCalledTimes(1);
  // the same look asked for again is the same one
  veilUnder(map, coloursOn(GLAS!, SEED, 'dark'), 'page');
  expect(weakestVeil).toHaveBeenCalledTimes(1);
  veilUnder(map, dark, 'card');
  veilUnder(mapOf(eveningLake), dark, 'page');
  expect(weakestVeil).toHaveBeenCalledTimes(3);
});

test('another theme, base colour, or light and dark is measured anew, on the map that was read before', async () => {
  const files = fakeFiles([{ name: 'meer' }], {}, { meer: lightText(mapOf(eveningLake)) });
  const found = createFileLookup(files)('asset:meer', 'photo')!;
  const map = (await lightOf(found))!;
  const veils = [coloursOn(RUSTIG!, SEED, 'light'), coloursOn(RUSTIG!, SEED, 'dark'), coloursOn(RUSTIG!, '#a6422a', 'dark'), coloursOn(GLAS!, SEED, 'light')].map((tokens) => veilUnder(map, tokens, 'page'));
  expect(weakestVeil).toHaveBeenCalledTimes(4);
  expect(new Set(veils).size).toBeGreaterThan(2);
  expect(files.light).toHaveBeenCalledTimes(1);
});

test('the colours are those the page is drawn in, and of a section with a colour of its own those over them', () => {
  const page = computeLook(GLAS!, { seed: SEED, mode: 'dark', density: 'comfortable' }, false);
  expect(coloursOn(GLAS!, SEED, 'dark')).toEqual(page);
  expect(coloursOn(GLAS!, SEED, 'dark', '#a6422a')).toEqual({ ...page, ...sectionLook(GLAS!, '#a6422a', 'dark') });
  expect(coloursOn(GLAS!, SEED, 'dark', '#a6422a')).toBe(coloursOn(GLAS!, SEED, 'dark', '#a6422a'));
  // no colour of its own, or what is no colour: as the page
  for (const none of [null, 'rood']) expect(coloursOn(GLAS!, SEED, 'dark', none)).toBe(coloursOn(GLAS!, SEED, 'dark'));
});

test('of a theme that goes on changing not every look is kept', () => {
  const first = coloursOn(RUSTIG!, '#101010', 'light');
  for (let step = 0; step < 40; step += 1) coloursOn(RUSTIG!, `#${(0x202020 + step).toString(16)}`, 'light');
  expect(coloursOn(RUSTIG!, '#101010', 'light')).not.toBe(first);
  // and the one that is asked for all the time stays
  const now = coloursOn(RUSTIG!, SEED, 'light');
  for (let step = 0; step < 40; step += 1) { coloursOn(RUSTIG!, `#${(0x303030 + step).toString(16)}`, 'light'); coloursOn(RUSTIG!, SEED, 'light'); }
  expect(coloursOn(RUSTIG!, SEED, 'light')).toBe(now);
});

// ----- the light map of a photo -----

test('the light map of a photo is read once, however many ask and whatever it is called', async () => {
  const files = fakeFiles([{ name: 'meer', aliases: ['plas'] }, { name: 'zee' }], {}, { meer: lightText(LAKE), zee: lightText(BEACH) });
  const find = createFileLookup(files);
  const [one, two] = await Promise.all([lightOf(find('asset:meer', 'photo')!), lightOf(find('asset:plas', 'photo')!)]);
  expect(one).toEqual(LAKE);
  expect(two).toBe(one);
  expect(await lightOf(find('asset:meer', 'photo')!)).toBe(one);
  expect(files.light).toHaveBeenCalledTimes(1);
  expect(await lightOf(find('asset:zee', 'photo')!)).toEqual(BEACH);
});

test('one that did not come, or is no map, is asked for again', async () => {
  const files = fakeFiles([{ name: 'duin' }, { name: 'kaal', light: false }], {}, { duin: lightText(LAKE) });
  const find = createFileLookup(files);
  const duin = find('asset:duin', 'photo')!;
  files.light.mockResolvedValueOnce(null).mockResolvedValueOnce('no map').mockRejectedValueOnce(new Error('away'));
  expect([await lightOf(duin), await lightOf(duin), await lightOf(duin)]).toEqual([null, null, null]);
  expect(await lightOf(duin)).toEqual(LAKE);
  expect(files.light).toHaveBeenCalledTimes(4);
  // a photo without one is not asked for it at all
  expect([await lightOf(find('asset:kaal', 'photo')!), files.light.mock.calls.length]).toEqual([null, 4]);
});

// ----- what stands on a photo without a veil -----

const ALL = { x: 0, y: 0, width: 1, height: 1 };
const [WHITE, BLACK]: Rgba[] = [{ r: 1, g: 1, b: 1, a: 1 }, { r: 0, g: 0, b: 0, a: 1 }];
const colour = (tokens: Record<string, string>, name: string): Rgba => coloursOf(`var(--${name})`, tokens)![0]!;

test('the black behind a text is as strong as the lightest place under it asks, of every photo that lies there', () => {
  const sky = { x: 0, y: 0, width: 1, height: .2 };
  const [lake, beach] = [shadeFor(LAKE, sky, '#ffffff', 4.5), shadeFor(BEACH, sky, '#ffffff', 4.5)];
  expect(beach).toBeGreaterThan(lake);
  expect([lake, shadeBehind([{ light: LAKE, area: sky }], '#ffffff')]).toEqual([0, 0]);
  // where there is any it is two percent more, for what a screen rounds off
  expect(shadeBehind([{ light: LAKE, area: sky }, { light: BEACH, area: sky }], '#ffffff')).toBeCloseTo(beach + .02, 9);
  // a grey text asks for more than a white one
  expect(shadeBehind([{ light: BEACH, area: sky }], '#c0c0c0')).toBeGreaterThan(beach);
  expect(shadeBehind([], '#ffffff')).toBe(0);
});

test('a photo of which it is not known how light it is counts as white', () => {
  const shade = shadeBehind([{ light: null, area: ALL }], '#ffffff');
  const least = (part: number): number => contrastOf(WHITE!, mix(BLACK!, part, WHITE!, 1 - part));
  expect(least(shade)).toBeGreaterThanOrEqual(4.5);
  expect(least(shade - .03)).toBeLessThan(4.5);
});

/** The grey a screen makes of a level under so much shade: every colour is a whole step there, and so is how much of the shade is seen. */
const onScreen = (level: number, shade: number): Rgba => {
  const seen = Math.round(level * (1 - Math.round(shade * 255) / 255)) / 255;
  return { r: seen, g: seen, b: seen, a: 1 };
};
test('a text reads on what the screen makes of the shade as well, and where none is asked there is none', () => {
  for (let level = 0; level < 256; level += 1) {
    const shade = shadeBehind([{ light: grey(level), area: ALL }], '#ffffff');
    expect([level, contrastOf(WHITE!, onScreen(level, shade)) >= 4.5, shade === 0]).toEqual([level, true, level < 119]);
  }
});

test('a text reads on light twigs too: a photo is kept with thin lines a few steps lighter than they were measured', () => {
  const shade = shadeBehind([{ light: grey(240), area: ALL }], '#ffffff');
  expect(contrastOf(WHITE!, onScreen(247, shade))).toBeGreaterThanOrEqual(4.5);
});

const INK = coloursOf(rustigExpressive.system['frame-fg-dark']!, {})![0]!;
const FAINT = Number(rustigExpressive.system['frame-glow-most']);
const grey = (level: number): LightMap => {
  const data = Uint8ClampedArray.from([level, level, level, 255]);
  return lightMapOf(data, 1, 1, { data, width: 1, height: 1 });
};

test('the letters are dark where the photo is light, and white where it is dark or mixed', () => {
  const letters = (light: LightMap | null, area = ALL) => lettersOn([{ light, area }]);
  expect([letters(grey(255)), letters(grey(200)), letters(grey(120)), letters(grey(0))]).toEqual(['dark', 'dark', 'light', 'light']);
  // half of it is light
  const half = mapOf((x) => (x < .5 ? [255, 255, 255] : [20, 20, 20]));
  expect([letters(half, { x: 0, y: 0, width: .4, height: 1 }), letters(half, { x: .6, y: 0, width: .4, height: 1 }), letters(half, { x: .4, y: 0, width: .2, height: 1 })]).toEqual(['dark', 'light', 'light']);
  // of two photos under it both count
  expect(lettersOn([{ light: grey(255), area: ALL }, { light: grey(230), area: ALL }])).toBe('dark');
  expect(lettersOn([{ light: grey(255), area: ALL }, { light: grey(60), area: ALL }])).toBe('light');
  // nothing is known of it, or nothing but black lies there
  expect([letters(null), lettersOn([])]).toEqual(['light', 'light']);
});

test('sand is not light enough for dark letters by itself: there they are white, and dark beside snow', () => {
  const at = (light: LightMap) => [{ light, area: ALL }];
  const sand = mapOf((_x, y) => (Math.floor(y * 8) % 2 === 0 ? [205, 185, 145] : [150, 130, 90]));
  expect(lettersTogether([at(sand), at(sand)])).toEqual(['light', 'light']);
  expect(lettersTogether([at(sand), at(grey(250))])).toEqual(['dark', 'dark']);
});

test('something small and dark on a light photo keeps the letters dark: a light over it is seen less than a shade over all of the rest', () => {
  // a twig in the snow, and a lamp in the night
  const twig = mapOf((x, y) => (Math.abs(y - x) < .03 ? [30, 26, 22] : [248, 250, 252]));
  expect(lettersOn([{ light: twig, area: ALL }])).toBe('dark');
  const glow = glowBehind([{ light: twig, area: ALL }]);
  expect(glow).toBeGreaterThan(FAINT);
  for (let at = 0; at < twig.cells.length; at += 3) {
    const [r, g, b] = [0, 1, 2].map((part) => twig.cells[at + part]! / 255) as [number, number, number];
    expect(contrastOf(INK, mix(WHITE!, glow, { r, g, b, a: 1 }, 1 - glow))).toBeGreaterThanOrEqual(7);
  }
  expect(lettersOn([{ light: mapOf((x, y) => (Math.abs(y - x) < .03 ? [255, 244, 214] : [16, 20, 30])), area: ALL }])).toBe('light');
});

test('thin dark lines on a light photo keep the letters dark, on a light with which they read on those lines too', () => {
  for (const thick of [3, 5, 8]) {
    const spots = [{ light: mapOf(wires(thick), 2), area: ALL }];
    const glow = glowBehind(spots);
    expect([thick, lettersOn(spots), glow > FAINT]).toEqual([thick, 'dark', true]);
    const [r, g, b] = WIRE.map((part) => part! / 255) as [number, number, number];
    expect([thick, contrastOf(INK, mix(WHITE!, glow, { r, g, b, a: 1 }, 1 - glow)) >= 7]).toEqual([thick, true]);
  }
});

test('thin light lines on a dark photo keep the letters white, on a shade with which they read on those lines too', () => {
  // the last are blinds: half of them is light, and from far one grey
  for (const [thick, apart] of [[3, 60], [5, 60], [8, 60], [10, 20]] as const) {
    const spots = [{ light: mapOf(lightWires(thick, apart), 2), area: ALL }];
    const shade = shadeBehind(spots, '#ffffff');
    expect([thick, lettersOn(spots)]).toEqual([thick, 'light']);
    const [r, g, b] = LIGHT_SKY.map((part) => part! / 255) as [number, number, number];
    expect([thick, contrastOf(WHITE!, mix(BLACK!, shade, { r, g, b, a: 1 }, 1 - shade)) >= 4.5]).toEqual([thick, true]);
  }
  // so much shade counts when the letters are chosen: with wide slats and narrow gaps dark ones change the photo less
  expect(lettersOn([{ light: mapOf(lightWires(40, 46), 2), area: ALL }])).toBe('dark');
});

test('a photo that nobody looked at so closely can have them anywhere: on that one the letters are white', () => {
  const { finest, ...far } = grey(250);
  expect(finest).toBeDefined();
  expect([lettersOn([{ light: grey(250), area: ALL }]), lettersOn([{ light: far, area: ALL }]), canBeDark([{ light: far, area: ALL }])]).toEqual(['dark', 'light', false]);
});

test('on a photo that can be seen through the letters are white: what lies beneath it is black', () => {
  const [solid, open] = [mapOf(plain('#f4f7fa')), mapOf((_x, y) => (y < .5 ? [0, 0, 0, 0] : [244, 247, 250]))];
  expect([lettersOn([{ light: solid, area: ALL }]), lettersOn([{ light: open, area: ALL }])]).toEqual(['dark', 'light']);
  expect(lettersOn([{ light: solid, area: ALL }, { light: open, area: ALL }])).toBe('light');
});

test('dark letters can be anywhere on a photo that is known, on enough light, and never where black shows', () => {
  const at = (light: LightMap) => [{ light, area: ALL }];
  for (const light of [grey(250), grey(12), mapOf((x) => (x < .5 ? [255, 255, 255] : [20, 20, 20]))]) expect(canBeDark(at(light))).toBe(true);
  const open = mapOf((_x, y) => (y < .5 ? [0, 0, 0, 0] : [244, 247, 250]));
  expect([canBeDark(at(open)), canBeDark([{ light: null, area: ALL }]), canBeDark(null), canBeDark([])]).toEqual([false, false, false, false]);
});

test('a place that asks for neither goes along with the others, and one that is clear chooses for itself', () => {
  const at = (light: LightMap) => [{ light, area: ALL }];
  const [snow, night, mixed] = [grey(250), grey(12), mapOf((x) => (x < .5 ? [255, 255, 255] : [20, 20, 20]))];
  expect(lettersOn(at(mixed!))).toBe('light');
  expect(lettersTogether([at(snow!), at(mixed!), at(snow!)])).toEqual(['dark', 'dark', 'dark']);
  expect(lettersTogether([at(night!), at(mixed!), at(night!)])).toEqual(['light', 'light', 'light']);
  expect(lettersTogether([at(mixed!), at(mixed!)])).toEqual(['light', 'light']);
  expect(lettersTogether([at(snow!), at(night!)])).toEqual(['dark', 'light']);
  // one that lies beside a photo is white, and says nothing of the others
  expect(lettersTogether([null, at(mixed!), at(snow!), at(snow!)])).toEqual(['light', 'dark', 'dark', 'dark']);
  expect(lettersTogether([null, []])).toEqual(['light', 'light']);
});

test('on one grey all over dark letters read easily, and never on more than a faint light', () => {
  let faint = 0;
  for (let level = 0; level <= 255; level += 1) {
    const spots = [{ light: grey(level), area: ALL }];
    const ground: Rgba = { r: level / 255, g: level / 255, b: level / 255, a: 1 };
    const glow = glowBehind(spots);
    expect([level, contrastOf(INK, mix(WHITE!, glow, ground, 1 - glow)) >= 7]).toEqual([level, true]);
    if (glow > 0) expect([level, contrastOf(INK, mix(WHITE!, glow - .01, ground, 1.01 - glow)) < 7]).toEqual([level, true]);
    expect([level, lettersOn(spots)]).toEqual([level, glow <= FAINT ? 'dark' : 'light']);
    if (glow > 0 && glow <= FAINT) faint += 1;
  }
  expect(faint).toBeGreaterThan(0);
  expect(FAINT).toBeLessThanOrEqual(.2);
  expect(glowBehind([])).toBe(0);
});

test('a grey among the dark letters asks for the light it needs to read', () => {
  const spots = [{ light: grey(180), area: ALL }];
  const ground: Rgba = { r: 180 / 255, g: 180 / 255, b: 180 / 255, a: 1 };
  const own = coloursOf('#555555', {})![0]!;
  const glow = glowBehind(spots, '#555555');
  expect(glow).toBeGreaterThan(glowBehind(spots));
  expect(contrastOf(own, mix(WHITE!, glow, ground, 1 - glow))).toBeGreaterThanOrEqual(4.5);
  expect(contrastOf(own, mix(WHITE!, glow - .01, ground, 1.01 - glow))).toBeLessThan(4.5);
  // one that is as good as black asks for nothing more
  expect(glowBehind(spots, '#111111')).toBe(glowBehind(spots));
});

/** The lightest an almost black photo can be. */
const NIGHT = mix(BLACK!, Number(rustigExpressive.system['frame-alarm-veil']), WHITE!, 1 - Number(rustigExpressive.system['frame-alarm-veil']));

test('on a photo that is almost black a theme has its dark values, in light too', () => {
  for (const style of BUILT_IN.map(styleOf)) {
    const dark = onAlmostBlack(style, SEED);
    expect(dark).toBe(coloursOn(style, SEED, 'dark'));
    for (const name of ['rest-fg', 'rest-fg-muted']) expect([name, contrastOf(over(colour(dark, name), NIGHT), NIGHT) >= 4.5]).toEqual([name, true]);
  }
});

test('a theme whose letters cannot be read there, light or dark, has those of the dashboard itself', () => {
  const paper = { ...RUSTIG!, components: { ...RUSTIG!.components, 'rest-bg': '#ffffff', 'rest-fg': '#202020' } };
  expect(onAlmostBlack(paper, SEED)).toBe(coloursOn(RUSTIG!, SEED, 'dark'));
  expect(onAlmostBlack({ ...RUSTIG!, components: { ...RUSTIG!.components, 'rest-accent': '#0b2a12' } }, SEED)).toBe(coloursOn(RUSTIG!, SEED, 'dark'));
});

test('so does what has a colour of its own there, when the theme cannot be read in that colour', () => {
  const leeg = styleOf({ ...BUILT_IN[0]!, format: 2, base: 'leeg' });
  expect([null, '#ffd54f', '#101040'].map((own) => styleOnAlmostBlack(leeg, SEED, own) === leeg)).toEqual([true, true, false]);
  expect(styleOnAlmostBlack(leeg, SEED, '#101040')).toBe(RUSTIG_STYLE);
  // with letters that cannot be read on the page neither can they in any colour of its own
  const paper = { ...RUSTIG!, components: { ...RUSTIG!.components, 'rest-fg': '#202020' } };
  expect([null, '#ffd54f'].map((own) => styleOnAlmostBlack(paper, SEED, own))).toEqual([RUSTIG_STYLE, RUSTIG_STYLE]);
  for (const own of ['#000000', '#101040', '#a6422a', '#ffffff']) expect([own, contrastOf(over(colour(coloursOn(RUSTIG_STYLE, SEED, 'dark', own), 'rest-accent'), NIGHT), NIGHT) >= 3]).toEqual([own, true]);
});

test('the grey of what may be old is the one of the rest screen in the dark, as one colour', () => {
  const grey = greyOnPhoto(GLAS!, SEED);
  expect(grey).toMatch(/^#[0-9a-f]{6}$/);
  const [own, meant] = [coloursOf(grey, {})![0]!, over(colour(coloursOn(GLAS!, SEED, 'dark'), 'rest-fg-muted'), BLACK!)];
  for (const part of ['r', 'g', 'b'] as const) expect(own[part]).toBeCloseTo(meant[part], 2);
});

test('among dark letters it is the one of the rest screen in the light, in a theme that can be read there', () => {
  for (const style of BUILT_IN.map(styleOf)) {
    const own = greyOnPhoto(style, SEED, 'dark');
    expect(own).toMatch(/^#[0-9a-f]{6}$/);
    expect(own).not.toBe(greyOnPhoto(style, SEED));
    expect(contrastOf(coloursOf(own, {})![0]!, WHITE!)).toBeGreaterThanOrEqual(4.5);
  }
  const [own, meant] = [coloursOf(greyOnPhoto(GLAS!, SEED, 'dark'), {})![0]!, over(colour(coloursOn(GLAS!, SEED, 'light'), 'rest-fg-muted'), WHITE!)];
  for (const part of ['r', 'g', 'b'] as const) expect(own[part]).toBeCloseTo(meant[part], 2);
  const night = { ...RUSTIG!, components: { ...RUSTIG!.components, 'rest-fg-muted': '#d0d0d0' } };
  expect(greyOnPhoto(night, SEED, 'dark')).toBe(greyOnPhoto(RUSTIG!, SEED, 'dark'));
});
