// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest';
import type { CapabilityValue, Device } from '../../../src/homey/types';
import { createTranslate } from '../../../src/i18n';
import { blockRules, insideOf, type PropRule } from '../../../src/templates/block-rules';
import { readTemplate } from '../../../src/templates/check';
import { createTemplateSheets } from '../../../src/templates/css';
import { drawFace, type DrawFacts, type DrawnFace } from '../../../src/templates/draw';
import { createPreparer } from '../../../src/templates/prepare';
import { BLOCK_KINDS, type BlockKind, type FaceSize } from '../../../src/templates/types';
import { BLOCK_PARTS, FREE_STATE } from '../../../src/theme/css/parts';
import { tileView } from '../../../src/ui/model/tile-view';
import type { MhDial } from '../../../src/ui/parts/dial';
import type { MhIcon } from '../../../src/ui/parts/icon';
import '../../../src/ui/tiles/template-face';
import type { MhTemplateFace } from '../../../src/ui/tiles/template-face';
import { templateFaceStyles } from '../../../src/ui/tiles/template-styles';
import { tileOf, type TileKind } from '../../helpers/every-tile';
import { inside, mount, settle } from '../../helpers/mount';
import { inFace, ROUND_DIMMER } from '../../helpers/template-texts';

afterEach(() => { document.body.replaceChildren(); });

const t = createTranslate('nl');
type Face = MhTemplateFace & { updateComplete: Promise<unknown> };

interface More { size?: FaceSize; values?: Readonly<Record<string, CapabilityValue>>; name?: string; facts?: Partial<DrawFacts> }

/** What there is to draw on a tile of a kind for a template, as the tile works it out. */
function drawn(kind: TileKind, text: string, { size = 'small', values = {}, name, facts = {} }: More = {}): DrawnFace {
  const { device, spec } = tileOf(kind) as { device: Device; spec: DrawFacts['spec'] };
  for (const [id, value] of Object.entries(values)) device.capabilities[id]!.value = value;
  if (name !== undefined) device.name = name;
  const prepared = createPreparer().of({ id: 'tpl', rev: 1, text });
  if (!prepared) throw new Error(`${text}: ${JSON.stringify(readTemplate(text).problems.map(({ code, with: about }) => [code, about]))}`);
  const face = drawFace(prepared, size, {
    spec, device, view: tileView(spec as never, device, t), slots: {}, now: new Date(2026, 10, 24, 19, 8), t, snapshot: null, net: null,
    getDevice: (id) => (id === device.id ? device : undefined), canControl: true, editing: false, house: true, ...facts,
  });
  if (!face) throw new Error('no face');
  return face;
}
const show = (drawing: DrawnFace, props: Record<string, unknown> = {}): Promise<Face> => mount<Face>('mh-template-face', { drawn: drawing, ...props });
const face = (kind: TileKind, blocks: string, more: More = {}, props: Record<string, unknown> = {}): Promise<Face> => show(drawn(kind, inFace(blocks), more), props);
const root = (own: Face): HTMLElement => inside(own, '.tpl');
/** The blocks of a kind, or all of them, in their order. */
const blocksOf = (own: Face, kind?: BlockKind): HTMLElement[] => [...own.shadowRoot!.querySelectorAll<HTMLElement>(kind ? `.block.${kind}` : '.block')];
const block = (own: Face, kind: BlockKind): HTMLElement => { const [one, ...more] = blocksOf(own, kind); expect([kind, more]).toEqual([kind, []]); return one!; };
const parts = (element: Element): string[] => (element.getAttribute('part') ?? '').split(' ');
const words = (element: Element): string => (element.textContent ?? '').replace(/\s+/g, ' ').trim();

