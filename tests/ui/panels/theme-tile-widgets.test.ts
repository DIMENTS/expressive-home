// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest';
import type { TemplateEntry, TemplateKind, TemplateKinds } from '../../../src/templates/types';
import { BUILT_IN, type ThemeFile } from '../../../src/theme/look';
import type { UiContext, WidgetContext } from '../../../src/ui/app/context';
import type { MhFaceList } from '../../../src/ui/panels/face-list';
import type { MhTemplateKinds, SetFace } from '../../../src/ui/panels/template-kinds';
import '../../../src/ui/panels/template-kinds';
import type { MhFoldRow } from '../../../src/ui/parts/fold-row';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import type { WidgetFile } from '../../../src/widgets/widget-file';
import type { Faces } from '../../../src/widgets/widget-library';
import { deepAll, renderedText } from '../../helpers/deep';
import { drawing } from '../../helpers/drawing-widgets';
import { key, mount, record } from '../../helpers/mount';
import { fakeTemplates } from '../../helpers/templates';
import { buttonIn, textHouse } from '../../helpers/text-house';

// Which own widget draws a kind of tile in the whole house, chosen beside what the theme draws it with.

afterEach(() => { document.body.replaceChildren(); });

const says = (element: Node): string => renderedText(element).replace(/\s+/g, ' ').trim();
const ID = (n: number): string => `tpl-${String(n).padStart(16, '0')}`;
const THEME = 't-0123456789abcdef';
const OWN: ThemeFile = { ...BUILT_IN[0]!, id: THEME, name: 'Mijn thema' };
const RUSTIG = BUILT_IN.find(({ id }) => id === 'rustig')!;
const ENTRIES: Partial<TemplateEntry>[] = [{ id: ID(1), text: '<template name="Ring" for="climate"><face size="small"><name/></face></template>' }];
const RING = drawing('ring', 'Thermostaatring', ['climate']);
const HEADING = 'Met eigen code, voor dit huis bij elk thema';
const KEEPS = 'De plaats, de maat, de focusring en een tik blijven van het dashboard.';

interface How { widgets?: WidgetFile[]; faces?: Faces; more?: Partial<WidgetContext>; kinds?: TemplateKinds; file?: ThemeFile; screen?: UiContext['screen']; bare?: true }

async function show({ widgets = [RING], faces = {}, more = {}, kinds = {}, file = OWN, screen, bare }: How = {}) {
  const house = textHouse();
  const library = fakeTemplates(ENTRIES, Object.keys(kinds).length > 0 ? { [THEME]: { kinds, items: [], files: [] } } : {});
  let chosen = faces;
  const context = (): UiContext => ({
    ...house.ctx, ...(screen ? { screen } : {}),
    widgets: { boards: () => [], openBoard: () => {}, own: () => widgets, ...(bare ? {} : { faces: () => chosen, canDraw: () => true, ...more }) },
  });
  const element = await mount<MhTemplateKinds>('mh-template-kinds', { ctx: context(), library, file, used: new Set(['light', 'climate'] as const), slots: {} });
  const rest = async (): Promise<void> => { for (let i = 0; i < 16; i += 1) { await Promise.resolve(); await element.updateComplete; } };
  await rest();
  const sent = record<SetFace>(element, 'set-face');
  element.addEventListener('set-face', (event) => {
    const { kind, widget } = (event as CustomEvent<SetFace>).detail;
    const { [kind]: _was, ...others } = chosen;
    chosen = widget === null ? others : { ...others, [kind]: widget };
    element.ctx = context();
  });
  const row = (kind: TemplateKind) => deepAll(element, `[data-kind="${kind}"]`)[0] as MhFoldRow | undefined;
  const list = (kind: TemplateKind) => row(kind)!.querySelector<MhFaceList>('mh-face-list');
  return {
    element, library, rest, sent, row, list,
    open: async (kind: TemplateKind): Promise<MhFaceList | null> => {
      row(kind)!.dispatchEvent(new CustomEvent('toggle', { detail: { open: true }, bubbles: true, composed: true }));
      await rest();
      await list(kind)?.updateComplete;
      return list(kind);
    },
    radio: (kind: TemplateKind, label: string) => [...list(kind)!.shadowRoot!.querySelectorAll<HTMLElement>('[role="radio"]')].find((one) => one.getAttribute('aria-label') === label)!,
    on: (kind: TemplateKind) => [...list(kind)!.shadowRoot!.querySelectorAll('[role="radio"][aria-checked="true"]')].map((one) => one.getAttribute('aria-label')),
    kinds: () => library.list().themes[THEME]?.kinds,
    told: () => deepAll(element, '.told').map(says).join(' '),
  };
}
/** What a page is made of, without the marks that the drawing itself leaves. */
const drawn = (element: Element): string => element.shadowRoot!.innerHTML.replace(/<!--.*?-->/g, '');
/** The description of the group, as a screen reader puts it together. */
const described = (list: MhFaceList): string => list.shadowRoot!.querySelector('[role="radiogroup"]')!.getAttribute('aria-describedby')!.split(' ').map((id) => says(list.shadowRoot!.getElementById(id)!)).join(' ');

