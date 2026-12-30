// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest';
import { createTranslate } from '../../../src/i18n';
import '../../../src/ui/panels/template-blocks';
import type { MhTemplateBlocks } from '../../../src/ui/panels/template-blocks';
import type { PickFileDetail } from '../../../src/ui/panels/pick-file';
import { deepActiveElement, focusables } from '../../../src/ui/parts/focus-trap';
import type { MhFloatMenu } from '../../../src/ui/parts/float-menu';
import { editing, type Editing } from '../../helpers/editing';
import { fakeFiles, filesContext } from '../../helpers/files';
import { inside, key, mount, record, settle } from '../../helpers/mount';
import { inFace, ROUND_DIMMER } from '../../helpers/template-texts';
import '../../helpers/shadow-focus';

type Blocks = MhTemplateBlocks & { updateComplete: Promise<unknown> };
interface Shown extends Editing { blocks: Blocks }

const words = (element: Element | null | undefined): string => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
const all = (host: Element, selector: string): HTMLElement[] => [...host.shadowRoot!.querySelectorAll<HTMLElement>(selector)];

async function show(text: string, options: Parameters<typeof editing>[1] & { files?: Editing['ctx']['files'] } = {}): Promise<Shown> {
  const edited = editing(text, options);
  const ctx = options.files ? { ...edited.ctx, files: options.files } : edited.ctx;
  return { ...edited, ctx, blocks: await mount<Blocks>('mh-template-blocks', { ...edited, ctx }) };
}
const bodyOf = ({ editor }: Shown): string => /<template[^>]*>([^]*)<\/template>/.exec(editor.draft().text.replace(/\n\s*/g, ''))![1]!;

/** Everything that waits for something else to be drawn has had its turn. */
const quiet = async (): Promise<void> => { for (let i = 0; i < 4; i += 1) await new Promise((done) => { setTimeout(done, 0); }); };

const rows = ({ blocks }: Shown): HTMLElement[] => all(blocks, '[role="treeitem"]');
/** What a row says, without what it looks like: the kind, and what is chosen for it. */
const says = (row: HTMLElement): string => words(row.querySelector('.says'));
const row = (shown: Shown, name: string): HTMLElement => {
  const found = rows(shown).find((one) => says(one) === name);
  if (!found) throw new Error(`${name} is not among ${rows(shown).map(says).join(', ')}`);
  return found;
};
const chosen = (shown: Shown): string[] => rows(shown).filter((one) => one.getAttribute('aria-selected') === 'true').map(says);
const focused = (): HTMLElement => deepActiveElement()!;
const buttonOf = (shown: Shown, name: string): HTMLElement => {
  const found = all(shown.blocks, 'button').find((one) => words(one) === name || one.getAttribute('aria-label') === name);
  if (!found) throw new Error(`no button ${name} among ${all(shown.blocks, 'button').map((one) => one.getAttribute('aria-label') ?? words(one)).join(', ')}`);
  return found;
};
const status = ({ blocks }: Shown): string => words(inside(blocks, '[role="status"]'));

const menu = (): MhFloatMenu => document.querySelector<MhFloatMenu>('mh-float-menu')!;
const inMenu = (selector: string): HTMLElement[] => { const inner = menu().shadowRoot!.querySelector('mh-menu'); return inner ? all(inner, selector) : []; };
const items = (): HTMLElement[] => inMenu('[role="menuitem"]');
const called = (item: HTMLElement): string => words(item.querySelector('.faded') ?? item);
const itemOf = (name: string): HTMLElement => {
  const found = items().find((item) => called(item).startsWith(name));
  if (!found) throw new Error(`${name} is not among ${items().map(called).join(', ')}`);
  return found;
};
async function openMenu(shown: Shown, name: string): Promise<void> {
  row(shown, name).click();
  await settle(shown.blocks);
  row(shown, name).querySelector<HTMLElement>('.dots')!.click();
  await quiet();
}
async function fromMenu(name: string): Promise<void> {
  itemOf(name).click();
  await quiet();
}

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); });

const NESTED = inFace('<row gap="m"><dial of="dim" size="l"><icon/></dial><stack gap="none"><text>{if active}Aan{end}</text><name/></stack></row><spacer/>', { for: 'light', size: 'wide' });

