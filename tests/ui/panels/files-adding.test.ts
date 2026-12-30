// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { FILE_LIMITS } from '../../../src/files/limits';
import type { FileProblem, PrepareTools } from '../../../src/files/prepare';
import type { FilesNo, SeenFile } from '../../../src/files/types';
import type { FoundUse } from '../../../src/files/uses';
import { createTranslate, t } from '../../../src/i18n';
import { acceptOf, type FilesAddedDetail, type MhFilesAdding } from '../../../src/ui/panels/files-adding';
import '../../../src/ui/panels/files-adding';
import '../../../src/ui/parts/sheet';
import { fakeDrawing, type Way } from '../../helpers/fake-drawing';
import { cameraNote, exifSegment, gifOf, gifPicture, jpegOf, pngOf, woff2Of } from '../../helpers/file-bytes';
import { fakeFiles, filesContext } from '../../helpers/files';
import { record } from '../../helpers/mount';

// Adding files: from choosing, dropping or pasting them to what is kept of each, and what is said when that does not work.

const stops: (() => void)[] = [];
beforeEach(() => { vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: fine)' })); });
afterEach(() => { document.body.replaceChildren(); stops.splice(0).forEach((stop) => { stop(); }); vi.unstubAllGlobals(); });

const letters = (text: string): Uint8Array => new TextEncoder().encode(text);
const DRAWING = letters('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>');
const FONT = woff2Of([1, 2, 3, 4, 5, 6, 7, 8, 10, 11]);
/** On its side: a camera wrote in it that it has to be turned a quarter. */
const LYING = jpegOf(1920, 1440, { before: [exifSegment(cameraNote(6))] });
/** Of an iPhone; nobody can say of it whether it lay on its side. */
const HEIC = Uint8Array.from([0, 0, 0, 24, ...letters('ftypheic'), 0, 0, 0, 0, ...letters('mif1heic'), ...new Uint8Array(20)]);
const file = (name: string, bytes: Uint8Array = jpegOf(1600, 1000)): File => new File([bytes as BlobPart], name);

function toolsOf(way: Partial<Way> = {}, font: PrepareTools['font'] = async () => {}): PrepareTools & { log: ReturnType<typeof fakeDrawing>['log'] } {
  const fake = fakeDrawing({ width: 1600, height: 1000, ...way });
  stops.push(fake.stop);
  return { drawing: fake.drawing, colours: async () => ({ colours: ['#c81e28'], average: '#aa1111' }), font, log: fake.log };
}

/** In a window, with everything around it that a window has. */
async function open(props: Partial<MhFilesAdding> = {}, there: Partial<SeenFile>[] = []) {
  const source = fakeFiles(there);
  const sheet = document.createElement('mh-sheet');
  sheet.open = true;
  const adding = document.createElement('mh-files-adding');
  Object.assign(adding, { files: filesContext(source), tools: toolsOf(), ...props });
  sheet.append(adding);
  document.body.append(sheet);
  await sheet.updateComplete;
  await adding.updateComplete;
  const own = (selector: string) => [...adding.shadowRoot!.querySelectorAll<HTMLElement>(selector)];
  const rows = () => own('li').map((row) => [...row.querySelectorAll('.name, .said')].map((part) => part.textContent!.replace(/\s+/g, ' ').trim()));
  const ready = async (): Promise<void> => {
    await vi.waitFor(() => { if (adding.busy) throw new Error('still busy'); }, { timeout: 5_000 });
    await adding.updateComplete;
  };
  const button = (label: string) => own('mh-button').find((one) => one.textContent!.trim() === label);
  return { source, sheet, adding, own, rows, ready, button, added: record<FilesAddedDetail>(adding, 'files-added'), give: async (...files: File[]) => { adding.add(files); await ready(); } };
}
/** What a mouse or the clipboard brings. */
const carrying = (type: string, files: File[], at: EventTarget, types: string[] = ['Files']): Event & { dataTransfer: { dropEffect: string } } => {
  const event = new Event(type, { bubbles: true, composed: true, cancelable: true }) as Event & { dataTransfer: { dropEffect: string } };
  Object.assign(event, { [type === 'paste' ? 'clipboardData' : 'dataTransfer']: { files, types, dropEffect: 'move' } });
  at.dispatchEvent(event);
  return event;
};

describe('a file that is added', () => {
  test('is kept with what was made of it, and says what was done, how large it is and what it came from', async () => {
    const s = await open({ tools: toolsOf({ width: 1440, height: 1920, bytes: ({ width }) => (width > 480 ? 386 * 1024 : 900) }) });
    await s.give(file('IMG_2041.JPG', LYING));
    expect(s.rows()).toEqual([['img-2041', 'Uit IMG_2041.JPG · rechtop gezet · 1440 × 1920 · 386 kB']]);
    expect(s.own('.said')[0]!.textContent).toContain('1440\u00a0×\u00a01920');
    expect(s.source.add).toHaveBeenCalledTimes(1);
    expect(s.source.add.mock.calls[0]![0]).toMatchObject({ name: 'img-2041', kind: 'photo', width: 1440, height: 1920 });
    expect(s.source.view().files.map(({ name }) => name)).toEqual(['img-2041']);
    expect(s.added).toEqual([{ refs: ['asset:img-2041'], asked: 1, failed: 0, no: null }]);
  });

  test('of a HEIC it is not said that it was turned', async () => {
    const s = await open();
    await s.give(file('IMG_2041.HEIC', HEIC));
    expect(s.rows()).toEqual([['img-2041', expect.stringMatching(/^Uit IMG_2041\.HEIC · 1600 × 1000 · \d+ kB$/)]]);
  });

  test('a picture that moved, and one that could be seen through, say what became of it', async () => {
    const s = await open({ tools: toolsOf({ solid: 100, webp: false, bytes: ({ type }) => (type === 'image/png' ? FILE_LIMITS.photo + 1 : 1000) }) });
    await s.give(file('dans.gif', gifOf(1600, 1000, [gifPicture(1600, 1000), gifPicture(1600, 1000)])), file('zon.png', pngOf(1600, 1000)));
    const [moved, through] = s.rows().map(([, said]) => said);
    expect(moved).toContain('Uit dans.gif · alleen het eerste beeld is bewaard');
    expect(through).toContain('niet meer doorzichtig');
  });

  test('a photo is not called after the moment it was taken, only a short mark stands for it; only here it is said what it came from', async () => {
    const s = await open();
    await s.give(file('PXL_20250714_183012345.jpg'), file('20250714_183013.jpg'), file('Strand 2025-07-14 at 18.30.12.jpg'), file('fan-20250714.svg', DRAWING));
    expect(s.source.add.mock.calls.map(([{ name }]) => name)).toEqual(['pxl-pu8', 'foto-eeb', expect.stringMatching(/^strand-[a-z][a-z0-9]{2}$/), 'fan-20250714']);
    expect(s.rows()[0]![1]).toContain('Uit PXL_20250714_183012345.jpg');
  });

  test('a photo that is lost is whole again when another browser adds it, and no other photo of that phone comes in its place', async () => {
    const phone = ['PXL_20250714_183012345.jpg', 'PXL_20250801_090000111.jpg', 'PXL_20250912_120000222.jpg'];
    const first = await open();
    await first.give(...phone.map((name) => file(name)));
    const names = first.source.add.mock.calls.map(([{ name }]) => name);
    expect(new Set(names).size).toBe(3);

    const again = await open({}, names.map((name) => ({ name, lost: 'missing' })));
    await again.give(...['PXL_20261225_080000999.jpg', phone[2]!, phone[0]!, phone[1]!].map((name) => file(name)));
    const [other, ...rest] = again.source.add.mock.calls.map(([{ name }]) => name);
    expect(names).not.toContain(other);
    expect(rest).toEqual([names[2], names[0], names[1]]);
  });

  test('a font and an icon have no width and height', async () => {
    const s = await open();
    await s.give(file('Retro.woff2', FONT), file('fan.svg', DRAWING));
    expect(s.rows()).toEqual([['retro', expect.stringMatching(/^Uit Retro\.woff2 · \d+ kB$/)], ['fan', expect.stringMatching(/^Uit fan\.svg · \d+ kB$/)]]);
    expect(s.source.view().files.map(({ kind }) => kind)).toEqual(['font', 'icon']);
  });

  test('a name that is taken gets a number from the library, and one that does not begin with a letter gets the word for what it is', async () => {
    const s = await open({}, [{ name: 'strand' }]);
    await s.give(file('strand.jpg'), file('2041.jpg'), file('7.woff2', FONT), file('…'));
    expect(s.source.add.mock.calls.map(([{ name }]) => name)).toEqual(['strand', 'foto-2041', 'letter-7', 'foto']);
    expect(s.rows().map(([name]) => name)).toEqual(['strand-2', 'foto-2041', 'letter-7', 'foto']);
    const english = await open({ t: createTranslate('en') });
    await english.give(file('2041.jpg'), file('9.svg', DRAWING));
    expect(english.rows().map(([name]) => name)).toEqual(['photo-2041', 'icon-9']);
  });

  test('with a name that is in use where no file has it any more, says where it shows now', async () => {
    const found: FoundUse[] = [
      { ref: 'asset:strand', use: { what: 'theme', id: 't-1', name: 'Zee', how: ['files.how.backdrop'] } }, { ref: 'strand', use: { what: 'widget', id: 'w-1', name: 'Kamerkaart', how: ['files.how.widget'] } },
      { ref: 'asset:duin', use: { what: 'theme', id: 't-2', name: 'Duin', how: ['files.how.css'] } },
    ];
    const s = await open({ found }, [{ name: 'duin' }]);
    await s.give(file('strand.jpg'));
    expect(s.rows()).toEqual([['strand', expect.stringMatching(/^Uit strand\.jpg · .* kB · deze naam was al in gebruik, en daar staat nu dit bestand: in thema Zee, Kamerkaart$/)]]);
    expect(s.added).toEqual([{ refs: ['asset:strand'], asked: 1, failed: 0, no: null, used: true }]);
    // not of what gets a number, nor of the same file once more
    await s.give(file('duin.jpg', jpegOf(1600, 900)), file('strand.jpg'));
    expect(s.rows().map(([name, said]) => [name, said!.includes('in gebruik')])).toEqual([['duin-2', false], ['strand', false]]);
    expect(s.added[1]).toEqual({ refs: ['asset:duin-2', 'asset:strand'], asked: 2, failed: 0, no: null });
  });

  test('that was there already says so, under the name it has', async () => {
    const s = await open();
    await s.give(file('fan.svg', DRAWING));
    await s.give(file('fan.svg', DRAWING));
    expect(s.rows()).toEqual([['fan', 'Dit bestand was er al, als fan']]);
    expect(s.added.at(-1)).toEqual({ refs: ['asset:fan'], asked: 1, failed: 0, no: null });
  });

  test('says at every moment what it is doing, and how far that is while a photo is made smaller', async () => {
    const steps: (string | undefined)[] = [];
    const s = await open({ tools: toolsOf({ width: 6000, height: 4000 }) }, []);
    const seen = new MutationObserver(() => {
      const [row] = s.rows();
      const part = s.own('.bar span')[0]?.style.getPropertyValue('--_part');
      const now = `${row?.[1] ?? ''}${part ? ' …' : ''}`;
      if (now !== steps.at(-1)) steps.push(now);
    });
    seen.observe(s.adding.shadowRoot!, { subtree: true, childList: true, characterData: true, attributes: true });
    await s.give(file('zee.jpg', jpegOf(6000, 4000)));
    seen.disconnect();
    expect(steps.filter((step) => step && !step.startsWith('Uit'))).toEqual(['Bezig met lezen', 'Bezig met verkleinen, in stappen …', 'Bezig met nakijken', 'Bezig met bewaren']);
    const list = s.own('ul')[0]!;
    expect([list.getAttribute('aria-live'), list.getAttribute('role')]).toEqual(['polite', 'list']);
  });
});

describe('many of them', () => {
  test('twenty go one after another, and each is kept', async () => {
    const s = await open();
    let [now, most] = [0, 0];
    const add = s.source.add.getMockImplementation()!;
    s.source.add.mockImplementation(async (one) => {
      now += 1;
      most = Math.max(most, now);
      await new Promise((done) => { setTimeout(done, 0); });
      const kept = await add(one);
      now -= 1;
      return kept;
    });
    s.adding.add(Array.from({ length: 20 }, (_, number) => file(`foto-${number}.jpg`, jpegOf(1600, 1000 + number))));
    expect(s.adding.busy).toBe(true);
    await s.adding.updateComplete;
    // the rows of what is still to come are there already, and so is that the dashboard goes on
    expect(s.own('li')).toHaveLength(20);
    expect(s.adding.shadowRoot!.textContent).toContain('Het dashboard blijft werken terwijl dit loopt.');
    await s.ready();
    expect([most, s.source.view().files.length, s.adding.shadowRoot!.textContent!.includes('Het dashboard blijft werken')]).toEqual([1, 20, false]);
    expect(s.rows().every(([, said]) => said!.startsWith('Uit '))).toBe(true);
    expect(s.added).toEqual([{ refs: Array.from({ length: 20 }, (_, number) => `asset:foto-${number}`), asked: 20, failed: 0, no: null }]);
  });

  test('one that is added meanwhile goes behind them', async () => {
    const s = await open();
    s.adding.add([file('een.jpg')]);
    s.adding.add([file('twee.jpg', jpegOf(1600, 1200))]);
    await s.ready();
    expect(s.added).toEqual([{ refs: ['asset:een', 'asset:twee'], asked: 2, failed: 0, no: null }]);
  });

  test('says when it begins, and shows no lines where something else is to be seen', async () => {
    const s = await open();
    const begins = record(s.adding, 'files-adding');
    s.adding.add([file('een.jpg')]);
    s.adding.add([file('twee.jpg', jpegOf(1600, 1200))]);
    expect(begins).toHaveLength(2);
    await s.ready();
    s.adding.quiet = true;
    await s.adding.updateComplete;
    expect(s.own('li')).toEqual([]);
  });

  test('what was done is gone from the list as soon as there is something new; what went wrong stays', async () => {
    const s = await open();
    await s.give(file('een.jpg'), file('brief.pdf', letters('%PDF-1.7')));
    await s.give(file('twee.jpg'));
    expect(s.rows().map(([name]) => name)).toEqual(['brief.pdf', 'twee']);
  });

  test('closing the window finishes the one that is under way, and leaves the rest', async () => {
    const s = await open();
    let go = (): void => {};
    const add = s.source.add.getMockImplementation()!;
    s.source.add.mockImplementation(async (one) => { await new Promise<void>((done) => { go = done; }); return add(one); });
    s.adding.add([file('een.jpg'), file('twee.jpg')]);
    await vi.waitFor(() => { expect(s.source.add).toHaveBeenCalledTimes(1); });
    s.sheet.remove();
    go();
    await s.ready();
    expect(s.source.view().files.map(({ name }) => name)).toEqual(['een']);
    // whoever asked for them still hears what came of it
    expect(s.added).toEqual([{ refs: ['asset:een'], asked: 2, failed: 0, no: null }]);
  });

  test('only what fits the question counts as an answer to it', async () => {
    const s = await open({ kind: 'photo' });
    await s.give(file('retro.woff2', FONT), file('zee.jpg'));
    expect(s.added).toEqual([{ refs: ['asset:zee'], asked: 2, failed: 0, no: null }]);
    expect(s.source.view().files).toHaveLength(2);
  });
});

describe('when it does not work', () => {
  const PROBLEMS: Record<FileProblem, [File, Partial<Way>, string]> = {
    other: [file('brief.pdf', letters('%PDF-1.7')), {}, 'Dit is geen foto, lettertype of icoon; niets bewaard'],
    big: [file('groot.svg', letters(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="${'M0 0'.repeat(90_000)}"/></svg>`)), {}, 'Dit bestand is groter dan 256 kB; niets bewaard'],
    font: [file('letter.ttf', Uint8Array.from([0, 1, 0, 0, 0, 12, 0, 128, 0, 3, 0, 64])), {}, 'Dit is geen woff2-lettertype; niets bewaard'],
    'font-broken': [file('kapot.woff2', letters('wOF2 and then nothing')), {}, 'Dit lettertype kon niet geladen worden; niets bewaard'],
    svg: [file('kapot.svg', letters('<!DOCTYPE svg [<!ENTITY a "b">]><svg viewBox="0 0 1 1"><path d="M0 0"/></svg>')), {}, 'Dit icoon is niet te lezen; niets bewaard'],
    'svg-empty': [file('leeg.svg', letters('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><script>1</script></svg>')), {}, 'Na het schoonmaken bleef er niets te tekenen over; niets bewaard'],
    pixels: [file('reus.jpg', jpegOf(10_000, 9_000)), { width: 10_000, height: 9_000 }, 'Deze foto is groter dan 40 miljoen beeldpunten; niets bewaard'],
    'pixels-here': [file('groot.jpg', jpegOf(6_000, 5_000)), { width: 6_000, height: 5_000, webkit: true }, 'Deze foto is te groot voor deze browser. Kies hem op een computer, of maak hem eerst kleiner.'],
    heic: [file('IMG_1.HEIC', HEIC), { fails: 'open' }, 'Deze browser kan HEIC niet lezen. Exporteer de foto als JPEG, of kies hem op een iPhone.'],
    broken: [file('kapot.jpg'), { fails: 'open' }, 'Deze foto is niet te lezen; niets bewaard'],
  };
  test.each(Object.entries(PROBLEMS))('%s has a sentence of its own, and nothing is kept', async (_problem, [bad, way, sentence]) => {
    const s = await open({ tools: toolsOf(way) });
    await s.give(bad);
    expect(s.rows()).toEqual([[bad.name, sentence]]);
    expect(s.source.add).not.toHaveBeenCalled();
    expect([s.added, s.own('mh-button')]).toEqual([[{ refs: [], asked: 1, failed: 1, no: null }], []]);
  });

  const REFUSED: FilesNo[] = ['role', 'away', 'bad', 'kind', 'too-big', 'full', 'count', 'disk', 'name', 'aliases', 'gone', 'busy', 'unreachable', 'update'];
  test.each(REFUSED)('refused with %s it says why', async (why) => {
    const s = await open();
    s.source.refuse(why);
    await s.give(file('zee.jpg'));
    expect(s.rows()).toEqual([['zee.jpg', t(`files.no.${why}`, { n: why === 'count' ? 500 : 5 })]]);
    expect([s.button('Opnieuw proberen') !== undefined, s.button('Opruimen') !== undefined]).toEqual([['busy', 'unreachable'].includes(why), ['full', 'count', 'disk'].includes(why)]);
  });

  test('without an answer it can be tried again with the same contents, which are not made anew', async () => {
    const tools = toolsOf();
    const s = await open({ tools });
    s.source.refuse('unreachable');
    await s.give(file('zee.jpg'));
    const [first, drawn] = [s.source.add.mock.calls[0]![0].whole, tools.log.drawn.length];
    s.source.refuse(null);
    s.button('Opnieuw proberen')!.focus();
    s.button('Opnieuw proberen')!.click();
    await s.ready();
    // the button is gone; whoever uses the keyboard is still in the window
    expect(s.sheet.shadowRoot!.activeElement).toBe(s.sheet.panel);
    expect(s.source.add.mock.calls[1]![0].whole).toBe(first);
    expect([tools.log.drawn.length, s.rows()[0]![0]]).toEqual([drawn, 'zee']);
    expect(s.added).toEqual([{ refs: [], asked: 1, failed: 1, no: null }, { refs: ['asset:zee'], asked: 1, failed: 0, no: null }]);
  });

  test('tried again while the others are still being added it is counted once, and once more when they are done', async () => {
    const s = await open();
    const add = s.source.add.getMockImplementation()!;
    let go = (): void => {};
    s.source.add.mockResolvedValueOnce({ no: 'busy' }).mockImplementationOnce(async (one) => { await new Promise<void>((done) => { go = done; }); return add(one); });
    s.adding.add([file('een.jpg'), file('twee.jpg', jpegOf(1600, 1200))]);
    await vi.waitFor(() => { expect(s.source.add).toHaveBeenCalledTimes(2); });
    await s.adding.updateComplete;
    s.button('Opnieuw proberen')!.click();
    s.source.add.mockResolvedValueOnce({ no: 'busy' });
    go();
    await s.ready();
    expect(s.added).toEqual([{ refs: ['asset:twee'], asked: 2, failed: 1, no: null }]);
    // of a batch before this one it is one more
    s.source.add.mockImplementationOnce(async (one) => { await new Promise<void>((done) => { go = done; }); return add(one); });
    s.adding.add([file('drie.jpg', jpegOf(1600, 1300))]);
    await vi.waitFor(() => { expect(s.source.add).toHaveBeenCalledTimes(4); });
    await s.adding.updateComplete;
    s.button('Opnieuw proberen')!.click();
    go();
    await s.ready();
    expect(s.added[1]).toEqual({ refs: ['asset:drie', 'asset:een'], asked: 2, failed: 0, no: null });
  });

  test('with room again nothing says any more that there is none, and what went wrong for another reason still does', async () => {
    const s = await open();
    await s.give(file('brief.pdf', letters('%PDF-1.7')));
    s.source.refuse('full');
    await s.give(file('een.jpg'), file('twee.jpg', jpegOf(1600, 1200)));
    expect(s.rows().map(([name]) => name)).toEqual(['brief.pdf', 'een.jpg', 'twee.jpg']);
    s.source.refuse(null);
    await s.give(file('een.jpg'), file('twee.jpg', jpegOf(1600, 1200)));
    expect([s.rows().map(([name]) => name), s.button('Opruimen')]).toEqual([['brief.pdf', 'een', 'twee'], undefined]);
  });

  test('without room the rest is not tried, each says why, and tidying up is a tap away', async () => {
    for (const why of ['full', 'count', 'disk'] as const) {
      const s = await open();
      const add = s.source.add.getMockImplementation()!;
      s.source.add.mockImplementation(async (one) => (s.source.view().files.length === 2 ? { no: why } : add(one)));
      const tidies = record(s.adding, 'tidy');
      await s.give(...['een', 'twee', 'drie', 'vier', 'vijf'].map((name, at) => file(`${name}.jpg`, jpegOf(1600, 1000 + at))));
      const sentence = t(`files.no.${why}`, { n: 500 });
      expect(s.rows().slice(2)).toEqual([['drie.jpg', sentence], ['vier.jpg', sentence], ['vijf.jpg', sentence]]);
      expect(s.source.add).toHaveBeenCalledTimes(3);
      expect(s.added).toEqual([{ refs: ['asset:een', 'asset:twee'], asked: 5, failed: 3, no: why }]);
      // read out once, not once more for every file that was not tried
      expect(s.own('li').map((row) => row.getAttribute('aria-live'))).toEqual([null, null, null, 'off', 'off']);
      expect(s.own('mh-button')).toHaveLength(1);
      s.button('Opruimen')!.click();
      expect(tidies).toHaveLength(1);
    }
  });

  test('something that nobody expected goes wrong with a sentence as well, and the next one goes on', async () => {
    const s = await open({ tools: { ...toolsOf(), colours: async () => { throw new Error('unexpected'); } } });
    s.source.add.mockRejectedValueOnce(new Error('unexpected'));
    await s.give(file('fan.svg', DRAWING), file('een.jpg'), file('twee.jpg'));
    expect(s.rows()).toEqual([['fan.svg', 'Dit lukte niet; er is niets veranderd.'], ['een.jpg', 'Dit lukte niet; er is niets veranderd.'], ['twee', expect.stringContaining('Uit twee.jpg')]]);
  });
});

describe('how files come in', () => {
  test('chosen: all that this page can keep, and HEIC only where a phone does not make a JPEG of it itself', async () => {
    const all = 'image/jpeg,image/png,image/webp,image/gif,image/svg+xml,.woff2';
    expect([acceptOf(null, true), acceptOf(null, false)]).toEqual([`${all},.heic,.heif`, all]);
    expect((['photo', 'font', 'icon', 'picture'] as const).map((kind) => acceptOf(kind, false))).toEqual(['image/jpeg,image/png,image/webp,image/gif', '.woff2', 'image/svg+xml', 'image/jpeg,image/png,image/webp,image/gif,image/svg+xml']);
    expect(acceptOf('font', true)).toBe('.woff2');
    const s = await open();
    const input = s.own('input')[0] as HTMLInputElement;
    expect([input.type, input.multiple, input.accept, input.hidden]).toEqual(['file', true, `${all},.heic,.heif`, true]);
    const click = vi.spyOn(input, 'click').mockImplementation(() => {});
    s.adding.choose();
    expect(click).toHaveBeenCalledTimes(1);
    Object.defineProperty(input, 'files', { value: [file('zee.jpg')] });
    input.dispatchEvent(new Event('change'));
    await s.ready();
    expect(s.rows().map(([name]) => name)).toEqual(['zee']);
  });

  test('dropped on the window they are added, and it says so before they are let go', async () => {
    const s = await open();
    const panel = s.sheet.panel!;
    const over = carrying('dragover', [], panel);
    await s.adding.updateComplete;
    expect([over.defaultPrevented, over.dataTransfer.dropEffect, s.own('.drop')[0]!.textContent!.trim()]).toEqual([true, 'copy', 'Laat los om toe te voegen']);
    const drop = carrying('drop', [file('zee.jpg'), file('bos.jpg', jpegOf(1600, 1200))], panel);
    await s.ready();
    expect([drop.defaultPrevented, s.own('.drop'), s.rows().map(([name]) => name)]).toEqual([true, [], ['zee', 'bos']]);
  });

  test('dropped beside the window they are not added, and the browser does not open them in place of the dashboard', async () => {
    const s = await open();
    const over = carrying('dragover', [], document.body);
    await s.adding.updateComplete;
    expect([over.defaultPrevented, over.dataTransfer.dropEffect, s.own('.drop')]).toEqual([true, 'none', []]);
    expect(carrying('drop', [file('zee.jpg')], document.body).defaultPrevented).toBe(true);
    await s.ready();
    expect(s.source.add).not.toHaveBeenCalled();
    // text that is dragged is nobody's business here
    expect(carrying('dragover', [], s.sheet, ['text/plain']).defaultPrevented).toBe(false);
    // and with the window gone neither is a file
    s.sheet.remove();
    expect(carrying('drop', [file('zee.jpg')], document.body).defaultPrevented).toBe(false);
  });

  test('dragged off the page again nothing is about to be added any more', async () => {
    const s = await open();
    carrying('dragover', [], s.sheet.panel!);
    document.body.dispatchEvent(Object.assign(new Event('dragleave', { bubbles: true, composed: true }), { relatedTarget: null }));
    await s.adding.updateComplete;
    expect(s.own('.drop')).toEqual([]);
  });

  test('pasted files are added, and pasted text goes where it was going', async () => {
    const s = await open();
    expect(carrying('paste', [file('image.png', pngOf(1600, 1000))], document.body).defaultPrevented).toBe(true);
    await s.ready();
    expect(s.rows().map(([name]) => name)).toEqual(['image']);
    expect(carrying('paste', [], document.body, ['text/plain']).defaultPrevented).toBe(false);
    // text from an office program comes with a picture of itself
    const field = document.createElement('input');
    document.body.append(field);
    expect(carrying('paste', [file('image.png', pngOf(800, 600))], field, ['text/plain', 'Files']).defaultPrevented).toBe(false);
    expect(s.source.add).toHaveBeenCalledTimes(1);
  });

  test('who may only look adds nothing, in whatever way', async () => {
    const s = await open();
    s.source.say({ mayChange: false });
    const panel = s.sheet.panel!;
    const over = carrying('dragover', [], panel);
    // still not opened by the browser
    expect([over.defaultPrevented, over.dataTransfer.dropEffect]).toEqual([true, 'none']);
    expect(carrying('drop', [file('zee.jpg')], panel).defaultPrevented).toBe(true);
    expect(carrying('paste', [file('zee.jpg')], document.body).defaultPrevented).toBe(false);
    s.adding.add([file('zee.jpg')]);
    await s.ready();
    expect([s.source.add.mock.calls, s.rows()]).toEqual([[], []]);
  });

  test('of two that are open only the last one takes what is dropped and pasted', async () => {
    const [under, above] = [await open(), await open()];
    carrying('paste', [file('zee.jpg')], document.body);
    await above.ready();
    expect([under.source.add.mock.calls.length, above.source.add.mock.calls.length]).toEqual([0, 1]);
    // neither does one in a window that is closed, such as one that is drawn beforehand
    above.sheet.open = false;
    carrying('paste', [file('bos.jpg', jpegOf(1600, 1200))], document.body);
    await under.ready();
    expect([under.source.add.mock.calls.length, above.source.add.mock.calls.length]).toEqual([1, 1]);
    under.sheet.open = false;
    expect(carrying('drop', [file('zee.jpg')], document.body).defaultPrevented).toBe(false);
    under.sheet.open = true;
    above.sheet.remove();
    carrying('drop', [file('zee.jpg')], under.sheet.panel!);
    await under.ready();
    expect(under.source.add).toHaveBeenCalledTimes(2);
  });

  test('one that is out of sight takes nothing that is dropped or pasted', async () => {
    const [under, above] = [await open(), await open()];
    const box = document.createElement('div');
    box.hidden = true;
    above.sheet.append(box);
    box.append(above.adding);
    carrying('paste', [file('zee.jpg')], document.body);
    await under.ready();
    expect([under.source.add.mock.calls.length, above.source.add.mock.calls.length]).toEqual([1, 0]);
    // the window itself can stand in something that is hidden on a phone
    box.hidden = false;
    document.body.hidden = true;
    carrying('paste', [file('bos.jpg', jpegOf(1600, 1200))], document.body);
    await above.ready();
    document.body.hidden = false;
    expect([under.source.add.mock.calls.length, above.source.add.mock.calls.length]).toEqual([1, 1]);
  });
});
