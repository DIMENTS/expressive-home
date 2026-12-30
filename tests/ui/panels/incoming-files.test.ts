// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Incoming } from '../../../src/files/incoming';
import { FILE_LIMITS, INCOMING_LIMITS } from '../../../src/files/limits';
import type { PrepareTools } from '../../../src/files/prepare';
import type { SeenFile } from '../../../src/files/types';
import { createTranslate, t } from '../../../src/i18n';
import type { MhIncomingFiles } from '../../../src/ui/panels/incoming-files';
import '../../../src/ui/panels/incoming-files';
import { jpegOf, woff2Of } from '../../helpers/file-bytes';
import { fakeDrawing } from '../../helpers/fake-drawing';
import { fakeFiles, filesContext } from '../../helpers/files';
import { mount, record } from '../../helpers/mount';

// The files that a package brings, before anybody says yes: what they are and what they are for, and nothing of them anywhere.

const stops: (() => void)[] = [];
beforeEach(() => { vi.stubGlobal('fetch', vi.fn()); });
afterEach(() => { document.body.replaceChildren(); stops.splice(0).forEach((stop) => { stop(); }); vi.unstubAllGlobals(); });

const svg = (inside: string): Uint8Array => new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${inside}</svg>`);
const SUN = svg('<path d="M4 4h16v16H4z"/>');
const PHOTO: Incoming = { name: 'avondmeer', kind: 'photo', bytes: jpegOf(1600, 1000), for: ['Achtergrond', 'Tegel Woonkamer'] };
const ICON: Incoming = { name: 'zon', kind: 'icon', bytes: SUN, for: ['Tegel Lamp'] };
const FONT: Incoming = { name: 'krul', kind: 'font', bytes: woff2Of([1, 47]), for: [] };
const BAD: Incoming = { name: 'kwaad', kind: 'icon', bytes: svg('<script>go()</script>'), for: ['Tegel Slot'] };

const text = (element: Element | null | undefined): string => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

async function shown(offered: readonly Incoming[], files: Partial<SeenFile>[] = [], { colours = ['#c81e28', '#2050a0'], bytes = {}, way = {}, props = {} }: { colours?: string[]; bytes?: Record<string, Uint8Array>; way?: Record<string, unknown>; props?: Record<string, unknown> } = {}) {
  const fake = fakeDrawing({ width: 1600, height: 1000 });
  stops.push(fake.stop);
  const tools: PrepareTools = { drawing: fake.drawing, colours: async () => ({ colours, average: colours[0]! }), font: async () => {} };
  const source = fakeFiles(files, bytes);
  source.say(way);
  const element = document.createElement('mh-incoming-files') as MhIncomingFiles;
  const ready = record<{ can: boolean }>(element, 'incoming-ready');
  Object.assign(element, { t, tools, files: filesContext(source), offered, ...props });
  document.body.append(element);
  source.onChange(() => { element.files = filesContext(source); });
  const root = element.shadowRoot!;
  const wait = async (): Promise<void> => {
    await element.updateComplete;
    await vi.waitFor(() => { expect(root.querySelector('[aria-busy="true"]')).toBeNull(); }, { interval: 5 });
    await element.updateComplete;
  };
  return {
    element, source, ready, root, wait,
    rows: (): HTMLElement[] => [...root.querySelectorAll('li')],
    lines: (): string[][] => [...root.querySelectorAll('li')].map((row) => [...row.querySelectorAll('.name, .said')].map(text)),
    notes: (): string[] => [...root.querySelectorAll('mh-note')].map(text),
    can: (): boolean | undefined => ready.at(-1)?.can,
  };
}

describe('before the yes', () => {
  test('where the window around them says what they are there is only the list, with a name for who does not see that', async () => {
    const p = await shown([ICON], [], { props: { bare: true } });
    await p.wait();
    expect(p.root.querySelector('h3, .lead')).toBeNull();
    expect(p.root.querySelector('ul')!.getAttribute('aria-label')).toBe('Bestanden in dit pakket');
    expect(p.rows()).toHaveLength(1);
  });

  test('whoever decides about it hears what waits, once all of it was looked at', async () => {
    const p = await shown([ICON, FONT, BAD], [{ name: 'zon', kind: 'icon' }]);
    expect(p.element.waiting()).toEqual([]);
    await p.wait();
    expect(p.element.waiting()).toMatchObject([
      { asked: 'zon', name: 'zon-2', kind: 'icon', colours: ['#c81e28', '#2050a0'], average: '#c81e28', why: null }, { asked: 'krul', name: 'krul', kind: 'font', why: null }, { asked: 'kwaad', why: 'svg-empty' }]);
    p.element.remove();
    expect(p.element.waiting()).toEqual([]);
  });

  test('of every file stands there what it is called, its kind and size, what it is for and what it looks like', async () => {
    const p = await shown([PHOTO, ICON, FONT]);
    await p.wait();
    expect([text(p.root.querySelector('h3')), text(p.root.querySelector('.lead'))]).toEqual(['Bestanden in dit pakket', 'Ze blijven in deze browser tot je ze toestaat.']);
    expect(p.lines()).toEqual([
      ['avondmeer', 'Foto · 1 kB', 'Voor Achtergrond en Tegel Woonkamer'], ['zon', 'Icoon · 1 kB', 'Voor Tegel Lamp'], ['krul', 'Letter · 1 kB'],
    ]);
    const [photo, icon, font] = p.rows();
    expect(photo!.querySelector<HTMLElement & { src: string }>('mh-photo')!.src).toMatch(/^data:image\/webp;base64,/);
    expect(icon!.querySelector<HTMLElement & { src: string; fit: string }>('mh-photo')).toMatchObject({ src: `data:image/svg+xml,${encodeURIComponent(new TextDecoder().decode(SUN))}`, fit: 'contain' });
    expect([font!.querySelector('mh-photo'), font!.querySelector('mh-icon')!.getAttribute('name')]).toEqual([null, 'text_fields']);
    expect([p.can(), p.notes()]).toEqual([true, []]);
    expect([p.source.add.mock.calls, vi.mocked(fetch).mock.calls]).toEqual([[], []]);
  });

  test('an icon in one colour has the colour of the text, as it will have on the dashboard', async () => {
    const p = await shown([ICON], [], { colours: ['#000000'] });
    await p.wait();
    expect(p.rows()[0]!.querySelector('mh-photo')).toBeNull();
    expect(p.rows()[0]!.querySelector<HTMLElement>('.mask')!.style.getPropertyValue('--_picture')).toBe(`url("data:image/svg+xml,${encodeURIComponent(new TextDecoder().decode(SUN))}")`);
  });

  test('while it is looked at that is said, and nothing can be allowed yet', async () => {
    const p = await shown([PHOTO]);
    await p.element.updateComplete;
    expect([text(p.root.querySelector('[role="status"]')), p.rows(), p.can()]).toEqual(['Bestanden laden', [], false]);
    await p.wait();
    expect([p.root.querySelector('[role="status"]')?.textContent?.trim() ?? '', p.can()]).toEqual(['', true]);
  });

  test('one that is no good says why, and shows nothing of what came in', async () => {
    const p = await shown([BAD]);
    await p.wait();
    expect(p.lines()).toEqual([['kwaad', 'Icoon · 1 kB', 'Voor Tegel Slot', 'Na het schoonmaken bleef er niets te tekenen over; niets bewaard']]);
    expect([p.rows()[0]!.classList.contains('failed'), p.rows()[0]!.querySelector('mh-photo, .mask'), p.root.innerHTML.includes('data:')]).toEqual([true, null, false]);
  });

  test('of one that is too large is said how large it may be', async () => {
    const large = new Uint8Array(FILE_LIMITS.font + 1);
    large.set(FONT.bytes);
    const p = await shown([{ ...FONT, bytes: large }]);
    await p.wait();
    expect(p.lines()[0]).toEqual(['krul', 'Letter · 1,5 MB', 'Dit bestand is groter dan 1,5 MB; niets bewaard']);
  });

  test('one whose name is taken says under which it comes in; one that is there already says nothing', async () => {
    const p = await shown([PHOTO, ICON], [{ name: 'avondmeer' }, { name: 'zon', kind: 'icon', bytes: SUN.length }], { bytes: { zon: SUN } });
    await p.wait();
    expect(p.lines()).toEqual([
      ['avondmeer-2', 'Foto · 1 kB', 'Voor Achtergrond en Tegel Woonkamer', 'Komt binnen als avondmeer-2, want avondmeer bestaat al.'], ['zon', 'Icoon · 1 kB', 'Voor Tegel Lamp'],
    ]);
    expect([...p.element.renamed()]).toEqual([['avondmeer', 'avondmeer-2']]);
  });

  test('one that the house has under another name does not come in, and that is said', async () => {
    const p = await shown([PHOTO, ICON], [{ name: 'avondmeer' }, { name: 'avondmeer-2', bytes: PHOTO.bytes.length }, { name: 'ster', kind: 'icon', bytes: SUN.length, aliases: ['zon'] }], { bytes: { 'avondmeer-2': PHOTO.bytes, ster: SUN } });
    await p.wait();
    expect(p.lines().map((lines) => [lines[0], lines.at(-1)])).toEqual([['avondmeer-2', 'Staat al in Bestanden, als avondmeer-2.'], ['ster', 'Staat al in Bestanden, als ster.']]);
    expect(await p.element.accept()).toEqual({ added: [], failed: [] });
    p.element.t = createTranslate('en');
    await p.wait();
    expect(p.lines()[1]!.at(-1)).toBe('Already in Files, as ster.');
  });

  test('in English as well', async () => {
    const p = await shown([PHOTO], [], { props: { t: createTranslate('en') } });
    await p.wait();
    expect(p.lines()).toEqual([['avondmeer', 'Photo · 1 kB', 'For Achtergrond and Tegel Woonkamer']]);
  });

  test('a package without files shows nothing at all, and nothing holds it up', async () => {
    const p = await shown([]);
    await p.element.updateComplete;
    expect([p.root.querySelector('section'), p.can()]).toEqual([null, true]);
    expect(await p.element.accept()).toEqual({ added: [], failed: [] });
  });
});

describe('where it cannot come in', () => {
  test('without room is said how much too little there is, until there is enough', async () => {
    const p = await shown([PHOTO], [{ name: 'groot', bytes: FILE_LIMITS.bytes - 40_000 }]);
    await p.wait();
    expect([p.notes(), p.can()]).toEqual([['Hier is 2 kB te weinig ruimte voor.'], false]);
    p.source.put([]);
    await p.wait();
    expect([p.notes(), p.can()]).toEqual([[], true]);
  });

  test('with too many files there', async () => {
    const p = await shown([ICON], Array.from({ length: FILE_LIMITS.files }, (_, n) => ({ name: `f-${n}`, bytes: 1, small: 0 })));
    await p.wait();
    expect([p.notes(), p.can()]).toEqual([['Er passen hooguit 500 bestanden in Bestanden; met dit pakket is dat 1 te veel. Ruim op, en leeg daarna Net weggegooid.'], false]);
  });

  test('with room for some of them is said how many too many there are', async () => {
    const p = await shown([PHOTO, ICON, FONT], Array.from({ length: FILE_LIMITS.files - 1 }, (_, n) => ({ name: `f-${n}`, bytes: 1, small: 0 })));
    await p.wait();
    expect([p.notes(), p.can()]).toEqual([['Er passen hooguit 500 bestanden in Bestanden; met dit pakket is dat 2 te veel. Ruim op, en leeg daarna Net weggegooid.'], false]);
    p.element.t = createTranslate('en');
    await p.wait();
    expect(p.notes()).toEqual(['Files holds at most 500 files; with this pack that is 2 too many. Tidy up, then empty Just deleted.']);
  });

  test('when the house has no room although there seemed to be, no number of what is too much is made up', async () => {
    for (const [no, said] of [['full', 'Bestanden is vol. Ruim op, en leeg daarna Net weggegooid.'], ['count', 'Er staan al 2 bestanden; meer past niet. Ruim eerst op.']] as const) {
      const p = await shown([ICON], [{ name: 'meer' }, { name: 'bos' }]);
      await p.wait();
      p.source.refuse(no);
      await p.element.accept();
      await p.wait();
      expect(p.notes()).toEqual([said]);
    }
  });

  test('where nothing may be changed it says where it can be done', async () => {
    for (const [way, said] of [
      [{ where: 'door', mayChange: false }, 'Onderweg kun je bestanden alleen bekijken. Toevoegen en weggooien kan thuis.'],
      [{ mayChange: false }, 'Dit apparaat mag alleen kijken. Toevoegen en weggooien kan op een apparaat dat mag bewerken.'],
    ] as const) {
      const p = await shown([ICON], [], { way });
      await p.wait();
      expect([p.notes(), p.can(), p.lines().length]).toEqual([[said], false, 1]);
    }
  });

  test('more than a package may bring is refused in one line', async () => {
    const p = await shown(Array.from({ length: INCOMING_LIMITS.files + 1 }, (_, n) => ({ ...ICON, name: `i-${n}` })));
    await p.wait();
    expect([p.notes(), p.rows(), p.can(), p.root.querySelector('.lead')]).toEqual([['Dit pakket brengt te veel mee. Samen mogen het hooguit 200 bestanden zijn, en 8 MB.'], [], false, null]);
    expect(await p.element.accept()).toEqual({ added: [], failed: [] });
  });

  test('a page without files', async () => {
    const p = await shown([ICON], [], { props: { files: undefined } });
    await p.wait();
    expect(p.can()).toBe(false);
  });
});

describe('the yes, the no and another package', () => {
  test('only the yes brings it in, and then it says what came of it', async () => {
    const p = await shown([PHOTO, BAD, ICON]);
    await p.wait();
    expect(await p.element.accept()).toEqual({ added: ['avondmeer', 'zon'], failed: [] });
    expect(p.source.view().files.map(({ name }) => name)).toEqual(['avondmeer', 'zon']);
  });

  test('what the house refuses is said: of one file with that file, of everything once', async () => {
    const p = await shown([PHOTO, ICON]);
    await p.wait();
    p.source.add.mockImplementationOnce(async () => ({ no: 'kind' }));
    expect((await p.element.accept()).failed).toEqual([{ name: 'avondmeer', no: 'kind' }]);
    await p.wait();
    expect([p.lines().map((lines) => lines.at(-1)), p.notes()]).toEqual([['De Homey herkent dit bestand niet; er is niets bewaard.', 'Voor Tegel Lamp'], []]);
    p.source.refuse('unreachable');
    await p.element.accept();
    await p.wait();
    expect([p.lines().map((lines) => lines.at(-1)), p.notes()]).toEqual([['Voor Achtergrond en Tegel Woonkamer', 'Voor Tegel Lamp'], ['De Homey antwoordt niet; er is niets bewaard.']]);
    p.source.refuse(null);
    await p.element.accept();
    await p.wait();
    expect(p.notes()).toEqual([]);
  });

  test('when a part came in before the house stopped answering, it does not say that nothing was saved', async () => {
    const p = await shown([PHOTO, ICON]);
    await p.wait();
    const real = p.source.add.getMockImplementation()!;
    p.source.add.mockImplementationOnce(real).mockImplementationOnce(async () => ({ no: 'unreachable' }));
    await p.element.accept();
    await p.wait();
    expect([p.notes(), p.can()]).toEqual([['De Homey antwoordt niet meer. Een deel is al binnen; probeer het zo nog eens voor de rest.'], true]);
    // also when nothing more came in the next time
    p.source.refuse('unreachable');
    await p.element.accept();
    p.element.t = createTranslate('en');
    await p.wait();
    expect(p.notes()).toEqual(['The Homey no longer answers. Some of these are in already; try again in a moment for the rest.']);
    p.source.refuse(null);
    await p.element.accept();
    await p.wait();
    expect(p.notes()).toEqual([]);
  });

  test('when the window goes there is nothing left of it, and it says so when it comes back', async () => {
    const p = await shown([PHOTO, ICON], [{ name: 'zon', kind: 'icon' }]);
    await p.wait();
    p.element.remove();
    expect([p.element.renamed().size, await p.element.accept(), p.source.add.mock.calls]).toEqual([0, { added: [], failed: [] }, []]);
    await p.element.updateComplete;
    expect(p.root.innerHTML).not.toContain('data:');
    document.body.append(p.element);
    await p.wait();
    expect([p.rows().length, p.element.renamed().size]).toEqual([2, 1]);
  });

  test('when the window goes after a yes that was refused, nothing of that is left either', async () => {
    const p = await shown([ICON]);
    await p.wait();
    p.source.refuse('full');
    await p.element.accept();
    await p.wait();
    expect(p.notes()).toHaveLength(1);
    p.element.remove();
    await p.element.updateComplete;
    expect(p.notes()).toEqual([]);
  });

  test('when the window goes while only a part is in, that part goes from the house as well', async () => {
    const p = await shown([PHOTO, ICON]);
    await p.wait();
    const real = p.source.add.getMockImplementation()!;
    p.source.add.mockImplementationOnce(real).mockImplementationOnce(async () => ({ no: 'busy' }));
    await p.element.accept();
    p.element.remove();
    const { claim } = p.source.add.mock.calls[0]![0];
    expect(claim).toMatch(/^[0-9a-z]{12}$/);
    await vi.waitFor(() => { expect(p.source.change.mock.calls[0]).toEqual([[{ do: 'remove', name: 'avondmeer', claim }]]); });
  });

  test('nothing is shown of a package that was let go of while it was looked at', async () => {
    const p = await shown([PHOTO, FONT]);
    await p.element.updateComplete;
    p.element.offered = [ICON];
    await p.wait();
    expect(p.lines().map(([name]) => name)).toEqual(['zon']);
    p.element.offered = [];
    await p.wait();
    expect([p.rows(), p.root.querySelector('section')]).toEqual([[], null]);
    expect(p.source.add).not.toHaveBeenCalled();
  });
});

test('it can stand on a page before anything is asked of it', async () => {
  const element = await mount<MhIncomingFiles>('mh-incoming-files');
  expect(element.shadowRoot!.querySelector('section')).toBeNull();
});