describe('the tree', () => {
  test('is one of every face, with what each block is', async () => {
    const shown = await show(NESTED);
    const [tree] = all(shown.blocks, '[role="tree"]');
    expect(tree!.getAttribute('aria-label')).toBe('De blokken van Breed');
    expect(rows(shown).map((one) => [says(one), one.getAttribute('aria-level'), one.getAttribute('aria-expanded')])).toEqual([
      ['Rij ruimte M', '1', 'true'], ['Draaiknop dim · L', '2', 'true'], ['Icoon van het apparaat', '3', null],
      ['Stapel ruimte geen', '2', 'true'], ['Tekst {if active}Aan{end}', '3', null], ['Naam van de tegel', '3', null], ['Ruimte', '1', null],
    ]);
    expect(words(row(shown, 'Tekst {if active}Aan{end}').querySelector('code'))).toBe('{if active}Aan{end}');
    expect(rows(shown).map((one) => [one.getAttribute('aria-posinset'), one.getAttribute('aria-setsize')])).toEqual([['1', '2'], ['1', '2'], ['1', '1'], ['2', '2'], ['1', '2'], ['2', '2'], ['2', '2']]);
    const english = await show(NESTED, { translate: createTranslate('en') });
    expect(rows(english).map(says).slice(0, 4)).toEqual(['Row space M', 'Dial dim · L', 'Icon of the device', 'Stack space none']);
  });

  test('is one stop for Tab, and the arrow keys go through it and choose', async () => {
    const shown = await show(NESTED);
    expect(rows(shown).map((one) => one.tabIndex)).toEqual([0, -1, -1, -1, -1, -1, -1]);
    rows(shown)[0]!.focus();
    const press = async (name: string): Promise<string> => { key(focused(), name); await settle(shown.blocks); return says(focused()); };
    expect([await press('ArrowDown'), await press('ArrowDown'), await press('ArrowDown'), await press('ArrowUp')]).toEqual(['Draaiknop dim · L', 'Icoon van het apparaat', 'Stapel ruimte geen', 'Icoon van het apparaat']);
    expect([await press('End'), await press('ArrowDown'), await press('Home'), await press('ArrowUp')]).toEqual(['Ruimte', 'Ruimte', 'Rij ruimte M', 'Rij ruimte M']);
    await press('ArrowDown');
    expect([chosen(shown), focused().tabIndex, rows(shown)[0]!.tabIndex]).toEqual([['Draaiknop dim · L'], 0, -1]);
    expect(key(focused(), 'ArrowDown').defaultPrevented).toBe(true);
    expect(key(focused(), 'a').defaultPrevented).toBe(false);
  });

  test('closes and opens a block with left and right, and with a tap', async () => {
    const shown = await show(NESTED);
    row(shown, 'Stapel ruimte geen').click();
    await settle(shown.blocks);
    expect(focused()).toBe(row(shown, 'Stapel ruimte geen'));
    const press = async (name: string): Promise<string> => { key(focused(), name); await settle(shown.blocks); return says(focused()); };
    expect(await press('ArrowLeft')).toBe('Stapel ruimte geen');
    expect([rows(shown).length, focused().getAttribute('aria-expanded')]).toEqual([5, 'false']);
    expect(await press('ArrowLeft')).toBe('Rij ruimte M');
    await press('ArrowDown'); await press('ArrowDown'); await press('ArrowDown');
    expect([await press('ArrowRight'), rows(shown).length]).toEqual(['Stapel ruimte geen', 7]);
    expect(await press('ArrowRight')).toBe('Tekst {if active}Aan{end}');
    expect(await press('ArrowRight')).toBe('Tekst {if active}Aan{end}');
    row(shown, 'Rij ruimte M').querySelector<HTMLElement>('.fold')!.click();
    await settle(shown.blocks);
    expect([rows(shown).map(says), chosen(shown)]).toEqual([['Rij ruimte M', 'Ruimte'], ['Rij ruimte M']]);
  });

  test('shows what the chosen block says beside it', async () => {
    const shown = await show(NESTED);
    const props = (): HTMLElementTagNameMap['mh-block-props'] | null => shown.blocks.shadowRoot!.querySelector('mh-block-props');
    expect(props()!.path).toEqual([0, 0]);
    row(shown, 'Draaiknop dim · L').click();
    await settle(shown.blocks);
    expect(props()).toMatchObject({ path: [0, 0, 0], editor: shown.editor, scope: shown.scope, device: shown.device });
    expect(props()!.closest('[role="region"]')!.getAttribute('aria-label')).toBe('Gekozen blok: Draaiknop');
    shown.editor.set([0, 0, 0], 'size', 'm');
    await settle(shown.blocks);
    expect(chosen(shown)).toEqual(['Draaiknop dim · M']);
  });

  test('of an empty face has nothing to choose yet', async () => {
    const shown = await show(inFace(''));
    expect([rows(shown), shown.blocks.shadowRoot!.querySelector('mh-block-props')]).toEqual([[], null]);
  });

  test('goes back to what is still there after something was undone', async () => {
    const shown = await show(inFace('<row><name/></row>'));
    shown.editor.add([0, 0], 'state');
    await settle(shown.blocks);
    row(shown, 'Stand van de tegel').click();
    shown.editor.undo();
    await settle(shown.blocks);
    expect(chosen(shown)).toEqual(['Rij']);
  });

  test('has room for a finger to open and close a block', () => {
    const css = [(customElements.get('mh-template-blocks') as typeof MhTemplateBlocks).styles].flat(9).map(String).join('\n');
    expect(css).toMatch(/\.fold \{[^}]*align-self: stretch;[^}]*width: var\(--target-min\)/);
    expect(css).toMatch(/\.row \{[^}]*min-height: var\(--target-min\)/);
  });
});