/** A tile every kind of block has something to say on, what one is about there, and what stands in one. */
const ON: Readonly<Record<BlockKind, { kind: TileKind; props?: string; own?: Partial<Record<string, string>> }>> = {
  stack: { kind: 'light' }, row: { kind: 'light' }, grid: { kind: 'light' }, layer: { kind: 'light' }, spacer: { kind: 'light' },
  icon: { kind: 'light' }, name: { kind: 'light' }, state: { kind: 'light' }, value: { kind: 'sensor' }, text: { kind: 'light' },
  image: { kind: 'light', props: 'src="asset:auto"' }, chart: { kind: 'sensor' }, bar: { kind: 'tank' }, ring: { kind: 'tank' }, chip: { kind: 'light' },
  slider: { kind: 'light' }, dial: { kind: 'light' }, toggle: { kind: 'light' }, buttons: { kind: 'climate', props: 'of="thermostat_mode"' },
};
const FILLED = { blocks: '<name/><icon/>', one: '<icon/>', text: 'Woorden', css: '', nothing: '' };
const write = (kind: BlockKind, props = ''): string => {
  const more = ON[kind].props ?? '';
  const [name] = props.split('=');
  const own = [props, ...(more.startsWith(`${name}=`) ? [] : [more])].filter(Boolean).join(' ');
  return `<${kind}${own ? ` ${own}` : ''}>${FILLED[insideOf(kind)!]}</${kind}>`;
};
const show1 = async (kind: BlockKind, props = ''): Promise<HTMLElement> => block(await face(ON[kind].kind, write(kind, props)), kind);

