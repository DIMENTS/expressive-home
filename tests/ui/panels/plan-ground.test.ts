// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { darkCopy, photoOfDrawing } from '../../../src/files/ground';
import type { FoundFile } from '../../../src/files/resolve';
import type { NewFile, SeenFile } from '../../../src/files/types';
import { createTranslate } from '../../../src/i18n';
import { applyEdit } from '../../../src/layout/edit';
import type { HubLayout } from '../../../src/layout/types';
import type { PlanGround } from '../../../src/plan/types';
import type { PickFileDetail } from '../../../src/ui/panels/pick-file';
import type { PlanEditDetail } from '../../../src/ui/panels/plan-floors';
import type { MhPlanGround } from '../../../src/ui/panels/plan-ground';
import '../../../src/ui/panels/plan-ground';
import type { MhButton } from '../../../src/ui/parts/button';
import type { ChoiceBase } from '../../../src/ui/parts/choice-group';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import type { MhSlider } from '../../../src/ui/parts/slider';
import { deepAll, renderedText } from '../../helpers/deep';
import { changing, fakeFiles, filesContext } from '../../helpers/files';
import { board, hubLayout, ownSection } from '../../helpers/layout';
import { mount, record } from '../../helpers/mount';
import { aFloor } from '../../helpers/plans';
import { fakeContext } from '../../helpers/ui-context';

// What lies under the rooms of a plan: which photo, how it fits, how much of the floor shows through it, and what becomes of
// it in the dark. What is made of a drawing or for the dark is told by the test.

vi.mock('../../../src/files/ground', async (real) => ({ ...await real<typeof import('../../../src/files/ground')>(), photoOfDrawing: vi.fn(), darkCopy: vi.fn() }));

const nameOf = (from: FoundFile | NewFile): string => ('info' in from ? from.info.name : from.name);
const made = (what: string) => async (from: FoundFile | NewFile, ending: string): Promise<NewFile> =>
  ({ name: `${nameOf(from)}-${ending}`, kind: 'photo', whole: new TextEncoder().encode(`${what} of ${nameOf(from)}`), width: 1920, height: 768 });
beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (done: () => void) => { done(); return 0; });
  vi.mocked(photoOfDrawing).mockReset().mockImplementation(made('photo'));
  vi.mocked(darkCopy).mockReset().mockImplementation(made('dark'));
});
afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); });

const FILES: Partial<SeenFile>[] = [{ name: 'camper' }, { name: 'nacht' }, { name: 'strand', aliases: ['strand-oud'] }, { name: 'camper-tekening', kind: 'icon' }];
const WHERE = { dashboardId: 'd-1', sectionId: 'own:plan' };
const PLAIN: PlanGround = { file: 'asset:camper', fit: 'contain', opacity: 1, dark: 'keep' };