describe('the menu of a block', () => {
  test('says what can be done, and why something cannot', async () => {
    const shown = await show(NESTED);
    await openMenu(shown, 'Draaiknop dim · L');
    expect(row(shown, 'Draaiknop dim · L').querySelector('.dots')!.getAttribute('aria-label')).toBe('Menu van Draaiknop');
    expect(all(shown.blocks, '.dots')).toHaveLength(2);
    expect(items().map((item) => [called(item), item.getAttribute('aria-disabled'), words(item.querySelector('.reason'))])).toEqual([
      ['Omhoog', 'true', 'Daar kan dit blok niet staan.'], ['Omlaag', null, ''], ['Naar binnen', 'true', 'Daar kan dit blok niet staan.'], ['Naar buiten', null, ''], ['Weghalen', null, ''],
    ]);
  });

  test('moves the block, which keeps the focus, and says where it is now', async () => {
    const shown = await show(NESTED);
    await openMenu(shown, 'Draaiknop dim · L');
    await fromMenu('Omlaag');
    expect(rows(shown).map(says).slice(0, 5)).toEqual(['Rij ruimte M', 'Stapel ruimte geen', 'Tekst {if active}Aan{end}', 'Naam van de tegel', 'Draaiknop dim · L']);
    expect([says(focused()), chosen(shown), status(shown)]).toEqual(['Draaiknop dim · L', ['Draaiknop dim · L'], 'Draaiknop dim · L staat nu op plaats 2 van 2.']);
    await openMenu(shown, 'Draaiknop dim · L');
    await fromMenu('Naar binnen');
    expect([row(shown, 'Draaiknop dim · L').getAttribute('aria-level'), says(focused()), status(shown)]).toEqual(['3', 'Draaiknop dim · L', 'Draaiknop dim · L staat nu op plaats 3 van 3.']);
    await openMenu(shown, 'Draaiknop dim · L');
    await fromMenu('Naar buiten');
    await openMenu(shown, 'Draaiknop dim · L');
    await fromMenu('Naar buiten');
    expect([row(shown, 'Draaiknop dim · L').getAttribute('aria-level'), status(shown)]).toEqual(['1', 'Draaiknop dim · L staat nu op plaats 2 van 3.']);
  });

  test('goes in a closed block, which opens for it, and leaves what else is closed', async () => {
    const shown = await show(inFace('<stack><name/></stack><row><icon/></row><state/>'));
    for (const name of ['Stapel', 'Rij']) row(shown, name).querySelector<HTMLElement>('.fold')!.click();
    await settle(shown.blocks);
    expect(rows(shown).map(says)).toEqual(['Stapel', 'Rij', 'Stand van de tegel']);
    await openMenu(shown, 'Stand van de tegel');
    await fromMenu('Naar binnen');
    expect(rows(shown).map(says)).toEqual(['Stapel', 'Rij', 'Icoon van het apparaat', 'Stand van de tegel']);
    await openMenu(shown, 'Rij');
    await fromMenu('Omhoog');
    expect(rows(shown).map(says)).toEqual(['Rij', 'Icoon van het apparaat', 'Stand van de tegel', 'Stapel']);
  });

  test('takes a block away, and the next one is chosen', async () => {
    const shown = await show(inFace('<name/><state/>'));
    await openMenu(shown, 'Naam van de tegel');
    await fromMenu('Weghalen');
    expect([says(focused()), chosen(shown)]).toEqual(['Stand van de tegel', ['Stand van de tegel']]);
    await openMenu(shown, 'Stand van de tegel');
    await fromMenu('Weghalen');
    expect([bodyOf(shown), words(focused())]).toEqual(['<face size="small"/>', 'Vlak · Klein 0 blokken']);
  });

  test('that closes without a choice changes nothing', async () => {
    const shown = await show(NESTED);
    const { text } = shown.editor.draft();
    await openMenu(shown, 'Ruimte');
    menu().dismiss();
    await quiet();
    expect([shown.editor.draft().text, focused().classList.contains('dots')]).toEqual([text, true]);
  });
});

describe('a new block', () => {
  test('is one of what fits this kind of tile, in three groups', async () => {
    const shown = await show(inFace('<name/>', { for: 'sensor' }), { kind: 'sensor' });
    buttonOf(shown, 'Blok toevoegen').click();
    await quiet();
    expect(items().map(called)).toEqual(['Stapel', 'Rij', 'Raster', 'Op elkaar', 'Ruimte', 'Icoon', 'Naam', 'Stand', 'Waarde', 'Tekst', 'Foto', 'Grafiekje', 'Balk', 'Ring', 'Pil']);
    expect(words(inMenu('.menu')[0])).toMatch(/^Indeling .* Inhoud /);
    shown.blocks.remove();
    const lamp = await show(NESTED);
    buttonOf(lamp, 'Blok toevoegen').click();
    await quiet();
    expect(items().map(called).slice(-4)).toEqual(['Schuif', 'Draaiknop', 'Aan of uit', 'Knoppen']);
    expect(words(inMenu('.menu')[0])).toMatch(/^Indeling .* Inhoud .* Bediening /);
  });

  test('comes in what is chosen, or behind it, and has the focus', async () => {
    const shown = await show(inFace('<row/><name/>'));
    buttonOf(shown, 'Blok toevoegen').click();
    await quiet();
    await fromMenu('Stand');
    expect([bodyOf(shown), says(focused()), chosen(shown)]).toEqual(['<face size="small"><row><state/></row><name/></face>', 'Stand van de tegel', ['Stand van de tegel']]);
    buttonOf(shown, 'Blok toevoegen').click();
    await quiet();
    await fromMenu('Tekst');
    expect(rows(shown).map(says)).toEqual(['Rij', 'Stand van de tegel', 'Tekst', 'Naam van de tegel']);
    expect(row(shown, 'Tekst').getAttribute('aria-level')).toBe('2');
  });

  test('that is one too many is not to be chosen, and says so', async () => {
    const shown = await show(inFace('<slider/><slider/><slider/>', { for: 'light' }));
    buttonOf(shown, 'Blok toevoegen').click();
    await quiet();
    expect([itemOf('Draaiknop').getAttribute('aria-disabled'), words(itemOf('Draaiknop').querySelector('.reason'))]).toEqual(['true', 'Hooguit 3 keer bediening in één vlak.']);
    expect(itemOf('Naam').getAttribute('aria-disabled')).toBeNull();
  });

  test('of a photo begins with which one', async () => {
    const shown = await show(inFace('<name/>'), { files: filesContext(fakeFiles([{ name: 'avondmeer' }])) });
    const answers: (string | null)[] = [null, 'asset:avondmeer'];
    const asked: string[] = [];
    shown.blocks.addEventListener('pick-file', (event) => {
      event.preventDefault();
      const { kind, done } = (event as CustomEvent<PickFileDetail>).detail;
      asked.push(kind);
      done(answers.shift()!);
    });
    for (let i = 0; i < 2; i += 1) {
      expect(bodyOf(shown)).toBe('<face size="small"><name/></face>');
      buttonOf(shown, 'Blok toevoegen').click();
      await quiet();
      await fromMenu('Foto');
    }
    expect([bodyOf(shown), asked]).toEqual(['<face size="small"><name/><image src="asset:avondmeer"/></face>', ['photo', 'photo']]);
    expect(says(focused())).toBe('Foto avondmeer');
  });

  test('of a photo is not one of someone else that looks like an alarm', async () => {
    const shown = await show(inFace('<name/>'), { files: filesContext(fakeFiles([{ name: 'rood', noTile: true }, { name: 'avondmeer' }])) });
    const answers = ['asset:rood', 'asset:avondmeer'];
    shown.blocks.addEventListener('pick-file', (event) => { event.preventDefault(); (event as CustomEvent<PickFileDetail>).detail.done(answers.shift()!); });
    const alerts = (): string[] => all(shown.blocks, '[role="alert"]').map(words);
    const add = async (): Promise<void> => { buttonOf(shown, 'Blok toevoegen').click(); await quiet(); await fromMenu('Foto'); };
    await add();
    expect([bodyOf(shown), alerts()]).toEqual(['<face size="small"><name/></face>', ['rood Deze foto is van een ander en lijkt op een alarm; hij kan niet op een tegel.']]);
    await add();
    expect([bodyOf(shown), alerts()]).toEqual(['<face size="small"><name/><image src="asset:avondmeer"/></face>', []]);
  });

  test('of a photo is not for a house without files', async () => {
    const shown = await show(inFace('<name/>'));
    buttonOf(shown, 'Blok toevoegen').click();
    await quiet();
    expect([itemOf('Foto').getAttribute('aria-disabled'), words(itemOf('Foto').querySelector('.reason'))]).toEqual(['true', 'Alleen een foto of icoon uit Bestanden kan: asset:naam.']);
  });
});