describe('every block there is', () => {
  test('stands in the face, by the names it has for CSS and with the state that only the dashboard says', async () => {
    for (const kind of BLOCK_KINDS) {
      const own = await face(ON[kind].kind, write(kind, 'part="kop"'));
      expect([kind, parts(block(own, kind))]).toEqual([kind, ['block', `block-${kind}`, FREE_STATE, 'kop']]);
      expect(parts(root(own))).toEqual(['tpl', FREE_STATE]);
      for (const other of blocksOf(own)) expect(parts(other).slice(0, 1).concat(FREE_STATE)).toEqual(['block', FREE_STATE]);
    }
  });

  /** How a property is seen: by a class of the block. The other ones are settled before anything is drawn. */
  const CLASS: Readonly<Record<string, (kind: BlockKind, value: string) => string | null>> = {
    size: (kind, value) => (['dial', 'ring', 'image'].includes(kind) ? `side-${value}` : value),
    colour: (_, value) => (value === 'auto' ? null : value),
    align: (kind, value) => (['stack', 'row', 'layer'].includes(kind) ? `items-${value}` : kind === 'grid' ? `across-${value}` : `at-${value}`),
    gap: (_, value) => `gap-${value}`, justify: (_, value) => `to-${value}`, wrap: (_, value) => (value === 'true' ? 'wraps' : null), columns: (_, value) => `columns-${value}`,
    lines: (_, value) => (value === '1' ? null : `lines-${value}`), ratio: (_, value) => (value === 'auto' ? null : `ratio-${value.replace(':', '-')}`), fit: (_, value) => (value === 'contain' ? 'whole' : null),
  };
  const SETTLED = ['of', 'when', 'part', 'name', 'src', 'unit', 'places', 'range', 'fill', 'min', 'max', 'icon'];
  const valuesOf = (rule: PropRule): readonly string[] => (rule.is === 'option' ? rule.options : rule.is === 'yes' ? ['true', 'false'] : []);
  const css = templateFaceStyles.cssText;

  test.each(BLOCK_KINDS)('%s looks as each of its properties says', async (kind) => {
    const plain = await show1(kind);
    for (const [prop, rule] of Object.entries(blockRules(kind))) {
      const look = CLASS[prop];
      if (!look) { expect(SETTLED).toContain(prop); continue; }
      for (const value of valuesOf(rule)) {
        const own = await show1(kind, `${prop}="${value}"`);
        const wanted = look(kind, value);
        const added = [...own.classList].filter((name) => !plain.classList.contains(name));
        if (wanted !== null) expect([kind, prop, value, [...own.classList]]).toEqual([kind, prop, value, expect.arrayContaining([wanted])]);
        else expect([kind, prop, value, added]).toEqual([kind, prop, value, []]);
        // a class that nothing is written for would be seen by nobody
        for (const name of added) expect([kind, name, css.includes(`.${name}`)]).toEqual([kind, name, true]);
      }
    }
  });

  test('what it says is the text and nothing but text', async () => {
    const name = '<b>Hal</b> & "trap"';
    const own = await face('light', '<name/><text>{name}</text><chip icon="bolt">{name}</chip><state/>', { name });
    for (const kind of ['name', 'text', 'chip'] as const) expect([kind, words(block(own, kind))]).toEqual([kind, name]);
    expect(own.shadowRoot!.querySelector('b')).toBeNull();
    expect(words(block(own, 'state'))).toBe('Aan · 60%');
  });

  test('a value has its unit beside it, smaller, or none', async () => {
    for (const [props, wanted, small] of [['', '11,4 °C', null], ['unit="normal"', '11,4 °C', null], ['unit="small"', '11,4°C', '°C'], ['unit="none"', '11,4', null], ['unit="small" places="0"', '11°C', '°C']] as const) {
      const own = await show1('value', props);
      expect([props, words(own), own.querySelector('.unit')?.textContent ?? null]).toEqual([props, wanted, small]);
    }
  });

  test('a text goes over no more lines than it says, one of its own accord', async () => {
    expect([...(await show1('text')).classList].some((name) => name.startsWith('lines'))).toBe(false);
    expect((await show1('text', 'lines="3"')).classList.contains('lines-3')).toBe(true);
  });

  test('a number by itself is told apart, for one that is cut off reads as another; words with a number in them are words', async () => {
    const said = async (blocks: string): Promise<[string, boolean][]> => blocksOf(await face('light', blocks)).map((own) => [words(own), own.classList.contains('figure')]);
    expect(await said('<text>{dim}</text><value/><text>was {dim}</text><text>Aan</text><name/>')).toEqual([['60%', true], ['60%', true], ['was 60%', false], ['Aan', false], ['Leeslamp', false]]);
    expect(await said('<value of="dim" unit="none"/><chip>{dim}</chip>')).toEqual([['60', true], ['60%', false]]);
    expect(templateFaceStyles.cssText).toMatch(/\.figure:where\(\.row > :last-child\) \{ overflow: visible; \}/);
  });

  test('a word that has a number in it is no number, whatever stands around that', async () => {
    const isFigure = async (name: string): Promise<boolean> => block(await face('light', '<row><text>{name}</text></row>', { name }), 'text').classList.contains('figure');
    for (const own of ['60%', '12345,6', '1.234,5', '−3', '-3,5°', '21,5°C', '+2', '19:08', '24-11', '€3,20', '230W', '3,2kWh', '12m³', '40µg/m³', '7']) expect([own, await isFigure(own)]).toEqual([own, true]);
    for (const own of ['Buitenlamp2', 'L1', 'A4', '3D-printer', '4K-televisie', '2x2x2-kubus', '1e-verdieping', 'Lamp60%', '%', '21,5 °C', 'Aan']) expect([own, await isFigure(own)]).toEqual([own, false]);
  });

  test('a number goes on over the edge only where nothing stands beside it', async () => {
    const numbers = async (blocks: string): Promise<boolean[]> => blocksOf(await face('light', blocks), 'text').map((own) => own.classList.contains('figure') && own.matches('.row > :last-child'));
    const [one, row] = ['<text>{dim}</text>', '<row><icon/><text>{dim}</text></row>'];
    for (const free of [row, `<stack><name/>${row}</stack>`, `<row><icon/>${row}</row>`, `<row><icon/><stack><name/>${row}</stack></row>`, `<layer><icon/>${row}</layer>`]) expect([free, await numbers(free)]).toEqual([free, [true]]);
    for (const beside of [`<row>${row}<name/></row>`, `<row><stack>${row}<name/></stack><icon/></row>`, `<row><row><icon/>${row}</row><name/></row>`, `<row><layer>${row}</layer><toggle/></row>`, `<row>${one}<name/></row>`]) expect([beside, await numbers(beside)]).toEqual([beside, [false]]);
    // beside each other in columns: the last one, and the last of them all
    expect(await numbers(`<grid columns="2">${row}${row}${row}</grid>`)).toEqual([false, true, true]);
    expect(await numbers(`<grid>${row}${row}</grid>`)).toEqual([false, true]);
    expect(await numbers(`<grid columns="3">${row}${row}${row}${row}<name/></grid>`)).toEqual([false, false, true, false]);
    expect(await numbers(`<row><grid>${row}</grid><icon/></row>`)).toEqual([false]);
    // in the middle of what is round it would lie over the line of that
    expect([await numbers(`<ring of="dim">${row}</ring>`), await numbers(`<dial of="dim">${row}</dial>`)]).toEqual([[false], [false]]);
  });

  test('an icon is that of the device or the one it names, filled on a tile that is on', async () => {
    const icon = (own: Face): MhIcon => block(own, 'icon').querySelector('mh-icon')!;
    expect(icon(await face('light', '<icon/>'))).toMatchObject({ name: 'lightbulb', filled: false });
    expect(icon(await face('light', '<icon name="bolt"/>', {}, { on: true }))).toMatchObject({ name: 'bolt', filled: true });
  });

  test('a pill has its icon before its words, and can be an icon alone', async () => {
    const own = await show1('chip', 'icon="bolt"');
    expect([...own.children].map(({ localName }) => localName)).toEqual(['mh-icon', 'span']);
    expect(own.classList.contains('bare')).toBe(false);
    const alone = block(await face('light', '<chip icon="bolt"></chip>'), 'chip');
    expect([...alone.children].map(({ localName }) => localName)).toEqual(['mh-icon']);
    expect(alone.classList.contains('bare')).toBe(true);
    expect((await show1('chip')).querySelector('mh-icon')).toBeNull();
  });

  test('a bar is as full as its value, and empty when that is not known', async () => {
    const full = (own: HTMLElement): string | undefined => own.querySelector<HTMLElement>('i')?.style.getPropertyValue('--_full');
    expect(full(await show1('bar'))).toBe('0.64');
    expect(full(await show1('bar', 'min="50" max="100"'))).toBe('0.28');
    expect((await show1('bar')).children).toHaveLength(1);
    const away = drawn('tank', inFace('<bar/>'), { facts: {} });
    const unknown = await show({ ...away, blocks: away.blocks.map(({ fraction: _, ...rest }) => rest) });
    expect(block(unknown, 'bar').children).toHaveLength(0);
  });

  test('when that changes it slides there: nothing gets another size, so the page is not laid out for every picture of it', () => {
    const [, fill] = /\.bar > i \{([^}]*)\}/.exec(templateFaceStyles.cssText)!;
    expect(fill).toMatch(/transition: transform /);
    expect(fill).toMatch(/transform: translateX\([^;]*--_full/);
    expect(fill!.split(';').filter((line) => /^\s*(?:width|left|right|inset)\b/.test(line) && line.includes('--_full'))).toEqual([]);
  });

  test('a ring is the round one of the dashboard, without anything to turn, with a block in its middle', async () => {
    const own = await face('tank', '<ring size="l" colour="tertiary"><value size="s"/></ring>', {}, { on: true });
    const ring = block(own, 'ring') as unknown as MhDial;
    expect(ring.localName).toBe('mh-dial');
    expect(ring).toMatchObject({ variant: 'ring', size: 'l', colour: 'tertiary', on: true, fraction: 0.64, dimmed: false });
    expect(ring.shadowRoot!.querySelector('[role]')).toBeNull();
    expect([...ring.children]).toEqual([block(own, 'value')]);
    expect(((await show1('ring')) as unknown as MhDial)).toMatchObject({ size: 'm', colour: 'auto', on: false });
    const away = drawn('tank', inFace('<ring/>'));
    const unknown = await show({ ...away, blocks: away.blocks.map(({ fraction: _, ...rest }) => rest) });
    expect(block(unknown, 'ring')).toMatchObject({ fraction: 0, dimmed: true });
  });

  test('a photo keeps its place with the icon of the device in it, and a chart says its number, as long as neither can be shown', async () => {
    const own = await show1('image', 'ratio="16:9"');
    expect(own.querySelector('mh-icon')).toMatchObject({ name: 'lightbulb' });
    expect(own.querySelector('img, mh-photo')).toBeNull();
    expect(words(await show1('chart'))).toBe('11,4 °C');
  });
});

