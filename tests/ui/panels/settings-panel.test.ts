// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest';
import '../../../src/ui/panels/settings-panel';
import type { MhSettingsPanel } from '../../../src/ui/panels/settings-panel';
import type { DashboardStatus } from '../../../src/ui/app/context';
import { createNoFiles } from '../../../src/files/source';
import type { RoomPhoto } from '../../../src/layout/types';
import type { MhFileThumb } from '../../../src/ui/parts/file-thumb';
import type { MhFoldRow } from '../../../src/ui/parts/fold-row';
import { fakeFiles, filesContext } from '../../helpers/files';
import { STORE } from '../../helpers/lists';
import { inside, key, mount, record, settle } from '../../helpers/mount';
import { roomPhoto } from '../../helpers/photos';
import { structure } from '../../helpers/structure';
import { createTranslate } from '../../../src/i18n';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import { defaultWall } from '../../../src/wall/settings';
import type { StoreClient, StoreInfo, StoreManage } from '../../../src/widgets/stores';

afterEach(() => { document.body.replaceChildren(); });

const status: DashboardStatus = { route: 'local', canControl: true, canStartFlows: true, demo: false };
const open = (props: Record<string, unknown> = {}) => mount<MhSettingsPanel>('mh-settings-panel', { open: true, status, missing: [], softwareVersion: '13.5.5', appVersion: '0.0.0', ...props });
const text = (panel: MhSettingsPanel) => panel.shadowRoot!.textContent ?? '';
const buttons = (panel: MhSettingsPanel) => [...panel.shadowRoot!.querySelectorAll('mh-button')] as HTMLElement[];
const press = (button: HTMLElement) => button.shadowRoot!.querySelector('button')!.click();

test('the settings show the route and what the key may do', async () => {
  const panel = await open({ missing: ['startFlows'] });
  expect(text(panel)).toContain('Lokaal verbonden');
  expect(text(panel)).toContain('Thuis rechtstreeks, onderweg via de Homey-cloud.');
  const rights = [...panel.shadowRoot!.querySelectorAll('.results li')];
  expect(rights.map((r) => r.querySelector('b')!.textContent)).toEqual(['Apparaten bekijken', 'Apparaten bedienen', 'Flows starten']);
  expect(rights.map((r) => r.classList.contains('missing'))).toEqual([false, false, true]);
  expect(rights[2]!.textContent).toContain('Ontbreekt. Flow-knoppen blijven uitgeschakeld.');
});

test('the route label follows the cloud and a lost connection', async () => {
  const panel = await open({ status: { ...status, route: 'cloud' } });
  expect(text(panel)).toContain('Via de cloud verbonden');
  panel.status = { ...status, route: null };
  await settle(panel);
  expect(text(panel)).toContain('Geen verbinding');
});

test('disconnecting asks first', async () => {
  const panel = await open();
  const disconnects = record(panel, 'disconnect');
  const dialog = inside(panel, 'mh-dialog') as HTMLElement & { open: boolean; heading: string };
  expect(dialog.open).toBe(false);
  press(buttons(panel).find((b) => b.textContent?.includes('Verbinding verbreken'))!);
  await settle(panel);
  expect(dialog.open).toBe(true);
  expect(dialog.heading).toBe('Verbinding verbreken?');
  const [cancel, ok] = [...dialog.querySelectorAll('mh-button')] as HTMLElement[];
  press(cancel!);
  await settle(panel);
  expect(dialog.open).toBe(false);
  expect(disconnects).toHaveLength(0);
  press(buttons(panel).find((b) => b.textContent?.includes('Verbinding verbreken'))!);
  await settle(panel);
  press(ok!);
  await settle(panel);
  expect(disconnects).toHaveLength(1);
  expect(dialog.open).toBe(false);
});

test('the demo has its own settings', async () => {
  const panel = await open({ status: { ...status, demo: true }, softwareVersion: null });
  expect(text(panel)).toContain('Voorbeeld-Homey');
  const leaves = record(panel, 'leave-demo');
  press(buttons(panel).find((b) => b.textContent?.includes('Verbinden met je eigen Homey'))!);
  expect(leaves).toHaveLength(1);
  expect(buttons(panel).some((b) => b.textContent?.includes('Verbinding verbreken'))).toBe(false);
  expect(panel.shadowRoot!.querySelector('.results')).toBeNull();
});

test('the versions are shown when known', async () => {
  const known = await open();
  expect(text(known)).toContain('13.5.5');
  expect(text(known)).toContain('Versie dashboard');
  document.body.replaceChildren();
  const unknown = await open({ softwareVersion: null });
  expect(text(unknown)).not.toContain('Homey-software');
  expect(text(unknown)).toContain('Versie dashboard');
});

const languageGroup = (panel: MhSettingsPanel) => [...panel.shadowRoot!.querySelectorAll('mh-choice-group')].find((g) => g.getAttribute('label') === 'Taal' || g.getAttribute('label') === 'Language') as HTMLElement & { options: { id: string; label: string }[]; value: string };

test('the settings offer the language: automatic, Dutch and English, each name in its own language', async () => {
  const panel = await open({ language: null });
  const group = languageGroup(panel);
  expect(group.options.map((o) => [o.id, o.label])).toEqual([['auto', 'Automatisch'], ['nl', 'Nederlands'], ['en', 'English']]);
  expect(group.value).toBe('auto');
  expect(text(panel)).toContain('Automatisch volgt de taal van je browser.');
  const chosen = record<{ choice: string | null }>(panel, 'language');
  group.dispatchEvent(new CustomEvent('change', { detail: { value: 'en' }, bubbles: true, composed: true }));
  group.dispatchEvent(new CustomEvent('change', { detail: { value: 'auto' }, bubbles: true, composed: true }));
  expect(chosen).toEqual([{ choice: 'en' }, { choice: null }]);
});