async function open(ground?: PlanGround, { files = FILES, safe = false, lang = 'nl' }: { files?: Partial<SeenFile>[]; safe?: boolean; lang?: 'nl' | 'en' } = {}) {
  const source = fakeFiles(files);
  const start = hubLayout([board('d-1', [ownSection('own:plan', [], { plan: { floors: [aFloor('f-in', ground ? { ground } : {}), aFloor('f-up')] } })])]);
  let layout: HubLayout = start;
  const plan = () => layout.dashboards[0]!.sections![0]!.plan!;
  const section = () => ({ id: 'own:plan', plan: { view: plan(), spots: {}, gone: [] } }) as unknown as MhPlanGround['section'];
  const { ctx } = fakeContext([]);
  const context = { ...ctx, t: createTranslate(lang), files: filesContext(source, () => safe) };
  const panel = await mount<MhPlanGround>('mh-plan-ground', { section: section(), floor: 'f-in', where: WHERE, ctx: context });
  const settled = async () => { for (let turn = 0; turn < 20; turn += 1) { await Promise.resolve(); await panel.updateComplete; } };
  // as whoever holds it: what it reports is done to the layout, and that is what it shows next
  panel.addEventListener('plan-edit', (event) => { layout = applyEdit(layout, (event as CustomEvent<PlanEditDetail>).detail.edit); panel.section = section(); });
  const asked: PickFileDetail[] = [];
  panel.addEventListener('pick-file', (event) => { event.preventDefault(); asked.push((event as CustomEvent<PickFileDetail>).detail); });
  await settled();
  const one = <E extends HTMLElement>(tag: string) => deepAll(panel, tag)[0] as E;
  const button = (label: string) => (deepAll(panel, 'mh-button') as MhButton[]).find((b) => b.textContent!.trim() === label);
  const say = async (element: Element, type: string, detail: unknown) => { element.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true })); await settled(); };
  const radio = () => one<ChoiceBase>('mh-radio-list');
  return {
    panel, source, settled, asked, button, radio, edits: record<PlanEditDetail>(panel, 'plan-edit'),
    lay: async (next: PlanGround) => { layout = applyEdit(layout, { type: 'set-plan', ...WHERE, plan: { floors: [aFloor('f-in', { ground: next }), aFloor('f-up')] } }); panel.section = section(); await settled(); },
    ground: () => plan().floors[0]!.ground, buttons: () => (deepAll(panel, 'mh-button') as MhButton[]).map((b) => b.textContent!.trim()),
    press: async (label: string) => { button(label)!.click(); await settled(); }, choose: async (ref: string | null) => { asked.at(-1)!.done(ref); await settled(); },
    dark: async (label: string) => { deepAll(radio(), '[role="radio"]').find((option) => option.getAttribute('aria-label') === label)!.click(); await settled(); },
    fit: () => one<ChoiceBase>('mh-choice-group'), slider: () => one<MhSlider>('mh-slider'), say,
    says: () => renderedText(panel).replace(/\s+/g, ' ').trim(), names: () => source.view().files.map(({ name }) => name),
    off: () => radio().options.filter(({ disabled }) => disabled).map(({ id }) => id),
  };
}