describe('the faces', () => {
  test('are one under another, the first of them open', async () => {
    const shown = await show(ROUND_DIMMER);
    const heads = (): string[] => all(shown.blocks, '.head .open').map((head) => `${words(head)} ${head.getAttribute('aria-expanded')}`);
    expect(heads()).toEqual(['Vlak · Breed 7 blokken true', 'Vlak · Klein 6 blokken false']);
    expect(all(shown.blocks, '[role="tree"]')).toHaveLength(1);
    all(shown.blocks, '.head .open')[1]!.click();
    await settle(shown.blocks);
    expect([heads()[1], all(shown.blocks, '[role="tree"]').map((tree) => tree.getAttribute('aria-label'))]).toEqual(['Vlak · Klein 6 blokken true', ['De blokken van Breed', 'De blokken van Klein']]);
    all(shown.blocks, '.head .open')[0]!.click();
    await settle(shown.blocks);
    expect(all(shown.blocks, '[role="tree"]').map((tree) => tree.getAttribute('aria-label'))).toEqual(['De blokken van Klein']);
  });

  test('can have one for another size, which begins as what is there', async () => {
    const shown = await show(inFace('<name/>', { size: 'wide' }));
    buttonOf(shown, 'Vlak voor Klein, Hoog of Groot').click();
    await quiet();
    expect(items().map(called)).toEqual(['Klein', 'Hoog', 'Groot']);
    await fromMenu('Hoog');
    expect(bodyOf(shown)).toBe('<face size="wide"><name/></face><face size="tall"><name/></face>');
    expect([words(focused()), focused().getAttribute('aria-expanded')]).toEqual(['Vlak · Hoog 1 blok', 'true']);
    expect(buttonOf(shown, 'Vlak voor Klein of Groot')).toBeDefined();
    shown.editor.addFace('small');
    await settle(shown.blocks);
    buttonOf(shown, 'Vlak voor Groot').click();
    await quiet();
    expect([shown.editor.draft().read.draft!.faces.length, all(shown.blocks, '.add-face')]).toEqual([4, []]);
  });

  test('of a size that shares one can be split off', async () => {
    const shown = await show(inFace('<name/>', { size: 'small wide tall large' }));
    expect(words(all(shown.blocks, '.head .open')[0])).toBe('Vlak · Klein, Breed, Hoog en Groot 1 blok');
    buttonOf(shown, 'Vlak voor Klein, Breed, Hoog of Groot').click();
    await quiet();
    await fromMenu('Groot');
    expect(bodyOf(shown)).toBe('<face size="small wide tall"><name/></face><face size="large"><name/></face>');
  });

  test('can go, but not the last one', async () => {
    const shown = await show(ROUND_DIMMER);
    buttonOf(shown, 'Menu van Vlak · Klein').click();
    await quiet();
    await fromMenu('Dit vlak weghalen');
    expect(shown.editor.draft().read.draft!.faces.map(({ sizes }) => sizes)).toEqual([['wide']]);
    expect(words(focused())).toBe('Vlak · Breed 7 blokken');
    buttonOf(shown, 'Menu van Vlak · Breed').click();
    await quiet();
    expect([itemOf('Dit vlak weghalen').getAttribute('aria-disabled'), words(itemOf('Dit vlak weghalen').querySelector('.reason'))]).toEqual(['true', 'Een sjabloon heeft minstens één vlak nodig.']);
  });
});