test('in English the settings speak English, and the language names stay as they are', async () => {
  const panel = await open({ language: 'en', t: createTranslate('en') });
  const group = languageGroup(panel);
  expect(group.getAttribute('label')).toBe('Language');
  expect(group.options.map((o) => o.label)).toEqual(['Automatic', 'Nederlands', 'English']);
  expect(group.value).toBe('en');
  expect((inside(panel, 'mh-sheet') as HTMLElement & { heading: string }).heading).toBe('Settings');
  expect(text(panel)).toContain('Automatic follows the language of your browser.');
});

test('each language name carries its own language, so it is read out right on a page in the other language', async () => {
  const panel = await open({ language: null, t: createTranslate('en') });
  const group = languageGroup(panel);
  await (group as unknown as { updateComplete: Promise<unknown> }).updateComplete;
  const radio = (id: string) => group.shadowRoot!.querySelector(`[role="radio"][data-id="${id}"]`)!;
  expect(radio('nl').getAttribute('lang')).toBe('nl');
  expect(radio('en').getAttribute('lang')).toBe('en');
  expect(radio('auto').hasAttribute('lang')).toBe(false);
});

// ----- the layout -----

const layoutGroup = (panel: MhSettingsPanel) => [...panel.shadowRoot!.querySelectorAll('section')].find((s) => s.querySelector('h3')?.textContent === 'Indeling')!;
const rowButton = (panel: MhSettingsPanel, text: string) => [...layoutGroup(panel).querySelectorAll('mh-button')].find((b) => b.textContent!.trim() === text) as HTMLElement & { disabled: boolean };

test('the layout group has export, import and reset; reset is disabled while automatic', async () => {
  const panel = await open({ overviewAutomatic: true });
  const titles = [...panel.shadowRoot!.querySelectorAll('h3')].map((h) => h.textContent);
  expect(titles.indexOf('Indeling')).toBe(titles.indexOf('Taal') + 1);
  const shown = layoutGroup(panel).textContent!.replace(/\s+/g, ' ');
  expect(shown).toContain('Indeling bewaren als bestand');
  expect(shown).toContain('Je dashboards, secties, tegels en kleuren, als reservekopie of om mee te nemen. Je sleutel zit er niet in.');
  expect(shown).toContain('Vervangt je huidige dashboards door die uit een bestand.');
  expect(shown).toContain('Het Overzicht is nu automatisch: de app deelt het zelf in.');
  expect(rowButton(panel, 'Terugzetten').disabled).toBe(true);
  const exports = record(panel, 'export');
  const resets = record(panel, 'reset');
  press(rowButton(panel, 'Bewaren'));
  press(rowButton(panel, 'Terugzetten'));
  expect([exports.length, resets.length]).toEqual([1, 0]);
  panel.overviewAutomatic = false;
  await settle(panel);
  expect(layoutGroup(panel).textContent).toContain('De app deelt het Overzicht weer zelf in. Je andere dashboards blijven.');
  press(rowButton(panel, 'Terugzetten'));
  expect(resets).toHaveLength(1);
});

describe('the floor plans in the file of the layout', () => {
  const plansSwitch = (panel: MhSettingsPanel) => layoutGroup(panel).querySelector<HTMLElement & { checked: boolean }>('mh-switch[label="Met plattegronden"]');
  const turn = async (panel: MhSettingsPanel, checked: boolean) => {
    plansSwitch(panel)!.dispatchEvent(new CustomEvent('change', { detail: { checked }, bubbles: true, composed: true }));
    await settle(panel);
  };

  test('are not spoken of in a house without one, nor before the app knows of them', async () => {
    const as = await open();
    const exports = record(as, 'export');
    press(rowButton(as, 'Bewaren'));
    for (const plans of [false, undefined]) {
      const panel = await open({ plans });
      expect([plansSwitch(panel), layoutGroup(panel).textContent]).toEqual([null, layoutGroup(as).textContent]);
    }
    expect(exports).toEqual([null]);
  });

  test('go along unless somebody turns that off, and it says what that shows', async () => {
    const panel = await open({ plans: true });
    const [exports, changes] = [record(panel, 'export'), record(panel, 'change')];
    expect(plansSwitch(panel)!.checked).toBe(true);
    const rows = [...layoutGroup(panel).querySelectorAll('.row')];
    expect(rows.indexOf(plansSwitch(panel)!.closest('.row')!)).toBe(rows.indexOf(rowButton(panel, 'Bewaren').closest('.row')!) + 1);
    expect(plansSwitch(panel)!.closest('.row')!.textContent).toContain('Wie dit bestand krijgt, ziet de indeling van je huis.');
    press(rowButton(panel, 'Bewaren'));
    await turn(panel, false);
    expect(plansSwitch(panel)!.checked).toBe(false);
    press(rowButton(panel, 'Bewaren'));
    expect([exports, changes]).toEqual([[{ plans: true }, { plans: false }], []]);
  });

  test('go along again the next time the settings open', async () => {
    const panel = await open({ plans: true });
    await turn(panel, false);
    panel.open = false;
    await settle(panel);
    panel.open = true;
    await settle(panel);
    expect(plansSwitch(panel)!.checked).toBe(true);
  });

  test('can also be left out by who may only look at the layout', async () => {
    expect(plansSwitch(await open({ plans: true, status: { ...status, canArrange: false } }))).not.toBeNull();
  });
});