describe('what holds other blocks', () => {
  test('has them in their order, as deep as they go', async () => {
    const own = await face('light', '<stack><row><icon/><grid columns="3"><name/><layer><text>Onder</text><text>Boven</text></layer></grid></row><spacer/><state/></stack>');
    const kinds = (of: Element): unknown[] => [...of.children].filter((child) => child.classList.contains('block')).map((child) => [child.classList[1], ...kinds(child)]);
    expect(kinds(root(own))).toEqual([['stack', ['row', ['icon'], ['grid', ['name'], ['layer', ['text'], ['text']]]], ['spacer'], ['state']]]);
    expect(blocksOf(own, 'text').map(words)).toEqual(['Onder', 'Boven']);
  });

  test('says nothing itself: a space is empty', async () => {
    expect((await face('light', '<stack><name/><spacer/></stack>')).shadowRoot!.querySelector('.spacer')!.childNodes.length).toBeLessThanOrEqual(1);
    expect(words(await show1('spacer'))).toBe('');
  });
});

describe('what is set', () => {
  test('has an empty place in the face, as large as it is itself, by its key', async () => {
    for (const [kind, blocks] of [['slider', '<slider/>'], ['dial', '<dial size="s"/>'], ['toggle', '<toggle/>'], ['buttons', '<buttons of="thermostat_mode"/>']] as const) {
      const drawing = drawn(ON[kind].kind, inFace(`<row><name/>${blocks}</row>`));
      const own = await show(drawing);
      const place = block(own, kind);
      expect([kind, place.localName, place.dataset['control'], words(place)]).toEqual([kind, 'div', drawing.controls[0]!.key, '']);
      expect(place.children).toHaveLength(0);
    }
    const dimmer = await face('light', '<dial size="s"/>');
    expect([...block(dimmer, 'dial').classList]).toContain('side-s');
    expect([...block(await face('light', '<dial/>'), 'dial').classList]).toContain('side-m');
  });

  test('a dial has the block that belongs in its middle there', async () => {
    const own = await show(drawn('light', ROUND_DIMMER, { size: 'wide' }), { on: true });
    expect([...block(own, 'dial').children]).toEqual([block(own, 'icon')]);
    expect(own.shadowRoot!.querySelectorAll('[data-control]')).toHaveLength(1);
    expect(blocksOf(own, 'text').map(words)).toEqual(['60%', 'Aan']);
  });
});