describe('without anything under the rooms', () => {
  test('there are two ways to begin, and a photo starts plain', async () => {
    const s = await open();
    expect(s.says()).toBe('Een foto of tekening onder de kamers. Foto kiezen Tekening (SVG) kiezen Een tekening wordt bij het kiezen een foto.');
    await s.press('Foto kiezen');
    expect(s.asked.map(({ kind }) => kind)).toEqual(['photo']);
    await s.choose('asset:camper');
    expect([s.ground(), s.source.add.mock.calls, s.edits.length, s.edits[0]!.group]).toEqual([PLAIN, [], 1, undefined]);
    expect(s.edits[0]!.edit).toMatchObject({ type: 'set-plan', ...WHERE });
    // the button that was pressed is gone, and the one in its place has the focus
    expect((deepActiveElement(document)!.getRootNode() as ShadowRoot).host).toBe(s.button('Andere'));
  });

  test('when nothing is chosen nothing changes, and the button has the focus again', async () => {
    const s = await open();
    for (const label of ['Foto kiezen', 'Tekening (SVG) kiezen']) {
      await s.press(label);
      await s.choose(null);
      expect([s.edits, (deepActiveElement(document)!.getRootNode() as ShadowRoot).host]).toEqual([[], s.button(label)]);
    }
  });

  test('a drawing becomes a photo first, that is kept with the files of the house and named', async () => {
    const s = await open();
    await s.press('Tekening (SVG) kiezen');
    expect(s.asked.map(({ kind }) => kind)).toEqual(['icon']);
    expect(s.asked[0]!.use).toBe('ground');
    await s.choose('asset:camper-tekening');
    expect(vi.mocked(photoOfDrawing).mock.calls.map(([{ info }, ending]) => [info.name, ending])).toEqual([['camper-tekening', 'ondergrond']]);
    expect([s.ground(), s.names().at(-1)]).toEqual([{ ...PLAIN, file: 'asset:camper-tekening-ondergrond' }, 'camper-tekening-ondergrond']);
    expect(s.says()).toContain('Bewaard in Bestanden als camper-tekening-ondergrond.');
    expect(s.panel.shadowRoot!.querySelector('[role="status"]')!.textContent).toContain('Bewaard in Bestanden');
  });

  test('the names are in the language of now', async () => {
    const s = await open(undefined, { lang: 'en' });
    await s.press('Choose a drawing (SVG)');
    await s.choose('asset:camper-tekening');
    await s.dark('Invert');
    expect(s.ground()).toMatchObject({ file: 'asset:camper-tekening-underlay', darkFile: 'asset:camper-tekening-underlay-dark' });
  });

  test('while it is made that is there to read, and nothing else can be chosen', async () => {
    let done!: (file: NewFile | null) => void;
    vi.mocked(photoOfDrawing).mockReturnValue(new Promise((resolve) => { done = resolve; }));
    const s = await open();
    await s.press('Tekening (SVG) kiezen');
    await s.choose('asset:camper-tekening');
    expect([s.says().includes('Bezig met de ondergrond…'), s.button('Foto kiezen')!.disabled]).toEqual([true, true]);
    done(null);
    await s.settled();
    expect([s.says().includes('Bezig'), s.button('Foto kiezen')!.disabled]).toEqual([false, false]);
  });

  test('when it does not work nothing changes, and why is there until something else is done', async () => {
    const s = await open();
    const draw = async () => { await s.press('Tekening (SVG) kiezen'); await s.choose('asset:camper-tekening'); };
    vi.mocked(photoOfDrawing).mockResolvedValueOnce(null);
    await draw();
    expect(s.says()).toContain('Dat lukte niet. Kies een andere foto of tekening.');
    s.source.refuse('full');
    await draw();
    expect(s.says()).toContain('Bestanden is vol. Ruim op, en leeg daarna Net weggegooid.');
    expect(s.says()).not.toContain('Dat lukte niet');
    s.source.add.mockRejectedValueOnce(new Error('away'));
    await draw();
    expect(s.says()).toContain('Dit lukte niet; er is niets veranderd.');
    expect([s.edits, s.names().length]).toEqual([[], 4]);
    await s.press('Foto kiezen');
    await s.choose('asset:camper');
    expect(s.says()).not.toContain('lukte niet');
  });

  test('what comes when the panel went on to another floor, or is gone, does nothing', async () => {
    const s = await open();
    await s.press('Foto kiezen');
    s.panel.floor = 'f-up';
    await s.settled();
    await s.choose('asset:camper');
    let done!: (file: NewFile | null) => void;
    vi.mocked(photoOfDrawing).mockReturnValue(new Promise((resolve) => { done = resolve; }));
    await s.press('Tekening (SVG) kiezen');
    await s.choose('asset:camper-tekening');
    s.panel.remove();
    done(await made('photo')({ info: { name: 'x' } } as FoundFile, 'ondergrond'));
    await s.settled();
    expect([s.edits, s.source.add.mock.calls]).toEqual([[], []]);
  });
});

describe('a floor that is not there any more', () => {
  test('leaves what lies under the first one, as that is the one that is shown', async () => {
    const s = await open(PLAIN);
    s.panel.floor = 'f-gone';
    await s.settled();
    await s.say(s.slider(), 'commit', { fraction: 1 });
    expect([s.ground(), s.edits.at(-1)!.group]).toEqual([{ ...PLAIN, opacity: 0.1 }, 'plan:ground:f-in']);
  });

  test('takes along what was asked for it: that does not come under another one', async () => {
    const s = await open(PLAIN);
    s.panel.floor = 'f-up';
    await s.settled();
    await s.press('Foto kiezen');
    const plan = s.panel.section!.plan!;
    s.panel.section = { ...s.panel.section!, plan: { ...plan, view: { floors: plan.view.floors.slice(0, 1) } } };
    await s.choose('asset:strand');
    expect([s.edits, s.ground()]).toEqual([[], PLAIN]);
  });
});