test('Inladen opens the file chooser and reports the file', async () => {
  const panel = await open();
  const input = inside<HTMLInputElement>(panel, 'input[type="file"]');
  expect(input.getAttribute('accept')).toContain('.json');
  const clicks = vi.spyOn(input, 'click').mockImplementation(() => {});
  press(rowButton(panel, 'Inladen'));
  expect(clicks).toHaveBeenCalledTimes(1);
  const imports = record<{ name: string; text: string }>(panel, 'import');
  const choose = async (file: File) => {
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
    await vi.waitFor(() => { if (imports.length === 0) throw new Error('still reading'); });
  };
  await choose(new File(['{"a":1}'], 'indeling.json', { type: 'application/json' }));
  expect(imports.splice(0)).toEqual([{ name: 'indeling.json', text: '{"a":1}' }]);
  // a file that is far too big to be a layout is not read at all
  const big = new File(['x'], 'groot.json');
  Object.defineProperty(big, 'size', { value: 50_000_000 });
  await choose(big);
  expect(imports).toEqual([{ name: 'groot.json', text: '' }]);
  // choosing nothing reports nothing
  Object.defineProperty(input, 'files', { value: [], configurable: true });
  input.dispatchEvent(new Event('change'));
  expect(imports).toHaveLength(1);
});

test('the disconnect help says the layout is kept', async () => {
  const panel = await open();
  expect(text(panel)).toContain('Wist de sleutel uit deze browser. Je thema en je indeling blijven bewaard.');
  expect(text(panel)).not.toContain('Je thema blijft bewaard');
});

test('the layout group is there with the example hub too, in both languages', async () => {
  const panel = await open({ status: { ...status, demo: true }, t: createTranslate('en') });
  expect(text(panel)).toContain('Save the layout as a file');
});

const BOARDS = [{ id: 'overview', name: 'Overzicht' }, { id: 'd-1', name: 'Buiten' }];
const startList = (panel: MhSettingsPanel) => [...panel.shadowRoot!.querySelectorAll('mh-radio-list')].find((l) => l.getAttribute('label') === 'Dit apparaat begint met') as (HTMLElement & { options: { id: string; label: string }[]; value: string }) | undefined;

test('with more than one dashboard this device can be told which to start with', async () => {
  const panel = await open({ boards: BOARDS, startBoard: null });
  expect([startList(panel)!.options.map((o) => o.label), startList(panel)!.value]).toEqual([['Overzicht', 'Buiten'], 'overview']);
  expect(text(panel)).toContain('Alleen op dit apparaat.');
  const chosen = record<{ id: string }>(panel, 'start-board');
  startList(panel)!.dispatchEvent(new CustomEvent('change', { detail: { value: 'd-1' }, bubbles: true, composed: true }));
  expect(chosen).toEqual([{ id: 'd-1' }]);
  panel.startBoard = 'd-1';
  await settle(panel);
  expect(startList(panel)!.value).toBe('d-1');
  panel.startBoard = 'd-gone';
  await settle(panel);
  expect(startList(panel)!.value).toBe('overview');
});

test('without a choice of its own this device begins with the first dashboard in the bar', async () => {
  const boards = [{ id: 'd-pop', name: 'Pop-ups', hidden: true as const }, ...BOARDS];
  const panel = await open({ boards, startBoard: null });
  expect([startList(panel)!.options.map((o) => o.label), startList(panel)!.value]).toEqual([['Pop-ups', 'Overzicht', 'Buiten'], 'overview']);
  // it can still be chosen
  panel.startBoard = 'd-pop';
  await settle(panel);
  expect(startList(panel)!.value).toBe('d-pop');
});

test('with one dashboard, or on the example hub, there is nothing to choose', async () => {
  expect(startList(await open({ boards: BOARDS.slice(0, 1), startBoard: null }))).toBeUndefined();
  expect(startList(await open({ boards: BOARDS, startBoard: null, status: { ...status, demo: true } }))).toBeUndefined();
});

// ----- the wall tablet -----

const wallRow = (panel: MhSettingsPanel) => buttons(panel).find((b) => b.textContent?.trim() === 'Instellen');

test.each([
  [defaultWall(), 'Geen rustbeeld'], [{ ...defaultWall(), on: true }, 'Rustbeeld na 2 minuten'], [{ ...defaultWall(), on: true, after: 1 as const }, 'Rustbeeld na 1 minuut'],
])('this device can be made a wall tablet, and says what it is now: %#', async (wall, summary) => {
  const panel = await open({ wall });
  expect([text(panel).includes('Dit apparaat'), text(panel).includes('Wandtablet'), text(panel).includes(summary)]).toEqual([true, true, true]);
  const opened = record(panel, 'open-wall');
  wallRow(panel)!.click();
  expect(opened).toHaveLength(1);
});

test('also on the example hub, and with only the right to use; not on a phone', async () => {
  expect(wallRow(await open({ wall: defaultWall(), status: { ...status, demo: true } }))).toBeDefined();
  expect(wallRow(await open({ wall: defaultWall(), status: { ...status, served: true, canArrange: false } }))).toBeDefined();
  const phone = await open({ wall: defaultWall(), phone: true });
  expect([wallRow(phone), text(phone).includes('Wandtablet')]).toEqual([undefined, false]);
});

// ----- swiping between dashboards, on a phone -----

/** The rows under "Dit apparaat"; null: that heading is not there. */
const deviceRows = (panel: MhSettingsPanel) => {
  const heading = [...panel.shadowRoot!.querySelectorAll('h3')].find((h) => h.textContent === 'Dit apparaat');
  const name = (row: Element) => [...row.querySelector('.label')!.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.textContent).join('');
  return heading ? [...heading.parentElement!.querySelectorAll('.row')].map(name) : null;
};
const swipeSwitch = (panel: MhSettingsPanel) => [...panel.shadowRoot!.querySelectorAll('mh-switch')].find((el) => el.label === 'Vegen tussen dashboards');

test('a phone says whether swiping changes the dashboard, and changes it; it is no wall tablet', async () => {
  const panel = await open({ phone: true, swipe: true });
  expect([deviceRows(panel), wallRow(panel)]).toEqual([['Vegen tussen dashboards', 'Zuinig tekenen'], undefined]);
  expect(text(panel)).toContain('Met je vinger naar links of rechts. Geldt alleen op deze telefoon.');
  const toggle = () => swipeSwitch(panel)!.shadowRoot!.querySelector<HTMLElement>('[role="switch"]')!;
  expect([toggle().getAttribute('aria-label'), toggle().getAttribute('aria-checked')]).toEqual(['Vegen tussen dashboards', 'true']);
  const changed = record<{ on: boolean }>(document.body, 'swipe-change');
  // the switch says it to the panel only
  const plain = record(document.body, 'change');
  toggle().click();
  expect([changed, plain]).toEqual([[{ on: false }], []]);
  panel.swipe = false;
  await settle(panel);
  await settle(swipeSwitch(panel)!);
  expect(toggle().getAttribute('aria-checked')).toBe('false');
  toggle().click();
  expect(changed).toEqual([{ on: false }, { on: true }]);
});