describe('the face as a whole', () => {
  test('is not read out, not touched, and has no style, role or button anywhere in it', async () => {
    for (const kind of BLOCK_KINDS) {
      const own = await face(ON[kind].kind, write(kind));
      expect(own.getAttribute('aria-hidden')).toBe('true');
      const visit = (node: ParentNode): Element[] => [...node.querySelectorAll('*')].flatMap((element) => [element, ...(element.shadowRoot ? visit(element.shadowRoot) : [])]);
      for (const element of visit(own.shadowRoot!)) {
        expect([kind, element.localName, element.getAttribute('role'), element.getAttribute('tabindex'), element.localName === 'button', element.localName === 'a']).toEqual([kind, element.localName, null, null, false, false]);
        // how full a bar is comes through the CSSOM; nothing else has a look of its own
        if (element.localName !== 'i') expect([kind, element.localName, element.getAttribute('style')]).toEqual([kind, element.localName, null]);
      }
    }
    expect(templateFaceStyles.cssText).toMatch(/:host \{[^}]*pointer-events: none/);
  });

  test('passes up the names that are the same in every template, and no others', async () => {
    const own = await face('light', '<name part="kop"/>');
    expect(own.getAttribute('exportparts')!.split(', ')).toEqual(['tpl', 'block', ...BLOCK_PARTS, FREE_STATE]);
  });

  test('is empty without anything to draw', async () => {
    const own = await mount<Face>('mh-template-face');
    expect(blocksOf(own)).toEqual([]);
  });

  test('draws nothing again but the text that is another one', async () => {
    const dimmer = (dim: number): DrawnFace => drawn('light', ROUND_DIMMER, { size: 'wide', values: { dim } });
    const own = await show(dimmer(0.6), { on: true });
    const before = blocksOf(own);
    const seen: MutationRecord[] = [];
    const watcher = new MutationObserver((records) => { seen.push(...records); });
    watcher.observe(own.shadowRoot!, { subtree: true, childList: true, characterData: true, attributes: true });
    /** Every change there was, once it was told. */
    const changed = async (next: DrawnFace): Promise<unknown[]> => {
      own.drawn = next;
      await settle(own);
      await new Promise((resolve) => { setTimeout(resolve); });
      return seen.splice(0).map(({ type, target }) => [type, target.textContent]);
    };
    expect(await changed(dimmer(0.6))).toEqual([]);
    expect(await changed(dimmer(0.45))).toEqual([['characterData', '45%']]);
    watcher.disconnect();
    expect(blocksOf(own)).toEqual(before);
  });

  test('keeps a block that stays when one before it goes: what lies over its place stays there', async () => {
    const own = await show(drawn('light', inFace('<text when="dim > 50">Fel</text><dial/>')));
    const place = block(own, 'dial');
    own.drawn = drawn('light', inFace('<text when="dim > 50">Fel</text><dial/>'), { values: { dim: 0.2 } });
    await settle(own);
    expect(blocksOf(own, 'text')).toHaveLength(0);
    expect(block(own, 'dial')).toBe(place);
  });

  test('says that its tile is on, for the colours there', async () => {
    const own = await face('light', '<name/>');
    expect(own.hasAttribute('on')).toBe(false);
    own.on = true;
    await settle(own);
    expect(own.hasAttribute('on')).toBe(true);
  });
});