describe('what lies there', () => {
  test('has its name, under one it had before too, and can fit or fill', async () => {
    const s = await open({ ...PLAIN, file: 'asset:strand-oud' });
    expect(s.says()).toContain('strand');
    expect(s.says()).not.toContain('strand-oud');
    expect([s.fit().label, s.fit().value, s.fit().options.map(({ label }) => label)]).toEqual(['Hoe hij past', 'contain', ['Passend', 'Vullend']]);
    await s.say(s.fit(), 'change', { value: 'cover' });
    expect(s.ground()).toMatchObject({ fit: 'cover', file: 'asset:strand-oud' });
  });

  test('can be seen through up to 90 percent, and moving that is one step to undo', async () => {
    const s = await open({ ...PLAIN, opacity: 0.55 });
    expect([s.slider().label, s.slider().fraction, s.slider().valueText, s.says().includes('45%')]).toEqual(['Doorzichtigheid', 0.5, '45 procent', true]);
    for (const [type, fraction] of [['slide', 1], ['slide', 0.4], ['commit', 0.4], ['commit', 0]] as const) await s.say(s.slider(), type, { fraction });
    // the end of a move is no change of its own
    expect(s.edits.map(({ group, edit }) => [group, edit.type === 'set-plan' && edit.plan!.floors[0]!.ground!.opacity])).toEqual([0.1, 0.64, 1].map((opacity) => ['plan:ground:f-in', opacity]));
  });

  test('can be another one, which fits and shows through as the one before', async () => {
    const s = await open({ file: 'asset:camper', fit: 'cover', opacity: 0.4, dark: 'other', darkFile: 'asset:nacht' });
    await s.press('Andere');
    expect(s.asked.at(-1)!.kind).toBe('picture');
    await s.choose('asset:strand');
    expect(s.ground()).toEqual({ file: 'asset:strand', fit: 'cover', opacity: 0.4, dark: 'other', darkFile: 'asset:nacht' });
    await s.press('Andere');
    await s.choose('asset:camper-tekening');
    expect(s.ground()!.file).toBe('asset:camper-tekening-ondergrond');
  });

  test('can be taken away, and then there are the two ways to begin', async () => {
    const s = await open(PLAIN);
    await s.press('Ondergrond weghalen');
    expect([s.ground(), s.buttons(), (deepActiveElement(document)!.getRootNode() as ShadowRoot).host]).toEqual([undefined, ['Foto kiezen', 'Tekening (SVG) kiezen'], s.button('Foto kiezen')]);
  });

  test('that is gone from the files, or cannot be read or shown, says so and can be replaced', async () => {
    const why = async (ground: PlanGround, how?: Parameters<typeof open>[1]) => { const s = await open(ground, how); expect(s.button('Andere')).toBeDefined(); return s.says(); };
    expect(await why({ ...PLAIN, file: 'asset:oude-tekening' })).toMatch(/De ondergrond ontbreekt in Bestanden.*oude-tekening/);
    expect(await why(PLAIN, { files: [{ name: 'camper', lost: 'missing' }] })).toContain('De inhoud van dit bestand is weg van de Homey.');
    expect(await why(PLAIN, { safe: true })).toContain('In de veilige stand zijn foto’s niet te zien.');
    expect(await why({ ...PLAIN, dark: 'other', darkFile: 'asset:weg' })).toContain('De ondergrond ontbreekt in Bestanden');
    expect(await why(PLAIN)).not.toMatch(/ontbreekt|weg van|veilige/);
  });

  test('is not said to be gone while it is not known what there is', async () => {
    const s = await open({ ...PLAIN, file: 'asset:weg' });
    s.source.say({ why: 'wait' });
    s.panel.requestUpdate();
    await s.settled();
    expect(s.says()).not.toContain('ontbreekt');
  });
});