test('where nobody swipes there is nothing about it: only drawing sparingly in a narrow window, and the wall tablet as well in a wide one', async () => {
  expect(deviceRows(await open({ phone: true, swipe: null }))).toEqual(['Zuinig tekenen']);
  expect(deviceRows(await open({ phone: true }))).toEqual(['Zuinig tekenen']);
  expect(deviceRows(await open({ phone: false, swipe: null }))).toEqual(['Wandtablet', 'Zuinig tekenen']);
  expect(deviceRows(await open())).toEqual(['Wandtablet', 'Zuinig tekenen']);
});

test('a phone held sideways has both', async () => {
  const panel = await open({ phone: false, swipe: true });
  expect([deviceRows(panel), wallRow(panel) !== undefined]).toEqual([['Wandtablet', 'Vegen tussen dashboards', 'Zuinig tekenen'], true]);
});

test('also on the example hub, with only the right to use, and in English', async () => {
  expect(deviceRows(await open({ phone: true, swipe: false, status: { ...status, demo: true } }))).toEqual(['Vegen tussen dashboards', 'Zuinig tekenen']);
  expect(deviceRows(await open({ phone: true, swipe: true, status: { ...status, served: true, canArrange: false } }))).toEqual(['Vegen tussen dashboards', 'Zuinig tekenen']);
  const english = await open({ phone: true, swipe: true, t: createTranslate('en') });
  expect(text(english)).toMatch(/This device\s*Swipe between dashboards\s*With your finger, left or right\. Only on this phone\./);
});

// ----- drawing sparingly -----

const calmSwitch = (panel: MhSettingsPanel) => [...panel.shadowRoot!.querySelectorAll('mh-switch')].find((el) => el.label === 'Zuinig tekenen')!;
const SUGGESTED = 'Dit thema is zwaar voor dit apparaat. Zuinig tekenen maakt het soepeler.';

test('every device can draw sparingly, also a phone, the example hub and one that may only use, and says what that is', async () => {
  for (const props of [{}, { phone: true }, { status: { ...status, demo: true } }, { phone: true, status: { ...status, served: true, canArrange: false } }]) {
    const panel = await open({ ...props, calm: { on: false, suggest: false } });
    expect(deviceRows(panel)!.at(-1)).toBe('Zuinig tekenen');
    expect(text(panel)).toContain('Zonder vervaging en doorlopende beweging van een thema');
    expect(text(panel)).not.toContain(SUGGESTED);
  }
  expect(text(await open({ phone: true, t: createTranslate('en') }))).toMatch(/This device\s*Lighter drawing\s*Without the blur and continuous motion of a theme/);
});

test('switching it says so and nothing else, and the switch follows what the app says', async () => {
  const panel = await open({ calm: { on: false, suggest: false } });
  const toggle = () => calmSwitch(panel).shadowRoot!.querySelector<HTMLElement>('[role="switch"]')!;
  const changed = record<{ on: boolean }>(document.body, 'calm');
  const plain = record(document.body, 'change');
  toggle().click();
  expect([changed, plain]).toEqual([[{ on: true }], []]);
  panel.calm = { on: true, suggest: false };
  await settle(panel);
  await settle(calmSwitch(panel));
  expect([toggle().getAttribute('aria-label'), toggle().getAttribute('aria-checked')]).toEqual(['Zuinig tekenen', 'true']);
  toggle().click();
  expect(changed).toEqual([{ on: true }, { on: false }]);
});

test('where the theme is heavy for this device it says so with the switch, and no longer once it does', async () => {
  const panel = await open({ calm: { on: false, suggest: true } });
  const row = calmSwitch(panel).closest('.row')!;
  expect(row.textContent).toContain('Zonder vervaging en doorlopende beweging van een thema');
  expect(row.textContent).toContain(SUGGESTED);
  expect(deviceRows(panel)).toEqual(['Wandtablet', 'Zuinig tekenen']);
  panel.calm = { on: true, suggest: false };
  await settle(panel);
  expect(text(panel)).not.toContain(SUGGESTED);
});

// ----- what kind of screen this is -----

const AUTO = { chosen: null, guess: 'phone', wall: false } as const;
type List = HTMLElement & { options: { id: string; label: string }[]; value: string; label: string };
const screenList = (panel: MhSettingsPanel) => [...panel.shadowRoot!.querySelectorAll('mh-radio-list')].find((el) => (el as unknown as List).label === 'Dit scherm is') as unknown as List | undefined;
const saysKind = (list: List, value: string) => list.dispatchEvent(new CustomEvent('change', { detail: { value }, bubbles: true, composed: true }));

test('what kind of screen this is can be put right, and goes by itself until somebody does', async () => {
  const panel = await open({ screen: AUTO });
  const list = screenList(panel)!;
  expect(list.options.map(({ id, label }) => [id, label])).toEqual([['auto', 'Automatisch (nu: telefoon)'], ['phone', 'Telefoon'], ['tablet', 'Tablet'], ['laptop', 'Laptop']]);
  expect([list.value, list.closest('.row')!.classList.contains('stack')]).toEqual(['auto', true]);
  expect(text(panel)).toContain('“Tonen op” en vegen gaan hierop af.');
  const chosen = record<{ kind: string | null }>(document.body, 'screen-kind');
  const plain = record(document.body, 'change');
  for (const id of ['phone', 'tablet', 'laptop', 'auto']) saysKind(list, id);
  expect([chosen, plain]).toEqual([[{ kind: 'phone' }, { kind: 'tablet' }, { kind: 'laptop' }, { kind: null }], []]);
  panel.screen = { chosen: 'laptop', guess: 'tablet', wall: false };
  await settle(panel);
  expect([list.value, list.options[0]!.label]).toEqual(['laptop', 'Automatisch (nu: tablet)']);
  panel.screen = { chosen: null, guess: 'laptop', wall: false };
  await settle(panel);
  expect([list.value, list.options[0]!.label]).toEqual(['auto', 'Automatisch (nu: laptop)']);
});