describe('dragging', () => {
  const ROW = 50;
  /** Every head and row is on the page one under another, as they are drawn at that moment. */
  function laidOut({ blocks }: Shown): void {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function rect(this: HTMLElement) {
      const at = all(blocks, '[data-path]').indexOf(this);
      return at === -1 ? new DOMRect(0, 0, 400, 600) : new DOMRect(0, at * ROW, 400, ROW);
    });
  }
  const placeOf = (shown: Shown, name: string): number => (all(shown.blocks, '[data-path]').indexOf(row(shown, name)) + 0.5) * ROW;
  function pointer(target: EventTarget, type: string, x: number, y: number, init: PointerEventInit = {}): PointerEvent {
    const event = new PointerEvent(type, { pointerId: 1, isPrimary: true, button: 0, pointerType: 'mouse', clientX: x, clientY: y, bubbles: true, composed: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  }
  const line = ({ blocks }: Shown): HTMLElement | null => blocks.shadowRoot!.querySelector('.line');
  const FLAT = inFace('<name/><row><icon/></row><state/>');

  test('with the mouse puts a block where the line is', async () => {
    const shown = await show(FLAT);
    laidOut(shown);
    const from = placeOf(shown, 'Stand van de tegel');
    pointer(row(shown, 'Stand van de tegel'), 'pointerdown', 100, from);
    pointer(window, 'pointermove', 104, from);
    await settle(shown.blocks);
    expect(line(shown)).toBeNull();
    pointer(window, 'pointermove', 100, ROW + 5);
    await settle(shown.blocks);
    expect(line(shown)!.style.getPropertyValue('--_y')).toBe(`${ROW}px`);
    expect(row(shown, 'Stand van de tegel').classList.contains('dragged')).toBe(true);
    pointer(window, 'pointerup', 100, ROW + 5);
    await quiet();
    expect([bodyOf(shown), line(shown), says(focused()), status(shown)]).toEqual(['<face size="small"><state/><name/><row><icon/></row></face>', null, 'Stand van de tegel', 'Stand van de tegel staat nu op plaats 1 van 3.']);
  });

  test('further to the right goes in the block above, and to the left out of it', async () => {
    const shown = await show(FLAT);
    laidOut(shown);
    const [from, under] = [placeOf(shown, 'Naam van de tegel'), placeOf(shown, 'Icoon van het apparaat') + 10];
    const drag = async (x: number): Promise<string> => {
      pointer(row(shown, 'Naam van de tegel'), 'pointerdown', 100, from);
      pointer(window, 'pointermove', x, under);
      await settle(shown.blocks);
      const at = line(shown)!.style.getPropertyValue('--_x');
      pointer(window, 'pointerup', x, under);
      await quiet();
      const now = bodyOf(shown);
      shown.editor.undo();
      await settle(shown.blocks);
      return `${now} ${at}`;
    };
    const [beside, deeper] = [await drag(100), await drag(160)];
    expect(beside).toMatch(/^<face size="small"><row><icon\/><\/row><name\/><state\/><\/face> /);
    expect(deeper).toMatch(/^<face size="small"><row><icon\/><name\/><\/row><state\/><\/face> /);
    expect(parseFloat(deeper.split(' ').at(-1)!)).toBeGreaterThan(parseFloat(beside.split(' ').at(-1)!));
  });

  test('goes to another face, also to one that is closed', async () => {
    const shown = await show('<template name="A" for="any"><face size="small"><name/><state/></face><face size="wide"><icon/></face></template>');
    laidOut(shown);
    pointer(row(shown, 'Naam van de tegel'), 'pointerdown', 100, placeOf(shown, 'Naam van de tegel'));
    pointer(window, 'pointermove', 100, 4 * ROW - 5);
    pointer(window, 'pointerup', 100, 4 * ROW - 5);
    await quiet();
    expect(bodyOf(shown)).toBe('<face size="small"><state/></face><face size="wide"><icon/><name/></face>');
    expect(says(focused())).toBe('Naam van de tegel');
  });

  test('never puts a block in itself, nor where it cannot be', async () => {
    const shown = await show(inFace('<row><icon/></row><dial/>', { for: 'light' }));
    laidOut(shown);
    const before = bodyOf(shown);
    pointer(row(shown, 'Rij'), 'pointerdown', 100, placeOf(shown, 'Rij'));
    for (let y = 0; y < 5 * ROW; y += 10) {
      pointer(window, 'pointermove', 200, y);
      await settle(shown.blocks);
    }
    pointer(window, 'pointermove', 200, placeOf(shown, 'Icoon van het apparaat'));
    pointer(window, 'pointerup', 200, placeOf(shown, 'Icoon van het apparaat'));
    await quiet();
    expect(bodyOf(shown)).toBe(before);
    expect(shown.editor.draft().canUndo).toBe(false);
  });

  test('is broken off by Escape, which goes no further, and by the system', async () => {
    const shown = await show(FLAT);
    laidOut(shown);
    const before = bodyOf(shown);
    const escapes = record(document.body, 'keydown');
    for (const end of [() => key(focused() ?? document.body, 'Escape'), () => pointer(window, 'pointercancel', 100, 5)]) {
      pointer(row(shown, 'Stand van de tegel'), 'pointerdown', 100, placeOf(shown, 'Stand van de tegel'));
      pointer(window, 'pointermove', 100, ROW + 5);
      await settle(shown.blocks);
      expect(line(shown)).not.toBeNull();
      end();
      await settle(shown.blocks);
      expect(line(shown)).toBeNull();
      pointer(window, 'pointerup', 100, ROW + 5);
      await quiet();
    }
    expect([bodyOf(shown), escapes]).toEqual([before, []]);
  });

  test('with a finger begins at the dots at once, and elsewhere after holding still', async () => {
    const shown = await show(FLAT);
    laidOut(shown);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const touch = { pointerType: 'touch' };
      const item = (): HTMLElement => row(shown, 'Stand van de tegel');
      const from = placeOf(shown, 'Stand van de tegel');
      const begun = async (): Promise<boolean> => { await settle(shown.blocks); return line(shown) !== null; };
      pointer(item(), 'pointerdown', 100, from, touch);
      pointer(window, 'pointermove', 100, from - 20, touch);
      expect(await begun()).toBe(false);
      vi.advanceTimersByTime(300);
      pointer(window, 'pointermove', 100, from - 40, touch);
      expect(await begun()).toBe(false);
      pointer(window, 'pointerup', 100, from - 40, touch);

      pointer(item(), 'pointerdown', 100, from, touch);
      vi.advanceTimersByTime(250);
      pointer(window, 'pointermove', 100, ROW + 5, touch);
      expect(await begun()).toBe(true);
      const scroll = new Event('touchmove', { bubbles: true, composed: true, cancelable: true });
      item().dispatchEvent(scroll);
      expect(scroll.defaultPrevented).toBe(true);
      pointer(window, 'pointercancel', 100, ROW + 5, touch);

      pointer(item().querySelector('.grip')!, 'pointerdown', 20, from, touch);
      pointer(window, 'pointermove', 20, ROW + 5, touch);
      expect(await begun()).toBe(true);
      pointer(window, 'pointerup', 20, ROW + 5, touch);
      vi.runAllTimers();
      await settle(shown.blocks);
    } finally {
      vi.useRealTimers();
    }
    await quiet();
    expect(bodyOf(shown)).toBe('<face size="small"><state/><name/><row><icon/></row></face>');
  });

  test('does not choose what lies under the pointer when it is let go', async () => {
    const shown = await show(FLAT);
    laidOut(shown);
    pointer(row(shown, 'Stand van de tegel'), 'pointerdown', 100, placeOf(shown, 'Stand van de tegel'));
    pointer(window, 'pointermove', 100, ROW + 5);
    pointer(window, 'pointerup', 100, ROW + 5);
    row(shown, 'Rij').click();
    await quiet();
    expect(chosen(shown)).toEqual(['Stand van de tegel']);
  });

  test('stops when the view goes', async () => {
    const shown = await show(FLAT);
    laidOut(shown);
    pointer(row(shown, 'Stand van de tegel'), 'pointerdown', 100, placeOf(shown, 'Stand van de tegel'));
    pointer(window, 'pointermove', 100, ROW + 5);
    shown.blocks.remove();
    const before = shown.editor.draft().text;
    pointer(window, 'pointerup', 100, ROW + 5);
    expect([shown.editor.draft().text, document.querySelector('mh-float-menu')]).toEqual([before, null]);
  });
});