describe('in the dark', () => {
  test('there are four ways', async () => {
    const s = await open(PLAIN);
    expect([s.radio().label, s.radio().value, s.radio().options.map(({ label }) => label), s.off()]).toEqual(['In het donker', 'keep', ['Een andere ondergrond', 'Omkeren', 'Dimmen', 'Zo laten'], []]);
  });

  test('turned around is a copy that is made once, and is the same one the next time', async () => {
    const s = await open(PLAIN);
    await s.dark('Omkeren');
    expect([s.ground(), s.radio().value]).toEqual([{ ...PLAIN, dark: 'invert', darkFile: 'asset:camper-donker' }, 'invert']);
    expect(vi.mocked(darkCopy).mock.calls.map(([from, ending]) => [nameOf(from), ending])).toEqual([['camper', 'donker']]);
    expect(s.says()).toContain('Bewaard in Bestanden als camper-donker.');
    await s.dark('Dimmen');
    await s.dark('Omkeren');
    expect([s.ground()!.darkFile, s.names().filter((name) => name.startsWith('camper-donker'))]).toEqual(['asset:camper-donker', ['camper-donker']]);
    // nothing was kept this time
    expect(s.says()).not.toContain('Bewaard');
  });

  test('dimmed, or as it is, keeps nothing', async () => {
    const s = await open({ ...PLAIN, dark: 'other', darkFile: 'asset:nacht' });
    await s.dark('Dimmen');
    expect(s.ground()).toEqual({ ...PLAIN, dark: 'dim' });
    await s.dark('Zo laten');
    expect([s.ground(), s.source.add.mock.calls, s.source.change.mock.calls]).toEqual([PLAIN, [], []]);
  });

  test('another one asks for a second file, and only is another one once there is one', async () => {
    const s = await open(PLAIN);
    await s.dark('Een andere ondergrond');
    expect([s.asked.map(({ kind }) => kind), s.edits]).toEqual([['picture'], []]);
    await s.choose(null);
    expect([s.edits, s.radio().value]).toEqual([[], 'keep']);
    await s.dark('Een andere ondergrond');
    await s.choose('asset:nacht');
    expect(s.ground()).toEqual({ ...PLAIN, dark: 'other', darkFile: 'asset:nacht' });
    // its name is there, and it can be yet another one, also of a drawing
    expect(s.says()).toContain('nacht');
    (deepAll(s.panel, 'mh-button') as MhButton[]).filter((b) => b.textContent!.trim() === 'Andere')[1]!.click();
    await s.settled();
    await s.choose('asset:camper-tekening');
    expect(s.ground()).toEqual({ ...PLAIN, dark: 'other', darkFile: 'asset:camper-tekening-ondergrond' });
  });

  test('whoever asked for another one has the focus again, also when nothing was chosen', async () => {
    const s = await open(PLAIN);
    const focused = () => { const element = deepActiveElement(document)!; return [(element.getRootNode() as ShadowRoot).host, element.getAttribute('aria-label')]; };
    await s.dark('Een andere ondergrond');
    await s.choose(null);
    expect(focused()).toEqual([s.radio(), 'Zo laten']);
    await s.dark('Een andere ondergrond');
    await s.choose('asset:nacht');
    expect(focused()).toEqual([s.radio(), 'Een andere ondergrond']);
    const button = (deepAll(s.panel, 'mh-button') as MhButton[]).filter((b) => b.textContent!.trim() === 'Andere')[1]!;
    button.click();
    await s.settled();
    await s.choose(null);
    expect(focused()[0]).toBe(button);
  });

  test('a copy that another browser made is used too, and nothing is made or kept', async () => {
    const dark = { width: 1600, height: 900, average: '#0c0f22' };
    const s = await open(PLAIN, { files: [{ name: 'camper', average: '#f1f0dd' }, { name: 'camper-donker', ...dark, average: '#804020' }, { name: 'camper-donker-2', ...dark }] });
    await s.dark('Omkeren');
    expect([s.ground(), vi.mocked(darkCopy).mock.calls, s.source.add.mock.calls]).toEqual([{ ...PLAIN, dark: 'invert', darkFile: 'asset:camper-donker-2' }, [], []]);
    expect(s.says()).not.toContain('Bewaard');
  });

  test('when the copy does not come it stays as it was', async () => {
    vi.mocked(darkCopy).mockResolvedValue(null);
    const s = await open(PLAIN);
    await s.dark('Omkeren');
    expect([s.edits, s.radio().value, s.says().includes('Dat lukte niet.')]).toEqual([[], 'keep', true]);
  });

  test('another photo gets a copy of its own, in the same step', async () => {
    const s = await open({ ...PLAIN, dark: 'invert', darkFile: 'asset:camper-donker' });
    await s.press('Andere');
    await s.choose('asset:camper-tekening');
    expect([s.edits.length, s.ground()]).toEqual([1, { ...PLAIN, file: 'asset:camper-tekening-ondergrond', dark: 'invert', darkFile: 'asset:camper-tekening-ondergrond-donker' }]);
    expect(s.says()).toContain('Bewaard in Bestanden als camper-tekening-ondergrond, camper-tekening-ondergrond-donker.');
  });

  test('the copy is named after the photo as it is kept, and only made anew when it is another one', async () => {
    const s = await open({ ...PLAIN, dark: 'invert', darkFile: 'asset:camper-donker' }, { files: [...FILES, { name: 'camper-tekening-ondergrond' }] });
    await s.press('Andere');
    await s.choose('asset:camper-tekening');
    expect(s.ground()).toMatchObject({ file: 'asset:camper-tekening-ondergrond-2', darkFile: 'asset:camper-tekening-ondergrond-2-donker' });
    await s.press('Andere');
    await s.choose('asset:camper-tekening');
    expect([s.edits.length, s.source.add.mock.results.length]).toEqual([1, 3]);
  });

  test('without its copy for the dark a new photo is not kept either, and nothing changes', async () => {
    const start: PlanGround = { ...PLAIN, dark: 'invert', darkFile: 'asset:nacht' };
    const s = await open(start);
    changing(s.source);
    const draw = async () => { await s.press('Andere'); await s.choose('asset:camper-tekening'); };
    // it cannot be made
    vi.mocked(darkCopy).mockResolvedValueOnce(null);
    await draw();
    expect([s.source.add.mock.calls, s.says().includes('Dat lukte niet.')]).toEqual([[], true]);
    // it does not fit any more: then what did fit goes again, for good
    const { add } = s.source;
    const real = add.getMockImplementation()!;
    add.mockImplementationOnce(real).mockResolvedValueOnce({ no: 'full' });
    await draw();
    expect([s.names(), s.source.view().trash, s.says().includes('Bestanden is vol.'), s.says().includes('Bewaard')]).toEqual([FILES.map(({ name }) => name), [], true, false]);
    // and when it cannot be taken back either, its name is there
    add.mockImplementationOnce(real).mockResolvedValueOnce({ no: 'busy' });
    s.source.change.mockResolvedValueOnce({ no: 'busy' });
    await draw();
    expect(s.says()).toContain('De Homey is nog bezig. Probeer het zo nog eens. Bewaard in Bestanden als camper-tekening-ondergrond.');
    expect([s.edits, s.ground()]).toEqual([[], start]);
  });

  test('what is kept when nobody waits for it any more goes again', async () => {
    const s = await open(PLAIN);
    changing(s.source);
    const { add } = s.source;
    const real = add.getMockImplementation()!;
    let go!: () => void;
    add.mockImplementationOnce(async (file) => { await new Promise<void>((done) => { go = done; }); return real(file); });
    await s.dark('Omkeren');
    await s.press('Ondergrond weghalen');
    go();
    await s.settled();
    expect([s.ground(), s.names(), s.source.view().trash, s.says().includes('Bewaard')]).toEqual([undefined, FILES.map(({ name }) => name), [], false]);
  });

  test('what was lost and is whole again is not taken back', async () => {
    const s = await open({ ...PLAIN, dark: 'invert', darkFile: 'asset:nacht' }, { files: [...FILES, { name: 'camper-tekening-ondergrond', lost: 'missing' }] });
    changing(s.source);
    s.source.add.mockImplementationOnce(s.source.add.getMockImplementation()!).mockResolvedValueOnce({ no: 'full' });
    await s.press('Andere');
    await s.choose('asset:camper-tekening');
    expect(s.source.view().files.find(({ name }) => name === 'camper-tekening-ondergrond')).toMatchObject({ name: 'camper-tekening-ondergrond' });
    expect([s.source.change.mock.calls, s.source.view().files.some(({ lost }) => lost), s.edits]).toEqual([[], false, []]);
  });

  test('a copy that comes after the photo was taken away does nothing', async () => {
    let done!: (file: NewFile | null) => void;
    vi.mocked(darkCopy).mockReturnValue(new Promise((resolve) => { done = resolve; }));
    const s = await open(PLAIN);
    await s.dark('Omkeren');
    expect(s.radio().disabled).toBe(true);
    await s.press('Ondergrond weghalen');
    done(await made('dark')({ info: { name: 'camper' } } as FoundFile, 'donker'));
    await s.settled();
    expect([s.ground(), s.source.add.mock.calls, s.says().includes('Bezig'), s.button('Foto kiezen')!.disabled]).toEqual([undefined, [], false, false]);
  });

  test('what is changed while the copy is made stays, and a copy of what does not lie there any more does nothing', async () => {
    const waits: ((file: NewFile) => void)[] = [];
    vi.mocked(darkCopy).mockImplementation(() => new Promise((resolve) => { waits.push(resolve); }));
    const s = await open({ ...PLAIN, dark: 'invert', darkFile: 'asset:nacht' });
    const come = async (name: string) => { waits.shift()!(await made('dark')({ info: { name } } as FoundFile, 'donker')); await s.settled(); };
    await s.press('Andere');
    await s.choose('asset:strand');
    await s.say(s.slider(), 'commit', { fraction: 1 });
    await come('strand');
    expect(s.ground()).toEqual({ file: 'asset:strand', fit: 'contain', opacity: 0.1, dark: 'invert', darkFile: 'asset:strand-donker' });
    await s.dark('Zo laten');
    await s.dark('Omkeren');
    // as by a step back
    await s.lay({ ...PLAIN, file: 'asset:nacht' });
    await come('strand');
    expect([s.ground(), s.radio().value, s.radio().disabled]).toEqual([{ ...PLAIN, file: 'asset:nacht' }, 'keep', false]);
  });

  test('what came of it is said in a place that is always there, so that it is read out', async () => {
    const s = await open(PLAIN);
    const place = s.panel.shadowRoot!.querySelector('[role="status"]')!;
    expect(getComputedStyle(place).display).not.toBe('none');
    await s.dark('Omkeren');
    expect([s.panel.shadowRoot!.querySelector('[role="status"]') === place, place.textContent!.includes('Bewaard')]).toEqual([true, true]);
  });
});