test('a wall tablet that is on is one: there is nothing to choose then', async () => {
  const panel = await open({ screen: { chosen: 'phone', guess: 'tablet', wall: true } });
  expect([deviceRows(panel), screenList(panel)]).toEqual([['Wandtablet', 'Dit scherm is', 'Zuinig tekenen'], undefined]);
  expect(text(panel)).toContain('Wandtablet staat aan, dus dit scherm is een wandtablet.');
  expect(text(panel)).not.toContain('gaan hierop af');
});

// ----- living colours -----

const liveSwitch = (panel: MhSettingsPanel) => [...panel.shadowRoot!.querySelectorAll('mh-switch')].find((el) => el.label === 'Levende kleuren op dit apparaat')!;

test('living colours can be put still on this device, and the switch follows what the app says', async () => {
  const panel = await open({ live: true });
  expect(text(panel)).toContain('Uit: een thema dat de lucht of een lamp volgt, houdt hier zijn vaste kleuren.');
  const toggle = () => liveSwitch(panel).shadowRoot!.querySelector<HTMLElement>('[role="switch"]')!;
  expect([toggle().getAttribute('aria-label'), toggle().getAttribute('aria-checked')]).toEqual(['Levende kleuren op dit apparaat', 'true']);
  const changed = record<{ on: boolean }>(document.body, 'live-change');
  const plain = record(document.body, 'change');
  toggle().click();
  expect([changed, plain]).toEqual([[{ on: false }], []]);
  panel.live = false;
  await settle(panel);
  await settle(liveSwitch(panel));
  expect(toggle().getAttribute('aria-checked')).toBe('false');
  toggle().click();
  expect(changed).toEqual([{ on: false }, { on: true }]);
});

test('both are about this device: also on a phone, on the example hub and with only the right to use, each in its place', async () => {
  const both = { screen: AUTO, live: true };
  expect(deviceRows(await open({ ...both, swipe: true }))).toEqual(['Wandtablet', 'Dit scherm is', 'Vegen tussen dashboards', 'Zuinig tekenen', 'Levende kleuren op dit apparaat']);
  const phone = ['Dit scherm is', 'Vegen tussen dashboards', 'Zuinig tekenen', 'Levende kleuren op dit apparaat'];
  for (const told of [status, { ...status, demo: true }, { ...status, served: true, canArrange: false }]) {
    expect(deviceRows(await open({ ...both, phone: true, swipe: true, status: told }))).toEqual(phone);
  }
  const english = await open({ ...both, phone: true, t: createTranslate('en') });
  expect(text(english)).toMatch(/This screen is\s*“Show on” and swiping go by this\.[\s\S]*Living colours on this device\s*Off: a theme that follows the sky or a light/);
});

test('until the app says so nothing is asked about either', async () => {
  const panel = await open();
  expect([deviceRows(panel), panel.screen, panel.live]).toEqual([['Wandtablet', 'Zuinig tekenen'], undefined, undefined]);
  expect(structure(await open({ screen: undefined, live: undefined }))).toBe(structure(panel));
});

// ----- the seasons of this half of the world -----

const southSwitch = (panel: MhSettingsPanel) => [...panel.shadowRoot!.querySelectorAll('mh-switch')].find((el) => el.label === 'Zuidelijk halfrond');

test('the seasons can be those of the southern half of the world, for the whole house', async () => {
  const panel = await open({ south: false });
  expect(text(panel)).toMatch(/Thema\s*Zuidelijk halfrond\s*Draait de seizoenen om, voor het hele huis\. Gaat nooit mee met een thema\./);
  const toggle = () => southSwitch(panel)!.shadowRoot!.querySelector<HTMLElement>('[role="switch"]')!;
  expect([toggle().getAttribute('aria-label'), toggle().getAttribute('aria-checked')]).toEqual(['Zuidelijk halfrond', 'false']);
  const changed = record<{ on: boolean }>(document.body, 'south-change');
  const plain = record(document.body, 'change');
  toggle().click();
  expect([changed, plain]).toEqual([[{ on: true }], []]);
  panel.south = true;
  await settle(panel);
  await settle(southSwitch(panel)!);
  expect(toggle().getAttribute('aria-checked')).toBe('true');
  expect(text(await open({ south: true, t: createTranslate('en') }))).toMatch(/Theme\s*Southern hemisphere/);
});

test('that is not asked where the app cannot keep it, nor of somebody who may only use the dashboard', async () => {
  const plain = await open();
  expect([southSwitch(plain), plain.south]).toEqual([undefined, undefined]);
  expect(structure(await open({ south: undefined }))).toBe(structure(plain));
  const use = { ...status, served: true, canArrange: false };
  expect(structure(await open({ south: true, status: use }))).toBe(structure(await open({ status: use })));
});

// ----- per kind or per room -----

const choices = (panel: MhSettingsPanel) => [...panel.shadowRoot!.querySelectorAll('mh-choice-group')].find((el) => (el as HTMLElement & { label: string }).label === 'Het Overzicht') as (HTMLElement & { value: string; options: { label: string }[]; disabled: boolean }) | undefined;
const roomsSwitch = (panel: MhSettingsPanel) => [...panel.shadowRoot!.querySelectorAll('mh-switch')].find((el) => (el as HTMLElement & { label: string }).label === 'Kamers in de balk') as (HTMLElement & { checked: boolean }) | undefined;