describe('while no widget draws a kind', () => {
  test('the page is what it was: without the choice of the app, without such a widget, and at every other kind', async () => {
    const open = async (how: How): Promise<string> => { const page = await show(how); expect(await page.open('climate')).toBeNull(); return drawn(page.element); };
    const before = await open({ widgets: [], bare: true });
    expect(await open({ bare: true })).toBe(before);
    expect(await open({ widgets: [drawing('lamp', 'Lampje', ['light'])] })).toBe(before);
    expect(before).not.toContain('slot name="house"');
    const page = await show();
    expect(await page.open('light')).toBeNull();
    expect(says(page.element)).not.toContain(HEADING);
  });

  test('a style of the app has no kinds then either', async () => {
    expect(drawn((await show({ file: RUSTIG, widgets: [] })).element)).toBe(drawn((await show({ file: RUSTIG, bare: true })).element));
  });
});

describe('with a widget that draws the kind', () => {
  test('one group of choices under two headings, with what the widget is and what stays with the dashboard', async () => {
    const { open, on } = await show();
    const list = (await open('climate'))!;
    const root = list.shadowRoot!;
    expect(root.querySelectorAll('[role="radiogroup"]')).toHaveLength(1);
    expect([...root.querySelectorAll('[role="group"]')].map((group) => [root.getElementById(group.getAttribute('aria-labelledby')!)!.textContent, [...group.querySelectorAll('[role="radio"]')].map((one) => one.getAttribute('aria-label'))])).toEqual([
      ['Van het thema', ['Zoals elke andere soort', 'Gewone tegel', 'Ring']], [HEADING, ['Widget: Thermostaatring 1.2']],
    ]);
    expect(on('climate')).toEqual(['Zoals elke andere soort']);
    expect(says(list)).toContain('Elke tegel een eigen afgeschermd vak; gaat niet mee als je het thema deelt');
    expect(says(list)).toContain('Eigen code · leest alleen zijn eigen apparaat · bedient niets');
    expect(described(list)).toContain(KEEPS);
  });

  test('how many it draws at once is said for this screen first', async () => {
    const said = async (screen?: UiContext['screen']): Promise<string> => described((await (await show(screen ? { screen } : {})).open('climate'))!);
    expect(await said()).toContain('Op deze laptop tekent eigen code hooguit 16 tegels tegelijk, op een wandtablet of telefoon 8.');
    expect(await said({ wall: true, phone: false })).toContain('Op deze tablet tekent eigen code hooguit 8 tegels tegelijk, op een laptop 16.');
    expect(await said({ wall: false, phone: true })).toContain('Op deze telefoon tekent eigen code hooguit 8 tegels tegelijk, op een laptop 16.');
  });

  test('a choice of the widget is one of the house, and leaves the theme alone', async () => {
    const { open, radio, sent, row, on, library, rest } = await show();
    expect(row('climate')!.sub).toBe('Zoals elke andere soort');
    await open('climate');
    radio('climate', 'Widget: Thermostaatring 1.2').click();
    await rest();
    expect(sent).toEqual([{ kind: 'climate', widget: 'ring' }]);
    expect([row('climate')!.sub, on('climate')]).toEqual(['Widget: Thermostaatring', ['Widget: Thermostaatring 1.2']]);
    expect(library.change).not.toHaveBeenCalled();
  });

  test('what the theme has takes the widget away as well, and one press brings both back', async () => {
    const page = await show({ faces: { climate: 'ring' }, kinds: { light: false } });
    await page.open('climate');
    page.radio('climate', 'Ring').click();
    await page.rest();
    expect(page.sent).toEqual([{ kind: 'climate', widget: null, told: true }]);
    expect(page.kinds()).toEqual({ light: false, climate: ID(1) });
    expect([page.row('climate')!.sub, page.on('climate')]).toEqual(['Ring', ['Ring']]);
    expect(page.told()).toContain('Klimaat · Ring');
    buttonIn(page.element, 'Ongedaan maken').click();
    await page.rest();
    expect(page.sent.at(-1)).toEqual({ kind: 'climate', widget: 'ring', told: true });
    expect([page.kinds(), page.on('climate')]).toEqual([{ light: false }, ['Widget: Thermostaatring 1.2']]);
  });

  test('what the theme had already only takes the widget away', async () => {
    const page = await show({ faces: { climate: 'ring' }, kinds: { climate: false } });
    await page.open('climate');
    page.radio('climate', 'Gewone tegel').click();
    await page.rest();
    expect(page.sent).toEqual([{ kind: 'climate', widget: null }]);
    expect(page.library.change).not.toHaveBeenCalled();
    expect(page.on('climate')).toEqual(['Gewone tegel']);
  });

  test('a style of the app chooses nothing itself, and the widget can be put on and off beside it', async () => {
    const page = await show({ file: RUSTIG });
    expect(deepAll(page.element, 'mh-fold-row').map((one) => one.dataset['kind'])).toEqual(['climate']);
    expect(page.row('climate')!.sub).toBe('Gewone tegel');
    await page.open('climate');
    page.radio('climate', 'Widget: Thermostaatring 1.2').click();
    await page.rest();
    expect(page.row('climate')!.sub).toBe('Widget: Thermostaatring');
    page.radio('climate', 'Gewone tegel').click();
    await page.rest();
    expect(page.sent).toEqual([{ kind: 'climate', widget: 'ring' }, { kind: 'climate', widget: null }]);
    expect(page.library.change).not.toHaveBeenCalled();
  });

  test('the arrows and Enter go through both parts as through one', async () => {
    const page = await show({ kinds: { climate: ID(1) } });
    await page.open('climate');
    page.radio('climate', 'Ring').focus();
    key(page.radio('climate', 'Ring'), 'ArrowDown');
    await page.rest();
    expect(page.sent).toEqual([{ kind: 'climate', widget: 'ring' }]);
    expect((deepActiveElement() as HTMLElement).getAttribute('aria-label')).toBe('Widget: Thermostaatring 1.2');
    key(page.radio('climate', 'Widget: Thermostaatring 1.2'), 'ArrowUp');
    await page.rest();
    expect(page.sent.at(-1)).toEqual({ kind: 'climate', widget: null });
    key(page.radio('climate', 'Widget: Thermostaatring 1.2'), 'Enter');
    await page.rest();
    expect(page.sent.at(-1)).toEqual({ kind: 'climate', widget: 'ring' });
  });
});