describe('who may keep nothing', () => {
  const only = async (ground: PlanGround | undefined, way: Parameters<ReturnType<typeof fakeFiles>['say']>[0]) => {
    const s = await open(ground);
    s.source.say(way);
    s.panel.requestUpdate();
    await s.settled();
    return s;
  };

  test('can only choose a photo that is there, and reads why', async () => {
    const s = await only(undefined, { mayChange: false });
    expect([s.button('Foto kiezen')!.disabled, s.button('Tekening (SVG) kiezen')!.disabled]).toEqual([false, true]);
    expect(s.says()).toContain('Dit apparaat mag alleen kijken.');
    await s.press('Foto kiezen');
    await s.choose('asset:camper');
    expect([s.ground(), s.off()]).toEqual([PLAIN, ['invert']]);
    for (const act of [() => s.press('Andere'), () => s.dark('Een andere ondergrond')]) { await act(); expect(s.asked.at(-1)!.kind).toBe('photo'); await s.choose(null); }
    await s.dark('Omkeren');
    expect([s.source.add.mock.calls, s.ground()]).toEqual([[], PLAIN]);
    expect((await only(PLAIN, { mayChange: false, where: 'door' })).says()).toContain('Onderweg kun je bestanden alleen bekijken.');
    expect((await only(PLAIN, { why: 'update' })).says()).toContain('Werk het appje op je Homey bij');
  });

  test('keeps the copy there is, and another photo has none', async () => {
    const s = await only({ ...PLAIN, dark: 'invert', darkFile: 'asset:nacht' }, { mayChange: false });
    expect(s.radio().value).toBe('invert');
    await s.press('Andere');
    await s.choose('asset:strand');
    expect(s.ground()).toEqual({ ...PLAIN, file: 'asset:strand' });
  });
});