test('the Overzicht can be per kind or per room while it is automatic', async () => {
  const panel = await open({ overviewAutomatic: true, hasRooms: true, grouping: 'type' });
  expect([choices(panel)!.value, choices(panel)!.options.map((o) => o.label), choices(panel)!.disabled]).toEqual(['type', ['Per soort', 'Per kamer'], false]);
  const chosen = record<{ grouping: string }>(panel, 'grouping');
  choices(panel)!.dispatchEvent(new CustomEvent('change', { detail: { value: 'zone' }, bubbles: true, composed: true }));
  expect(chosen).toEqual([{ grouping: 'zone' }]);
});

test('of an Overzicht of the owner nothing can be chosen, and it says why', async () => {
  const panel = await open({ overviewAutomatic: false, hasRooms: true });
  expect([choices(panel)!.disabled, panel.shadowRoot!.textContent!.includes('zolang het Overzicht automatisch is')]).toEqual([true, true]);
});

test('the rooms can be hidden', async () => {
  const panel = await open({ hasRooms: true, roomsShown: true });
  expect(roomsSwitch(panel)!.checked).toBe(true);
  const shown = record<{ shown: boolean }>(panel, 'rooms-shown');
  roomsSwitch(panel)!.dispatchEvent(new CustomEvent('change', { detail: { checked: false }, bubbles: true, composed: true }));
  expect(shown).toEqual([{ shown: false }]);
});

const howRoomsOpen = (panel: MhSettingsPanel) => [...panel.shadowRoot!.querySelectorAll('mh-choice-group')].find((el) => (el as HTMLElement & { label: string }).label === 'Een kamer opent') as (HTMLElement & { value: string; options: { label: string }[] }) | undefined;

test('under the switch for the rooms stands how a room opens: as a page, until a pop-up is chosen', async () => {
  const panel = await open({ hasRooms: true, roomsShown: true });
  const group = howRoomsOpen(panel)!;
  expect([group.value, group.options.map((option) => option.label)]).toEqual(['page', ['Als pagina', 'Als pop-up']]);
  expect(group.closest('.row')!.previousElementSibling).toBe(roomsSwitch(panel)!.closest('.row'));
  expect(group.closest('.row')!.querySelector('.label')!.textContent).toBe('Een kamer opent');
  const chosen = record<{ as: string }>(panel, 'rooms-open');
  const beyond = record(panel, 'change');
  group.dispatchEvent(new CustomEvent('change', { detail: { value: 'popup' }, bubbles: true, composed: true }));
  expect([chosen, beyond]).toEqual([[{ as: 'popup' }], []]);
  panel.roomsOpen = 'popup';
  await settle(panel);
  expect(howRoomsOpen(panel)!.value).toBe('popup');
});

test('how a room opens is not there without the screen with the rooms, nor where nothing can be arranged', async () => {
  for (const props of [{ hasRooms: false }, { hasRooms: true, roomsShown: false }, { hasRooms: true, status: { ...status, served: true, canArrange: false } }]) expect(howRoomsOpen(await open(props))).toBeUndefined();
});

test('without rooms, or without the right to arrange, there is nothing to choose', async () => {
  for (const props of [{ hasRooms: false, overviewAutomatic: true }, { hasRooms: true, overviewAutomatic: true, status: { route: 'local', canControl: true, canStartFlows: true, demo: false, served: true, canArrange: false } }]) {
    const panel = await open(props);
    expect([choices(panel), roomsSwitch(panel)]).toEqual([undefined, undefined]);
  }
});

test('a page with a key shows whether its dashboards are the same as on the hub; a demo and a page of the hub do not', async () => {
  const away = { paired: false, role: null, up: false, mismatch: null };
  const panel = await open({ away });
  expect(panel.shadowRoot!.querySelector('mh-sync-section')).not.toBeNull();
  for (const other of [{ status: { ...status, demo: true }, away }, { status: { ...status, served: true }, away }, { away: null }]) {
    document.body.replaceChildren();
    const hidden = await open(other);
    expect(hidden.shadowRoot!.querySelector('mh-sync-section')).toBeNull();
  }
});

// ----- what widgets keep -----

const DAY = 86_400_000;
const kept = (partial: Partial<StoreInfo> = {}): StoreInfo => ({ id: STORE, widget: 'list', name: 'Boodschappen', bytes: 2048, changed: Date.now() - DAY, boards: 2, away: true, ...partial });

/** The stores of the house: what a page was told of them, and what it asked. */
function house(infos: StoreInfo[] | null) {
  const listeners = new Set<() => void>();
  const state = { infos, reads: 0, asked: [] as StoreManage[], answer: 'ok' as 'ok' | 'refused' | 'unreachable' };
  const tell = (now: StoreInfo[]): void => { state.infos = now; for (const listener of [...listeners]) listener(); };
  const stores: Pick<StoreClient, 'infos' | 'manage'> = {
    infos: { get: () => state.infos, refresh: () => { state.reads += 1; }, listen: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; } },
    manage: async (op) => {
      state.asked.push(op);
      if (state.answer === 'ok' && 'remove' in op) tell((state.infos ?? []).map((info) => (info.id === op.remove ? { ...info, removed: Date.now() } : info)));
      return state.answer;
    },
  };
  return { state, stores, tell, listening: () => listeners.size };
}
const storesIn = (panel: MhSettingsPanel) => panel.shadowRoot!.querySelector('mh-stores-section');
const takeAway = (panel: MhSettingsPanel) => storesIn(panel)!.shadowRoot!.querySelector('mh-button')!;
const question = (panel: MhSettingsPanel) => [...panel.shadowRoot!.querySelectorAll('mh-dialog')].find((dialog) => dialog.open);
const answer = (panel: MhSettingsPanel, words: string) => press([...question(panel)!.querySelectorAll<HTMLElement>('mh-button')].find((button) => button.textContent!.trim() === words)!);
/** Lets a question, its answer and what is drawn after it pass. */
const passed = async (panel: MhSettingsPanel): Promise<void> => {
  for (let i = 0; i < 8; i += 1) {
    await settle(panel);
    const section = storesIn(panel);
    if (section) await settle(section);
  }
};
const homePage = { ...status, served: true };
const pairedAway = { paired: true, role: 'edit', up: true, mismatch: null } as const;