describe('what the template is for', () => {
  const part = (shown: Shown, name: string): HTMLElement => all(shown.blocks, 'details').find((one) => words(one.querySelector('summary')).startsWith(name))!;
  const checks = (shown: Shown): HTMLElement[] => [...part(shown, 'Voor welke tegels').querySelectorAll<HTMLElement>('[role="checkbox"]')];
  const on = (shown: Shown): string[] => checks(shown).filter((one) => one.getAttribute('aria-checked') === 'true').map(words);
  const check = async (shown: Shown, name: string): Promise<void> => { checks(shown).find((one) => words(one) === name)!.click(); await settle(shown.blocks); };

  test('is one kind of tile or more, or any', async () => {
    const shown = await show(inFace('<name/>', { for: 'light switch' }));
    expect(words(part(shown, 'Voor welke tegels').querySelector('summary'))).toBe('Voor welke tegels Lamp en Schakelaar');
    expect([checks(shown).length, on(shown)]).toEqual([22, ['Lamp', 'Schakelaar']]);
    await check(shown, 'Klimaat');
    await check(shown, 'Lamp');
    expect(shown.editor.draft().read.draft!.kinds).toEqual(['switch', 'climate']);
    await check(shown, 'Elke andere soort');
    expect([shown.editor.draft().read.draft!.kinds, on(shown)]).toEqual([['any'], ['Elke andere soort']]);
    await check(shown, 'Lamp');
    expect(shown.editor.draft().read.draft!.kinds).toEqual(['light']);
    // it is always for something
    await check(shown, 'Lamp');
    expect([shown.editor.draft().read.draft!.kinds, checks(shown).find((one) => words(one) === 'Lamp')!.getAttribute('aria-disabled')]).toEqual([['light'], 'true']);
  });
});