describe('where it cannot be chosen', () => {
  const CASES: [string, Partial<WidgetContext>, string][] = [
    ['away', { ownAtHomeOnly: () => true }, 'Eigen widgets verander je alleen thuis.'],
    ['an app of before', { canDraw: () => false }, 'Werk het appje op je Homey bij om een widget tegels te laten tekenen.'],
    ['Fully Kiosk', { facesHeld: () => true }, 'Op deze tablet tekenen widgets geen tegels, omdat Fully Kiosk ze te veel kan laten doen.'],
    ['the safe page', { safe: () => true }, 'Eigen widgets staan nu uit; de tegel ziet eruit zoals het thema.'],
  ];
  test.each(CASES)('it stands there with the reason: %s', async (_name, more, reason) => {
    const page = await show({ more });
    const list = (await page.open('climate'))!;
    const widget = page.radio('climate', 'Widget: Thermostaatring 1.2');
    expect(widget.getAttribute('aria-disabled')).toBe('true');
    expect(described(list)).toContain(reason);
    widget.click();
    await page.rest();
    expect(page.sent).toEqual([]);
    // the theme still has its choices
    page.radio('climate', 'Ring').click();
    await page.rest();
    expect([page.kinds(), page.sent]).toEqual([{ climate: ID(1) }, []]);
  });

  test('a widget that is on can be taken off where it only does not run, and not where the house cannot be changed', async () => {
    for (const [name, more] of CASES) {
      const page = await show({ more, faces: { climate: 'ring' } });
      await page.open('climate');
      expect([name, page.on('climate')]).toEqual([name, ['Widget: Thermostaatring 1.2']]);
      page.radio('climate', 'Gewone tegel').click();
      await page.rest();
      const here = more.facesHeld !== undefined || more.safe !== undefined;
      expect([name, page.sent.length, page.kinds()]).toEqual([name, here ? 1 : 0, here ? { climate: false } : undefined]);
    }
  });
});