test.each<[string, Record<string, unknown>]>([
  ['a page with a key', {}], ['a page of the hub', { status: homePage }], ['one that may only use', { status: { ...homePage, canArrange: false } }], ['paired from outside', { away: pairedAway }],
  ['the example hub', { status: { ...status, demo: true } }], ['a phone', { phone: true, swipe: true }], ['with rooms', { hasRooms: true, overviewAutomatic: true }], ['in English', { t: createTranslate('en') }],
])('as long as no widget keeps anything the settings are what they were: %s', async (_, props) => {
  const before = structure(await open(props));
  for (const infos of [null, []]) {
    const { stores } = house(infos);
    const panel = await open({ ...props, stores });
    await passed(panel);
    expect(structure(panel)).toBe(before);
  }
});

test('what widgets keep stands between the layout and this device', async () => {
  const panel = await open({ stores: house([kept()]).stores });
  const sections = [...inside(panel, 'mh-sheet').children].map((part) => part.querySelector('h3')?.textContent ?? part.localName);
  const at = sections.indexOf('mh-stores-section');
  expect(sections.slice(at - 1, at + 2)).toEqual(['Indeling', 'mh-stores-section', 'Dit apparaat']);
  expect(storesIn(panel)!.shadowRoot!.textContent).toContain('Boodschappen');
});

test('it is read when the settings open, and while they are open; not before, and not after', async () => {
  const { state, stores, tell, listening } = house(null);
  const panel = await open({ open: false, stores });
  expect([state.reads, listening()]).toEqual([0, 0]);
  panel.open = true;
  await settle(panel);
  expect([state.reads, listening(), storesIn(panel)]).toEqual([1, 1, null]);
  tell([kept()]);
  await settle(panel);
  expect(storesIn(panel)!.infos).toEqual([kept()].map((info) => ({ ...info, changed: storesIn(panel)!.infos[0]!.changed })));
  tell([]);
  await settle(panel);
  expect(storesIn(panel)).toBeNull();
  panel.open = false;
  await settle(panel);
  expect([state.reads, listening()]).toEqual([1, 0]);
  panel.open = true;
  await settle(panel);
  expect([state.reads, listening()]).toEqual([2, 1]);
  panel.remove();
  expect(listening()).toBe(0);
});

test.each<[string, Record<string, unknown>, boolean, 'home' | 'away' | 'here']>([
  ['at home, on a device that may edit', { status: homePage }, true, 'home'], ['at home, on one that may only use', { status: { ...homePage, canArrange: false } }, false, 'home'],
  ['paired from outside, also with the right to edit', { away: pairedAway }, false, 'away'], ['a page with only a key', { away: { ...pairedAway, paired: false } }, true, 'here'], ['the example hub', { status: { ...status, demo: true } }, true, 'here'],
])('a store can be taken away at home by who may edit, and always where it is only in this browser: %s', async (_, props, may, where) => {
  const panel = await open({ ...props, stores: house([kept()]).stores });
  await passed(panel);
  expect([storesIn(panel)!.may, storesIn(panel)!.where]).toEqual([may, where]);
  expect(storesIn(panel)!.shadowRoot!.querySelectorAll('mh-button')).toHaveLength(may ? 1 : 0);
});

test('taking one away asks first, and the question says where it stands', async () => {
  const { state, stores } = house([kept()]);
  const panel = await open({ status: homePage, stores });
  await passed(panel);
  const opener = takeAway(panel).shadowRoot!.querySelector('button')!;
  opener.focus();
  opener.click();
  await passed(panel);
  const words = () => question(panel)!.textContent!.replace(/\s+/g, ' ');
  expect([question(panel)!.heading, panel.confirming]).toEqual(['Boodschappen weghalen?', true]);
  expect(words()).toContain('Op 2 dashboards. Wat erin staat, verdwijnt op alle apparaten. Zeven dagen lang kun je hem hier terugzetten.');
  answer(panel, 'Annuleren');
  await passed(panel);
  expect([question(panel), panel.confirming, state.asked, deepActiveElement()]).toEqual([undefined, false, [], opener]);

  opener.click();
  await passed(panel);
  answer(panel, 'Weghalen');
  await passed(panel);
  expect([question(panel), panel.confirming, state.asked]).toEqual([undefined, false, [{ remove: STORE }]]);
  const button = takeAway(panel);
  expect([button.textContent!.trim(), deepActiveElement()]).toEqual(['Terugzetten', button.shadowRoot!.querySelector('button')]);
});

test('of what is only in this browser it says that it goes from this device', async () => {
  const panel = await open({ stores: house([kept({ boards: 0 })]).stores });
  await passed(panel);
  press(takeAway(panel));
  await passed(panel);
  expect(question(panel)!.textContent!.replace(/\s+/g, ' ')).toContain('Niet in gebruik. Wat erin staat, verdwijnt van dit apparaat. Zeven dagen lang kun je hem hier terugzetten.');
});

test('the question goes with Escape, with the settings themselves, and with what it is about; then nothing happened', async () => {
  const { state, stores, tell } = house([kept()]);
  const panel = await open({ status: homePage, stores });
  const asking = async (): Promise<void> => {
    await passed(panel);
    press(takeAway(panel));
    await passed(panel);
    expect(question(panel)).toBeDefined();
  };
  const closed = record(panel, 'close');
  await asking();
  key(question(panel)!, 'Escape');
  await passed(panel);
  expect([question(panel), panel.confirming, closed.length]).toEqual([undefined, false, 0]);

  await asking();
  panel.open = false;
  await passed(panel);
  expect([question(panel), panel.confirming]).toEqual([undefined, false]);
  panel.open = true;

  await asking();
  tell([]);
  await passed(panel);
  expect([question(panel), panel.confirming, state.asked]).toEqual([undefined, false, []]);
});