describe('the devices the template asks for', () => {
  const part = (shown: Shown): HTMLElement => all(shown.blocks, 'details').find((one) => words(one.querySelector('summary')).startsWith('Apparaten waar het sjabloon om vraagt'))!;
  const fields = (shown: Shown): HTMLElementTagNameMap['mh-text-field'][] => [...part(shown).querySelectorAll('mh-text-field')];
  async function type(shown: Shown, at: number, text: string): Promise<void> {
    const field = fields(shown)[at]!;
    const input = inside<HTMLInputElement>(field, 'input');
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle(shown.blocks);
    await field.updateComplete;
  }
  const slots = (shown: Shown) => shown.editor.draft().read.draft!.slots.map(({ name, label, kinds, optional }) => [name, label, kinds.join(' '), optional]);

  test('come one by one, with a name, what the house sees and the kinds it can be', async () => {
    const shown = await show(inFace('<text>a</text>'));
    buttonOf(shown, 'Apparaat vragen').click();
    await settle(shown.blocks);
    expect(slots(shown)).toEqual([['apparaat', 'Apparaat', 'any', false]]);
    expect(fields(shown).map(({ label, value }) => [label, value])).toEqual([['Naam in de tekst', 'apparaat'], ['Wat het huis ziet', 'Apparaat']]);
    shown.editor.setText([0, 0], '{apparaat}');
    await type(shown, 0, 'buiten');
    await type(shown, 1, 'Ter vergelijking');
    expect([slots(shown)[0]!.slice(0, 2), shown.editor.draft().read.draft!.faces[0]!.blocks[0]!.text]).toEqual([['buiten', 'Ter vergelijking'], '{buiten}']);
    const optional = part(shown).querySelector('mh-switch')!;
    expect(optional.label).toBe('Mag leeg blijven');
    inside(optional, '[role="switch"]').click();
    [...part(shown).querySelectorAll<HTMLElement>('[role="checkbox"]')].find((one) => words(one) === 'Sensor')!.click();
    await settle(shown.blocks);
    expect(slots(shown)).toEqual([['buiten', 'Ter vergelijking', 'sensor', true]]);
    buttonOf(shown, 'buiten weghalen').click();
    await settle(shown.blocks);
    expect([slots(shown), focused()]).toEqual([[], buttonOf(shown, 'Apparaat vragen')]);
  });

  test('are one step to undo while somebody types the name', async () => {
    const shown = await show(inFace('<text>{buiten}</text>', { before: '<slot name="buiten" label="Buiten"/>' }));
    for (const typed of ['b', 'bi', 'bin']) await type(shown, 0, typed);
    expect([slots(shown)[0]![0], shown.editor.draft().read.draft!.faces[0]!.blocks[0]!.text]).toEqual(['bin', '{bin}']);
    shown.editor.undo();
    await settle(shown.blocks);
    expect([slots(shown)[0]![0], fields(shown)[0]!.value]).toEqual(['buiten', 'buiten']);
  });

  test('have a name that can be one: else it waits and says why', async () => {
    const shown = await show(inFace('<text>a</text>', { before: '<slot name="buiten" label="Buiten"/><slot name="binnen" label="Binnen"/>' }));
    for (const [typed, why] of [['', 'Geef een naam.'], ['Buiten', 'Begin met een kleine letter; daarna kleine letters, cijfers en _.'], ['name', 'Deze naam heeft al een vaste betekenis.'], ['binnen', 'Deze naam staat al in de tekst.']] as const) {
      await type(shown, 0, typed);
      expect([fields(shown)[0]!.state, fields(shown)[0]!.help, fields(shown)[0]!.value, slots(shown)[0]![0]]).toEqual(['error', why, typed, 'buiten']);
    }
    await type(shown, 0, 'zolder');
    expect([fields(shown)[0]!.state, slots(shown)[0]![0]]).toEqual(['idle', 'zolder']);
  });

  test('with one name are changed and taken away each by themselves', async () => {
    const shown = await show(inFace('<text>{buiten}</text>', { before: '<slot name="buiten" label="Eerste" for="sensor"/><slot name="buiten" label="Tweede"/>' }));
    const said = (): string[] => shown.editor.draft().text.match(/<slot[^>]*>/g)!;
    expect(fields(shown).map(({ state }) => state)).toEqual(['error', 'idle', 'error', 'idle']);
    await type(shown, 2, 'binnen');
    await type(shown, 3, 'In huis');
    expect(said()).toEqual(['<slot name="buiten" for="sensor" label="Eerste"/>', '<slot name="binnen" label="In huis"/>']);
    shown.editor.undo();
    shown.editor.undo();
    await settle(shown.blocks);
    [...part(shown).querySelectorAll<HTMLElement>('.away')][1]!.click();
    await settle(shown.blocks);
    expect(said()).toEqual(['<slot name="buiten" for="sensor" label="Eerste"/>']);
  });

  test('take over the rest while the name cannot be one', async () => {
    const shown = await show(inFace('<text>a</text>', { before: '<slot name="Buiten" label="Buiten"/>' }));
    await type(shown, 1, 'Tuinhuis');
    [...part(shown).querySelectorAll<HTMLElement>('[role="checkbox"]')].find((one) => words(one) === 'Sensor')!.click();
    await settle(shown.blocks);
    expect(shown.editor.draft().text).toContain('<slot name="Buiten" for="sensor" label="Tuinhuis"/>');
    expect([fields(shown)[0]!.state, fields(shown)[1]!.state]).toEqual(['error', 'idle']);
  });

  test('are eight at most', async () => {
    const shown = await show(inFace('<text>a</text>'));
    for (let i = 0; i < 8; i += 1) { buttonOf(shown, 'Apparaat vragen').click(); await settle(shown.blocks); }
    expect(slots(shown)).toHaveLength(8);
    expect(all(shown.blocks, 'button').some((one) => words(one) === 'Apparaat vragen' && one.getAttribute('aria-disabled') !== 'true')).toBe(false);
    expect(words(part(shown))).toContain('Hooguit 8 plekken.');
  });
});

describe('a text that cannot be read', () => {
  test('leaves the tree as it was, to look at, with the way to the text', async () => {
    const shown = await show(inFace('<name/><state/>'));
    const ways = record<{ at: { from: number; to: number } }>(shown.blocks, 'show-text');
    const right = shown.editor.draft().text;
    shown.editor.type(right.replace('<state/>', '<state'));
    await settle(shown.blocks);
    expect(rows(shown).map(says)).toEqual(['Naam van de tegel', 'Stand van de tegel']);
    expect(inside(shown.blocks, '.all').inert).toBe(true);
    const note = inside(shown.blocks, '[role="alert"]');
    const [problem] = shown.editor.draft().read.problems;
    expect(words(note)).toContain(`Regel ${problem!.line}: `);
    const way = [...note.querySelectorAll('mh-button')].find((one) => words(one) === 'Tekst')!;
    way.click();
    expect(ways).toEqual([{ at: problem!.at }]);
    shown.editor.type(right);
    await settle(shown.blocks);
    expect([inside(shown.blocks, '.all').inert, shown.blocks.shadowRoot!.querySelector('[role="alert"]')]).toEqual([false, null]);
  });

  test('that never could has only that', async () => {
    const shown = await show('<template');
    expect([rows(shown), all(shown.blocks, '[role="alert"]').length]).toEqual([[], 1]);
  });

  test('is not one with a mistake in a block', async () => {
    const shown = await show(inFace('<row gap="xxl"><name/></row>'));
    expect([shown.editor.draft().read.template, all(shown.blocks, '[role="alert"]')]).toEqual([null, []]);
    expect(rows(shown).map(says)).toEqual(['Rij ruimte XXL', 'Naam van de tegel']);
  });
});