describe('the CSS of a template', () => {
  test('is one sheet for all its tiles, in there alone, after that of the dashboard', async () => {
    const [sheets, page] = [createTemplateSheets(), [...document.adoptedStyleSheets]];
    const css = '[part~="kop"]{color:red}';
    const [one, two] = [await face('light', '<name part="kop"/>', {}, { sheet: sheets.of('tpl-1', css) }), await face('sensor', '<name part="kop"/>', {}, { sheet: sheets.of('tpl-1', css) })];
    const [first, second] = [one, two].map((own) => own.shadowRoot!.adoptedStyleSheets);
    expect(first!.at(-1)).toBeInstanceOf(CSSStyleSheet);
    expect(second!.at(-1)).toBe(first!.at(-1));
    expect(first!.length).toBeGreaterThan(1);
    expect(document.adoptedStyleSheets).toEqual(page);
    expect([...one.shadowRoot!.querySelectorAll('*')].some((element) => element.shadowRoot?.adoptedStyleSheets.includes(first!.at(-1)!))).toBe(false);
  });

  test('goes when there is none, and makes way for another', async () => {
    const sheets = createTemplateSheets();
    const own = await face('light', '<name/>');
    const plain = [...own.shadowRoot!.adoptedStyleSheets];
    for (const css of ['[part~="tpl"]{color:red}', '[part~="tpl"]{color:blue}']) {
      own.sheet = sheets.of(css, css);
      await settle(own);
      expect(own.shadowRoot!.adoptedStyleSheets).toEqual([...plain, own.sheet]);
    }
    own.sheet = null;
    await settle(own);
    expect(own.shadowRoot!.adoptedStyleSheets).toEqual(plain);
  });

  test('wins from the look the dashboard gives a block: no rule here weighs more than a name for CSS', () => {
    const css = templateFaceStyles.cssText.replace(/\/\*[^]*?\*\//g, '');
    /** Without what counts for nothing, `:where(…)`, whatever is in it. */
    const light = (selector: string): string => { const next = selector.replace(/:where\((?:[^()]|\([^()]*\))*\)/g, ''); return next === selector ? next : light(next); };
    const weight = (selector: string): number => (selector.match(/[.#[:]/g) ?? []).length;
    /** `:is(…)` counts as the heaviest that is in it. */
    const heaviest = (selector: string): string => selector.replace(/:is\(([^()]*)\)/g, (_, list: string) => list.split(',').map((one) => one.trim()).sort((a, b) => weight(b) - weight(a))[0]!);
    const rules = [...css.matchAll(/(?:^|[{}])\s*([^{}@]+?)\s*\{([^{}]*)\}/g)].map(([, selectors, declarations]) => ({ selectors: selectors!, declarations: declarations! }));
    expect(rules.length).toBeGreaterThan(40);
    for (const { selectors, declarations } of rules) {
      // what only the dashboard can name may be said from the outside, and by whatever weight
      if (declarations.split(';').every((one) => one.trim() === '' || one.trim().startsWith('--_'))) continue;
      for (const selector of heaviest(light(selectors)).split(',')) {
        const own = selector.trim();
        // the face itself has no name in there
        if (/^:host(\([^)]*\))?$/.test(own)) continue;
        expect([own, weight(own) <= 1]).toEqual([own, true]);
      }
    }
  });
});