test('disconnecting still asks its own question', async () => {
  const panel = await open({ stores: house([kept()]).stores });
  await passed(panel);
  press(buttons(panel).find((b) => b.textContent?.includes('Verbinding verbreken'))!);
  await passed(panel);
  expect(question(panel)!.heading).toBe('Verbinding verbreken?');
});

describe('the photos of the rooms', () => {
  const FILES = [{ name: 'eettafel' }, { name: 'zolder' }];
  const ROOMS = [{ id: 'z-1', name: 'Woonkamer', card: true }, { id: 'z-2', name: 'Keuken', card: true }];
  const photos = (more: Record<string, RoomPhoto> = {}) => ({ 'z-1': roomPhoto('eettafel'), ...more });
  const shown = (props: Record<string, unknown> = {}) => open({ hasRooms: true, roomsShown: true, rooms: ROOMS, roomPhotos: photos(), files: filesContext(fakeFiles(FILES)), ...props });
  const row = (panel: MhSettingsPanel) => panel.shadowRoot!.querySelector<MhFoldRow>('mh-fold-row.room-photos');
  const lines = (panel: MhSettingsPanel) => [...row(panel)!.querySelectorAll<HTMLElement>('.room')];
  const said = (element: Element) => element.textContent!.replace(/\s+/g, ' ').trim();
  const thumbs = (element: Element) => [...element.querySelectorAll<MhFileThumb>('mh-file-thumb')].map((thumb) => thumb.info.name);

  test('the row stands under how a room opens, says what it is for, and is folded until somebody opens it', async () => {
    const panel = await shown();
    expect(row(panel)!.previousElementSibling).toBe(howRoomsOpen(panel)!.closest('.row'));
    expect([row(panel)!.heading, row(panel)!.sub, row(panel)!.open]).toEqual(['Foto’s van kamers', 'Op de kaart van een kamer, en achter haar pagina.', false]);
    expect(row(panel)!.named).toBe(true);
  });

  test('it is not there without the screen with the rooms, without files, for who may only use the house, or before the rooms are known', async () => {
    for (const props of [{ roomsShown: false }, { hasRooms: false }, { files: undefined }, { files: filesContext(createNoFiles()) }, { status: { ...status, served: true, canArrange: false } }, { rooms: null }]) {
      expect(row(await shown(props))).toBeNull();
    }
  });

  test('every room is there with its photo or without one, and tells which one was chosen', async () => {
    const panel = await shown();
    expect(lines(panel).map(said)).toEqual(['Woonkamer eettafel', 'Keuken Geen foto']);
    expect(lines(panel).map(thumbs)).toEqual([['eettafel'], []]);
    const chosen = record(panel, 'room-photo');
    for (const line of lines(panel)) line.click();
    expect(chosen).toEqual([{ roomId: 'z-1' }, { roomId: 'z-2' }]);
  });

  test('a photo the house does not have is named, and a name of before is that of now', async () => {
    const panel = await shown({ roomPhotos: { 'z-1': roomPhoto('weg'), 'z-2': roomPhoto('tafel-oud') }, files: filesContext(fakeFiles([{ name: 'eettafel', aliases: ['tafel-oud'] }])) });
    expect([lines(panel).map(said), lines(panel).map(thumbs)]).toEqual([['Woonkamer weg', 'Keuken eettafel'], [[], ['eettafel']]]);
  });

  test('that of a room that is gone, or has no card, is at the bottom, where it can only be taken away', async () => {
    const panel = await shown({ rooms: [...ROOMS, { id: 'z-3', name: 'Zolder', card: false }], roomPhotos: photos({ 'z-3': roomPhoto('zolder'), 'z-9': roomPhoto('zolder') }) });
    const gone = () => [...row(panel)!.querySelectorAll<HTMLElement>('.gone')];
    expect([lines(panel).length, gone().map((line) => line.querySelector('.label')!.textContent!.replace(/\s+/g, ' ').trim())]).toEqual([2, ['Zolder zolder', 'Een kamer die er niet meer is zolder']]);
    expect(gone().flatMap(thumbs)).toEqual(['zolder', 'zolder']);
    const taken = record(panel, 'room-photo-remove');
    const away = (line: HTMLElement) => line.querySelector<HTMLElement & { label: string }>('mh-button')!;
    expect([away(gone()[1]!).textContent!.trim(), away(gone()[1]!).label]).toEqual(['Weghalen', 'Weghalen: Een kamer die er niet meer is, zolder']);
    away(gone()[1]!).click();
    expect(taken).toEqual([{ roomId: 'z-9' }]);
    // its button goes with it: the focus goes on to what is left
    panel.roomPhotos = photos({ 'z-3': roomPhoto('zolder') });
    await settle(panel);
    expect(deepActiveElement()?.getRootNode()).toBe(away(gone()[0]!).shadowRoot);
    away(gone()[0]!).click();
    panel.roomPhotos = photos();
    await settle(panel);
    expect(gone()).toEqual([]);
    expect(deepActiveElement()?.localName).toBe('summary');
  });
});

test('where own widgets can only be read there is a way to them, and elsewhere there is none', async () => {
  const panel = await open({ readsWidgets: true });
  const asked = record(panel, 'open-own-widgets');
  const way = () => buttons(panel).find((b) => b.textContent?.includes('Code bekijken'));
  expect(text(panel)).toContain('Eigen widgets');
  press(way()!);
  expect(asked).toHaveLength(1);
  panel.readsWidgets = false;
  await settle(panel);
  expect([way(), text(panel).includes('Eigen widgets')]).toEqual([undefined, false]);
});