describe('with only the keyboard', () => {
  /** What Tab, the arrow keys, Enter and letters do, also where the browser does that by itself. */
  function hands(shown: Shown) {
    const nameOf = (element: HTMLElement): string => {
      const host = (element.getRootNode() as ShadowRoot).host as HTMLElement & { label?: string } | undefined;
      const labelled = element.id ? (element.getRootNode() as ShadowRoot).querySelector(`label[for="${element.id}"]`) : null;
      return element.getAttribute('aria-label') ?? (labelled ? words(labelled) : words(element) || words(host) || host?.label || '');
    };
    const groupOf = (element: HTMLElement): string => element.closest('[role="radiogroup"]')?.getAttribute('aria-label') ?? '';
    const press = async (name: string): Promise<void> => {
      const target = focused();
      const event = key(target, name);
      if (name === 'Enter' && !event.defaultPrevented && target instanceof HTMLButtonElement) target.click();
      await quiet();
    };
    const tab = async (to: string): Promise<void> => {
      const stops = focusables(document.body);
      const at = stops.indexOf(focused());
      for (const step of [...stops.slice(at + 1), ...stops.slice(0, at + 1)]) {
        step.focus();
        if (nameOf(focused()) === to || groupOf(focused()) === to) { await quiet(); return; }
      }
      throw new Error(`Tab does not come at ${to}, only at ${stops.map(nameOf).join(', ')}`);
    };
    const pick = async (item: string): Promise<void> => {
      for (let i = 0; i < 30 && called(focused()) !== item; i += 1) await press('ArrowDown');
      expect(called(focused())).toBe(item);
      await press('Enter');
    };
    const go = async (name: string): Promise<void> => {
      const tree = rows(shown).filter((one) => one.tabIndex === 0);
      const face = tree.find((one) => one.closest('[role="tree"]')!.contains(row(shown, name))) ?? tree[0]!;
      for (let i = 0; i < 200 && focused() !== face; i += 1) { const stops = focusables(document.body); stops[(stops.indexOf(focused()) + 1) % stops.length]!.focus(); }
      await press('Home');
      for (let i = 0; i < 30 && says(focused()) !== name; i += 1) await press('ArrowDown');
      expect(says(focused())).toBe(name);
    };
    const set = async (label: string, option: string): Promise<void> => {
      await tab(label);
      const list = focused();
      if (list instanceof HTMLSelectElement) {
        const index = [...list.options].findIndex((one) => words(one) === option);
        expect([label, option, index]).not.toEqual([label, option, -1]);
        list.selectedIndex = index;
        list.dispatchEvent(new Event('change', { bubbles: true }));
      } else {
        for (let i = 0; i < 6 && !(nameOf(focused()) === option && focused().getAttribute('aria-checked') === 'true'); i += 1) await press('ArrowRight');
        expect(nameOf(focused())).toBe(option);
      }
      await quiet();
    };
    return {
      set, tab, press, pick, go,
      add: async (kind: string): Promise<void> => { await tab('Blok toevoegen'); await press('Enter'); await pick(kind); },
      write: async (text: string): Promise<void> => {
        await tab('Tekst');
        const area = focused() as HTMLTextAreaElement;
        area.value = text;
        area.setSelectionRange(text.length, text.length);
        area.dispatchEvent(new Event('input', { bubbles: true }));
        await quiet();
      },
      does: async (name: string, what: string): Promise<void> => {
        await go(name);
        await press('Tab');
        await tab(`Menu van ${name.split(' ')[0]}`);
        await press('Enter');
        await pick(what);
      },
    };
  }

  test('a round dimmer is made of nothing', async () => {
    const shown = await show('<template name="Ronde dimmer" for="light"><face size="wide"/></template>');
    const { add, set, write, tab, press, pick, go, does } = hands(shown);
    await add('Rij');
    await set('Ruimte ertussen', 'M');
    await add('Draaiknop');
    await set('Waarde', 'dim (dim) · 60%');
    await set('Grootte', 'L');
    await add('Icoon');
    await add('Stapel');
    await set('Ruimte ertussen', 'Geen');
    await add('Tekst');
    await set('Grootte', 'XL');
    await write('{if active}{dim}{else}Uit{end}');
    await add('Naam');
    await add('Tekst');
    await set('Grootte', 'S');
    await write('{if active}Aan{else}was {dim}{end}');
    expect(shown.editor.draft().text).toBe(`${ROUND_DIMMER.split('  <face size="small">')[0]}</template>`);

    await tab('Vlak voor Klein, Hoog of Groot');
    await press('Enter');
    await pick('Klein');
    // the one that is finished is out of the way
    await tab('Vlak · Breed 7 blokken');
    await press('Enter');
    await does('Tekst {if active}Aan{else}was {dim}{end} S', 'Weghalen');
    await does('Tekst {if active}{dim}{else}Uit{end} XL', 'Naar buiten');
    await set('Grootte', 'L');
    await does('Stapel ruimte geen', 'Naar buiten');
    await does('Stapel ruimte geen', 'Omhoog');
    await set('Ruimte ertussen', 'S');
    await does('Rij ruimte M', 'Naar binnen');
    await does('Rij ruimte M', 'Omhoog');
    await set('Ruimte ertussen', 'S');
    await go('Draaiknop dim · L');
    await set('Grootte', 'S');
    await go('Icoon van het apparaat');
    await set('Grootte', 'S');
    expect(shown.editor.draft().text).toBe(ROUND_DIMMER);
    expect(shown.editor.draft().read.problems).toEqual([]);
  });
});
