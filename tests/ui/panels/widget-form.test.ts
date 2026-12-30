// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest';
import { createTranslate, t } from '../../../src/i18n';
import type { MhWidgetForm } from '../../../src/ui/panels/widget-form';
import '../../../src/ui/panels/widget-form';
import { WIDGET_PERMISSIONS } from '../../../src/widgets/permissions';
import { TEMPLATE_KINDS } from '../../../src/templates/types';
import type { SettingType } from '../../../src/widgets/settings';
import { MAX_SETTINGS, parseWidgetFile, settingTypes, type WidgetFile } from '../../../src/widgets/widget-file';
import { addSetting, fileOf, openWork, parsedWork, setFile, type Work } from '../../../src/widgets/workbench/work';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import { deepAll, deepText } from '../../helpers/deep';
import { key, mount, record } from '../../helpers/mount';

afterEach(() => { document.body.replaceChildren(); });

type Raw = Record<string, unknown>;

const SETTINGS = [
  { id: 'room', type: 'zone', title: { en: 'Room', nl: 'Kamer' } },
  { id: 'lamps', type: 'class', title: { en: 'Lamps', nl: 'Lampen' }, kind: 'lights', zone: 'room' },
  { id: 'lamp', type: 'device', title: { en: 'Lamp', nl: 'Leeslamp' } },
];
const raw = (over: Raw = {}): Raw => ({
  format: 'expressive-home-widget', version: 2, id: 'room-card', name: { en: 'Room card', nl: 'Kamerkaart' }, description: { en: 'A room' }, icon: null, widgetVersion: '2.0.0',
  permissions: ['devices'], sizes: { cols: [1, 4], rows: [1, 3], panel: true, full: false }, settings: SETTINGS, html: '<p></p>', css: '', js: '', texts: {}, ...over,
});
const work = (over: Raw = {}): Work => {
  const parsed = parseWidgetFile(raw(over));
  if (!parsed.ok) throw new Error(parsed.field);
  return openWork(parsed.widget as WidgetFile, 'house');
};
const first = (over: Raw = {}): Work => work({ version: 1, sizes: ['wide'], settings: [{ id: 'lamp', type: 'device', title: 'Lamp' }], permissions: undefined, ...over });
/** The file as it was written, right or not. */
const written = (over: Raw = {}): Work => setFile(work(), JSON.stringify(raw(over)));

/** The form, with every part of it by the name a screen reader gives it. */
async function show(from: Work, props: Partial<MhWidgetForm> = {}) {
  const element = await mount<MhWidgetForm>('mh-widget-form', { work: from, ...props });
  const root = element.shadowRoot!;
  const rest = async (): Promise<void> => { for (let i = 0; i < 6; i += 1) await element.updateComplete; };
  await rest();
  const nameOf = (one: HTMLElement): string => {
    const around = one.getRootNode() as ShadowRoot;
    return one.getAttribute('aria-label') ?? around.querySelector('label')?.textContent ?? (one.textContent!.trim() || around.host.textContent!.trim());
  };
  const all = (): { name: string; control: HTMLElement }[] => deepAll(root, 'input, textarea, select, button, [role="switch"], [role="radiogroup"]').map((control) => ({ name: nameOf(control), control }));
  const named = (name: string): HTMLElement => {
    const found = all().find((one) => one.name === name)?.control;
    if (!found) throw new Error(`no ${name} among ${all().map((one) => one.name).join(', ')}`);
    return found;
  };
  const seen = record<{ work: Work }>(element, 'work');
  return {
    element, root, rest, all, named, seen, names: () => all().map(({ name }) => name), has: (name: string) => all().some((one) => one.name === name),
    /** What the last change made of the file. */
    file: (): Raw => JSON.parse(fileOf(seen.at(-1)?.work ?? from)) as Raw,
    settings: (): Raw[] => (JSON.parse(fileOf(seen.at(-1)?.work ?? from)) as { settings: Raw[] }).settings,
    fieldOf: (name: string) => (named(name).getRootNode() as ShadowRoot).host as HTMLElement & { state: string; help: string },
    value: (name: string) => (named(name) as HTMLInputElement).value,
    type: async (name: string, text: string) => {
      const field = named(name) as HTMLInputElement;
      field.focus();
      field.value = text;
      field.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      await rest();
    },
    leave: async (name: string) => { named(name).dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true })); await rest(); },
    press: async (name: string) => { named(name).click(); await rest(); },
    choose: async (name: string, id: string) => {
      const control = named(name);
      if (control instanceof HTMLSelectElement) {
        control.value = id;
        control.dispatchEvent(new Event('change', { bubbles: true }));
      } else control.querySelector<HTMLElement>(`[data-id="${id}"]`)!.click();
      await rest();
    },
    options: (name: string) => [...(named(name) as HTMLSelectElement).options].map((option) => [option.value, option.textContent!.trim()]),
    ticks: () => [...root.querySelectorAll('[role="checkbox"]')].map((one) => [one.textContent!.trim(), one.getAttribute('aria-checked') === 'true'] as const),
    cards: () => [...root.querySelectorAll('[data-setting] h4')].map((one) => one.textContent!.trim()),
    status: () => [...root.querySelectorAll('[role="status"] p')].map((one) => one.textContent!.trim()).join(' '),
    menu: () => deepAll(root, '[role="menuitem"]'),
    focused: () => nameOf(deepActiveElement() as HTMLElement),
  };
}

const RIGHTS = WIDGET_PERMISSIONS.map((one) => t(`workbench.form.right.${one}`));

// ----- about the widget -----

describe('what is said of the widget itself', () => {
  test('its names, what it is, its id and its version stand there and can be changed, each change as one new piece of work', async () => {
    const from = work();
    const { value, type, seen, file } = await show(from);
    const FIELDS = [
      ['Naam in het Nederlands', 'Kamerkaart', 'Kamer', () => (file()['name'] as Raw)['nl']], ['Naam in het Engels', 'Room card', 'Room', () => (file()['name'] as Raw)['en']],
      ['Uitleg in het Nederlands', '', 'Een kamer', () => (file()['description'] as Raw)['nl']], ['Uitleg in het Engels', 'A room', 'One room', () => (file()['description'] as Raw)['en']],
      ['Kenmerk', 'room-card', 'room-2', () => file()['id']], ['Versie', '2.0.1', '3.0.0', () => file()['widgetVersion']],
    ] as const;
    for (const [index, [name, was, now, read]] of FIELDS.entries()) {
      expect([name, value(name)]).toEqual([name, was]);
      await type(name, now);
      expect([name, read(), value(name), seen.length]).toEqual([name, now, now, index + 1]);
    }
    // what was given is as it was
    expect(from).toEqual({ ...work(), key: from.key });
    expect(seen.at(-1)!.work).toMatchObject({ key: from.key, from: 'house', broken: null });
  });

  test('a text in one language leaves the other one alone, and an empty one goes', async () => {
    const { type, value, file } = await show(written({ name: 'Plain', description: 7 }));
    expect([value('Naam in het Nederlands'), value('Naam in het Engels'), value('Uitleg in het Engels')]).toEqual(['', 'Plain', '']);
    await type('Naam in het Nederlands', 'Gewoon ');
    // what is typed stays as it is, also a space at the end
    expect([file()['name'], value('Naam in het Nederlands')]).toEqual([{ en: 'Plain', nl: 'Gewoon ' }, 'Gewoon ']);
    await type('Naam in het Engels', '');
    expect(file()['name']).toEqual({ nl: 'Gewoon ' });
  });

  test('what is wrong is marked in its own field, and nothing longer than a file keeps can be typed', async () => {
    const { type, fieldOf, element, named } = await show(work());
    expect(fieldOf('Kenmerk')).toMatchObject({ state: 'idle', help: t('workbench.form.idHelp') });
    await type('Kenmerk', 'Room Card');
    expect(fieldOf('Kenmerk')).toMatchObject({ state: 'error', help: t('workbench.form.idHelp') });
    await type('Kenmerk', 'room-card');
    await type('Versie', 'versie 2');
    expect(fieldOf('Versie')).toMatchObject({ state: 'error', help: 'Er klopt iets niet bij Versie.' });
    await type('Versie', '');
    expect(fieldOf('Versie').state).toBe('idle');
    await type('Naam in het Nederlands', '');
    await type('Naam in het Engels', '');
    expect(['Naam in het Nederlands', 'Naam in het Engels'].map((name) => fieldOf(name).state)).toEqual(['error', 'error']);

    const most = (name: string): number => (named(name) as HTMLInputElement).maxLength;
    const long = (length: number): string => 'a'.repeat(length);
    const [name, about] = [most('Naam in het Engels'), most('Uitleg in het Engels')];
    const kept = parseWidgetFile(raw({ name: long(name + 1), description: long(about + 1), id: long(most('Kenmerk')), widgetVersion: long(most('Versie')) }));
    expect(kept.ok && [kept.widget.name.en, kept.widget.description.en, kept.widget.widgetVersion]).toEqual([long(name), long(about), long(most('Versie'))]);
    expect(parseWidgetFile(raw({ id: long(most('Kenmerk') + 1) })).ok).toBe(false);
    expect(element.shadowRoot!.querySelector('[style]')).toBeNull();
  });

  test('its sizes are a least and a most that never pass each other, and whether it can be a panel or the whole screen', async () => {
    const { choose, press, named, file, seen } = await show(work());
    const chosen = (name: string): string | undefined => named(name).querySelector<HTMLElement>('[aria-checked="true"]')?.dataset['id'];
    const NAMES = ['Breedte van', 'Breedte tot', 'Hoogte van', 'Hoogte tot'];
    expect(NAMES.map(chosen)).toEqual(['1', '4', '1', '3']);
    expect(NAMES.map((name) => named(name).querySelectorAll('[role="radio"]').length)).toEqual([4, 4, 3, 3]);
    await choose('Breedte tot', '2');
    await choose('Breedte van', '3');
    expect(file()['sizes']).toEqual({ cols: [3, 3], rows: [1, 3], panel: true, full: false });
    await choose('Hoogte van', '2');
    await choose('Hoogte tot', '1');
    expect([file()['sizes'], NAMES.map(chosen)]).toEqual([{ cols: [3, 3], rows: [1, 1], panel: true, full: false }, ['3', '3', '1', '1']]);
    expect([named('Ook als paneel').getAttribute('aria-checked'), named('Ook op het hele scherm').getAttribute('aria-checked')]).toEqual(['true', 'false']);
    await press('Ook als paneel');
    await press('Ook op het hele scherm');
    expect([file()['sizes'], seen.length]).toEqual([{ cols: [3, 3], rows: [1, 1], panel: false, full: true }, 6]);
  });

  test('what it is has room for more than one line', async () => {
    const { named } = await show(work());
    expect(['Uitleg in het Nederlands', 'Uitleg in het Engels', 'Naam in het Engels'].map((name) => named(name).tagName)).toEqual(['TEXTAREA', 'TEXTAREA', 'INPUT']);
  });

  test('sizes that are left out or wrong in the file are those it gets', async () => {
    const { named, choose, file } = await show(written({ sizes: { cols: [2, 9], later: 1 } }));
    expect(['Breedte van', 'Breedte tot'].map((name) => named(name).querySelector<HTMLElement>('[aria-checked="true"]')?.dataset['id'])).toEqual(['1', '4']);
    await choose('Breedte van', '2');
    expect(file()['sizes']).toEqual({ cols: [2, 4], rows: [1, 3], panel: false, full: false, later: 1 });
  });
});

// ----- what it may do -----

describe('what the widget wants', () => {
  test('is a tick for everything there is to ask, in the order of the dashboard', async () => {
    const { ticks, root } = await show(work({ permissions: ['devices', 'weather'] }));
    expect(ticks()).toEqual(WIDGET_PERMISSIONS.map((one, index) => [RIGHTS[index], one === 'devices' || one === 'weather']));
    const group = root.querySelector('[role="checkbox"]')!.closest('[role="group"]')!;
    expect(root.querySelector(`#${group.getAttribute('aria-labelledby')}`)!.textContent).toBe('Wat hij wil');
  });

  test('takes what it needs along, and lets go of what is of no use without it', async () => {
    const { press, file, seen, ticks } = await show(work({ permissions: [], settings: [] }));
    await press(t('workbench.form.right.control'));
    expect([file()['permissions'], seen.length]).toEqual([['devices', 'control'], 1]);
    await press(t('workbench.form.right.weather'));
    await press(t('workbench.form.right.devices'));
    expect(file()['permissions']).toEqual(['weather']);
    expect(ticks().filter(([, on]) => on).map(([name]) => name)).toEqual(['Het weer']);
  });

  test('says itself what cannot go together, as the file then only says that something is wrong', async () => {
    const { press, status } = await show(work({ permissions: ['devices', 'storage'], settings: [] }));
    expect(status()).toBe('');
    await press(t('workbench.form.right.storage-away'));
    expect(status()).toBe('');
    await press(t('workbench.form.right.control'));
    expect(status()).toBe(t('workbench.form.awayNot'));
    await press(t('workbench.form.right.control'));
    await press(t('workbench.form.right.flows'));
    expect(status()).toBe(t('workbench.form.awayNot'));
    await press(t('workbench.form.right.flows'));
    expect(status()).toBe('');
  });

  test('says which settings ask for what is not ticked', async () => {
    const { press, status } = await show(work({ settings: [...SETTINGS, { id: 'go', type: 'flow', title: 'Go' }], permissions: ['devices', 'flows'] }));
    await press(t('workbench.form.right.devices'));
    expect(status()).toBe('Nodig voor Kamer, Lampen en Leeslamp: Apparaten lezen die de gebruiker kiest.');
    await press(t('workbench.form.right.flows'));
    expect(status()).toBe('Nodig voor Kamer, Lampen en Leeslamp: Apparaten lezen die de gebruiker kiest. Nodig voor Go: Flows starten die de gebruiker kiest.');
    await press(t('workbench.form.right.devices'));
    await press(t('workbench.form.right.flows'));
    expect(status()).toBe('');
  });
});

// ----- what its user chooses -----

/** A widget with one setting of each of these kinds, each right as it is. */
const withKinds = (types: readonly SettingType[]): Work => types.reduce((made, type) => addSetting(made, type), written({ settings: [], permissions: [] }));
/** Every kind there is, in as many widgets as they need: one has no room for them all. */
const KINDS = [settingTypes(2).slice(0, MAX_SETTINGS), settingTypes(2).slice(MAX_SETTINGS)] as const;

describe('what the user of the widget chooses', () => {
  test('is a card for every setting, with its kind, its name in the code and its title in two languages', async () => {
    const { cards, value, type, choose, settings, seen } = await show(work());
    expect(cards()).toEqual(['Kamer', 'Lampen', 'Leeslamp']);
    expect(['Soort · Lampen', 'Kenmerk in de code · Lampen', 'Titel in het Nederlands · Lampen', 'Titel in het Engels · Lampen'].map(value)).toEqual(['class', 'lamps', 'Lampen', 'Lamps']);
    await type('Titel in het Nederlands · Lampen', 'Alle lampen');
    expect(cards()).toEqual(['Kamer', 'Alle lampen', 'Leeslamp']);
    await type('Titel in het Engels · Alle lampen', 'All lamps');
    await choose('Soort · Kamer', 'text');
    expect([settings()[0], settings()[1]!['title'], seen.length]).toEqual([{ id: 'room', type: 'text', title: { en: 'Room', nl: 'Kamer' } }, { nl: 'Alle lampen', en: 'All lamps' }, 3]);
  });

  test('every kind has only what goes with it', async () => {
    const EVERY = ['Soort', 'Kenmerk in de code', 'Titel in het Nederlands', 'Titel in het Engels'];
    const MORE: Partial<Record<SettingType, string[]>> = {
      text: ['Begint met'], textarea: ['Begint met'], number: ['Kleinste', 'Grootste', 'Begint met'], checkbox: ['Begint met'], dropdown: ['Keuzes', 'Begint met'],
      devices: ['Alleen deze soort', 'Hooguit hoeveel'], capability: ['Hoort bij'], class: ['Alleen deze soort', 'Hoort bij'], asset: ['Bestand'],
    };
    for (const types of KINDS) {
      const { root } = await show(withKinds(types));
      const shown = [...root.querySelectorAll('[data-setting]')].map((card) => [
        (card.querySelector('select') as HTMLSelectElement).value, [...card.querySelectorAll('.name')].map((name) => name.textContent!.trim()),
      ]);
      expect(shown).toEqual(types.map((type) => [type, [...EVERY, ...(MORE[type] ?? [])]]));
    }
  });

  test('a number has a least, a most and one it begins with; what is no number yet waits until it is', async () => {
    const { type, leave, value, fieldOf, settings, seen } = await show(work({ settings: [{ id: 'limit', type: 'number', title: 'Limit', min: 0.5 }] }));
    expect(value('Kleinste · Limit')).toBe('0,5');
    await type('Kleinste · Limit', '-');
    expect([value('Kleinste · Limit'), fieldOf('Kleinste · Limit').state, fieldOf('Kleinste · Limit').help, seen.length]).toEqual(['-', 'error', t('panel.invalidNumber'), 0]);
    await type('Kleinste · Limit', '-2,50');
    expect([value('Kleinste · Limit'), settings()[0], fieldOf('Kleinste · Limit').state]).toEqual(['-2,50', { id: 'limit', type: 'number', title: { en: 'Limit' }, min: -2.5 }, 'idle']);
    await leave('Kleinste · Limit');
    expect(value('Kleinste · Limit')).toBe('-2,5');
    await type('Grootste · Limit', '40');
    await type('Begint met · Limit', '20');
    await type('Kleinste · Limit', '');
    expect(settings()[0]).toEqual({ id: 'limit', type: 'number', title: { en: 'Limit' }, max: 40, default: 20 });
  });

  test('a choice has its choices as lines, that stay as they are typed, and one of them to begin with', async () => {
    const { type, leave, value, options, choose, settings, fieldOf } = await show(work({ settings: [{ id: 'form', type: 'dropdown', title: 'Form', values: [{ id: 'small', title: { en: 'Small', nl: 'Klein' } }, { id: 'tall', title: { en: 'Tall' } }] }] }));
    expect(value('Keuzes · Form')).toBe('small = Klein\ntall = Tall');
    await type('Keuzes · Form', 'small = Kleine\ntall = Tall\n\nwide');
    expect(value('Keuzes · Form')).toBe('small = Kleine\ntall = Tall\n\nwide');
    expect(settings()[0]!['values']).toEqual([{ id: 'small', title: { en: 'Small', nl: 'Kleine' } }, { id: 'tall', title: { en: 'Tall' } }, { id: 'wide', title: { nl: 'wide' } }]);
    await leave('Keuzes · Form');
    expect(value('Keuzes · Form')).toBe('small = Kleine\ntall = Tall\nwide = wide');
    expect(options('Begint met · Form')).toEqual([['', 'Geen'], ['small', 'Kleine'], ['tall', 'Tall'], ['wide', 'wide']]);
    await choose('Begint met · Form', 'tall');
    expect(settings()[0]!['default']).toBe('tall');
    await choose('Begint met · Form', '');
    expect(settings()[0]).not.toHaveProperty('default');
    await type('Keuzes · Form', '');
    expect([settings()[0]!['values'], fieldOf('Keuzes · Form').state]).toEqual([[], 'error']);
  });

  describe('the title of a choice in the other language', () => {
    const MODES = [{ id: 'on', title: { en: 'On', nl: 'Aan' } }, { id: 'off', title: { en: 'Off', nl: 'Uit' } }];
    const modes = () => show(work({ settings: [{ id: 'mode', type: 'dropdown', title: 'Mode', values: MODES }] }));
    /** Types a text at a place, letter by letter, or takes away what is there with as many times Backspace. */
    const typeAt = async ({ type, value }: Awaited<ReturnType<typeof show>>, at: number, text: string, off = 0): Promise<void> => {
      const write = async (from: number, to: number, put: string): Promise<void> => { const was = value('Keuzes · Mode'); await type('Keuzes · Mode', was.slice(0, from) + put + was.slice(to)); };
      for (let gone = 0; gone < off; gone += 1) await write(at - gone - 1, at - gone, '');
      for (const [index, sign] of [...text].entries()) await write(at - off + index, at - off + index, sign);
    };

    test('stays while a line is typed before it', async () => {
      const shown = await modes();
      await typeAt(shown, 0, 'auto = Vanzelf\n');
      expect(shown.settings()[0]!['values']).toEqual([{ id: 'auto', title: { nl: 'Vanzelf' } }, ...MODES]);
    });

    test('stays when a line is cut and put elsewhere, also when somebody looked at something else in between', async () => {
      const shown = await modes();
      const { type, leave, settings } = shown;
      await type('Keuzes · Mode', 'off = Uit');
      await type('Keuzes · Mode', 'off = Uit\non = Aan');
      expect(settings()[0]!['values']).toEqual([MODES[1], MODES[0]]);
      await type('Keuzes · Mode', 'on = Aan');
      await leave('Keuzes · Mode');
      await type('Keuzes · Mode', 'on = Aan\noff = Uit');
      expect(settings()[0]!['values']).toEqual(MODES);
    });

    test('stays when its name in the code is put right, or its title, or first the one and then the other', async () => {
      const shown = await modes();
      const { settings } = shown;
      const values = (): unknown => (settings()[0]!['values'] as unknown[])[0];
      await typeAt(shown, 2, 'lit', 2);
      expect(values()).toEqual({ id: 'lit', title: { en: 'On', nl: 'Aan' } });
      await typeAt(shown, 9, 'Brandt', 3);
      expect(values()).toEqual({ id: 'lit', title: { en: 'On', nl: 'Brandt' } });
      await typeAt(shown, 3, 'bright', 3);
      expect(settings()[0]!['values']).toEqual([{ id: 'bright', title: { en: 'On', nl: 'Brandt' } }, MODES[1]]);
    });

    test('does not come back in another widget, or in another setting that takes its place', async () => {
      const shown = await modes();
      const { element, rest, type, settings, press } = shown;
      await type('Keuzes · Mode', 'on = Aan');
      element.work = work({ settings: [{ id: 'mode', type: 'dropdown', title: 'Mode', values: [{ id: 'on', title: { nl: 'Aan' } }] }, { id: 'more', type: 'dropdown', title: 'More', values: [{ id: 'on', title: { nl: 'Aan' } }] }] });
      await rest();
      await type('Keuzes · Mode', 'on = Aan\noff = Uit');
      expect(settings()[0]!['values']).toEqual([{ id: 'on', title: { nl: 'Aan' } }, { id: 'off', title: { nl: 'Uit' } }]);
      await press('Mode weghalen');
      await type('Keuzes · More', 'one = Uit\ntwo = Aan');
      expect(settings()[0]!['values']).toEqual([{ id: 'one', title: { nl: 'Uit' } }, { id: 'two', title: { nl: 'Aan' } }]);
    });
  });

  test('a text and a switch begin with something as well', async () => {
    const { type, press, settings, named } = await show(work({ settings: [{ id: 'a', type: 'text', title: 'A' }, { id: 'b', type: 'textarea', title: 'B', default: 'x' }, { id: 'c', type: 'checkbox', title: 'C' }] }));
    expect([named('Begint met · A').tagName, named('Begint met · B').tagName]).toEqual(['INPUT', 'TEXTAREA']);
    await type('Begint met · A', 'Hallo');
    await type('Begint met · B', '');
    await press('Begint met · C');
    expect(settings().map((one) => one['default'])).toEqual(['Hallo', undefined, true]);
    const most = (named('Begint met · A') as HTMLInputElement).maxLength;
    const kept = parseWidgetFile(raw({ settings: [{ id: 'a', type: 'text', title: 'A', default: 'a'.repeat(most + 1) }] }));
    expect(kept.ok && kept.widget.settings[0]!.default).toBe('a'.repeat(most));
  });

  test('devices have a most and can be of one kind; a kind of device can keep to a room', async () => {
    const { press, named, settings, options, choose } = await show(work({ settings: [...SETTINGS, { id: 'some', type: 'devices', title: 'Some', max: 2 }] }));
    await press('Hooguit hoeveel · Some lager');
    expect([settings()[3]!['max'], named('Hooguit hoeveel · Some lager').getAttribute('aria-disabled')]).toEqual([1, 'true']);
    await press('Hooguit hoeveel · Some hoger');
    expect(settings()[3]!['max']).toBe(2);
    expect(options('Alleen deze soort · Some').slice(0, 3)).toEqual([['', 'Alles'], ['lights', 'lampen'], ['switches', 'stekkers en schakelaars']]);
    await choose('Alleen deze soort · Some', 'lights');
    await choose('Alleen deze soort · Lampen', '');
    expect(options('Hoort bij · Lampen')).toEqual([['', 'Alles'], ['room', 'Kamer']]);
    await choose('Hoort bij · Lampen', '');
    expect([settings()[3]!['kind'], settings()[1]]).toEqual(['lights', { id: 'lamps', type: 'class', title: { en: 'Lamps', nl: 'Lampen' } }]);
  });

  test('a value of a device belongs to one that stands before it, and what it names stays readable when that is not there', async () => {
    const value = (device: string) => ({ id: 'value', type: 'capability', title: 'Value', device });
    const { options, choose, settings, named, root } = await show(written({ settings: [SETTINGS[2], { id: 'other', type: 'device', title: 'Other' }, value('gone'), { id: 'late', type: 'device', title: 'Late' }] }));
    expect(options('Hoort bij · Value')).toEqual([['lamp', 'Leeslamp'], ['other', 'Other'], ['gone', 'gone']]);
    expect([named('Hoort bij · Value').getAttribute('aria-invalid'), root.querySelector(`#${named('Hoort bij · Value').getAttribute('aria-describedby')}`)?.textContent?.trim()]).toEqual(['true', t('workbench.form.above')]);
    await choose('Hoort bij · Value', 'other');
    expect([settings()[2]!['device'], named('Hoort bij · Value').getAttribute('aria-invalid')]).toEqual(['other', 'false']);
  });

  test('a file is a photo, a font or an icon', async () => {
    const { choose, settings, named } = await show(work({ permissions: ['assets'], settings: [{ id: 'pic', type: 'asset', title: 'Pic' }] }));
    expect([...named('Bestand · Pic').querySelectorAll('[role="radio"]')].map((one) => one.getAttribute('aria-label'))).toEqual(['Foto', 'Lettertype', 'Pictogram']);
    await choose('Bestand · Pic', 'font');
    expect(settings()[0]!['file']).toBe('font');
  });

  test('a store keeps its name, and there is one at most', async () => {
    const { named, options, choose, settings, seen } = await show(work({ permissions: ['devices', 'storage'], settings: [...SETTINGS, { id: 'store', type: 'store', title: 'Notes' }] }));
    expect((named('Kenmerk in de code · Notes') as HTMLInputElement).disabled).toBe(true);
    const store = [...(named('Soort · Kamer') as HTMLSelectElement).options].find((option) => option.value === 'store')!;
    expect([store.disabled, options('Soort · Kamer').length, seen.length]).toEqual([true, settingTypes(2).length, 0]);
    await choose('Soort · Notes', 'text');
    expect([settings()[3], (named('Kenmerk in de code · Notes') as HTMLInputElement).disabled]).toEqual([{ id: 'store', type: 'text', title: { en: 'Notes' } }, false]);
  });

  test('with another name in the code, what belongs to it goes along, also while it is typed past the name of another', async () => {
    const settings = [
      { id: 'room', type: 'zone', title: 'Room' }, { id: 'room2', type: 'zone', title: 'Second' }, { id: 'one', type: 'class', title: 'One', zone: 'room' }, { id: 'two', type: 'class', title: 'Two', zone: 'room2' },
      { id: 'lamp', type: 'device', title: 'Lamp' }, { id: 'value', type: 'capability', title: 'Value', device: 'lamp' },
    ];
    const { type, leave, settings: now, seen } = await show(work({ settings }));
    const refs = (): unknown[] => [now()[2]!['zone'], now()[3]!['zone'], now()[5]!['device']];
    await type('Kenmerk in de code · Second', 'room');
    await type('Kenmerk in de code · Second', 'roomy');
    expect([refs(), seen.length]).toEqual([['room', 'roomy', 'lamp'], 2]);
    await leave('Kenmerk in de code · Second');
    await type('Kenmerk in de code · Lamp', '');
    await type('Kenmerk in de code · Lamp', 'light');
    expect(refs()).toEqual(['room', 'roomy', 'light']);
    expect(parsedWork(seen.at(-1)!.work).ok).toBe(true);
  });

  test('a name in the code that cannot be is marked where it is', async () => {
    const { type, fieldOf } = await show(work());
    await type('Kenmerk in de code · Lampen', 'room');
    expect(['Kamer', 'Lampen', 'Leeslamp'].map((name) => fieldOf(`Kenmerk in de code · ${name}`).state)).toEqual(['idle', 'error', 'idle']);
    await type('Kenmerk in de code · Lampen', 'lamps');
    await type('Titel in het Nederlands · Kamer', '');
    await type('Titel in het Engels · Room', '');
    // without a title it goes by its name in the code
    expect([fieldOf('Titel in het Engels · room').state, fieldOf('Titel in het Nederlands · room').help]).toEqual(['error', 'Er klopt iets niet bij Titel in het Nederlands.']);
  });

  test('a setting goes up and down with the focus on it, as far as there is a place', async () => {
    const { press, cards, named, focused, seen } = await show(work());
    const off = (name: string): boolean => (named(name) as HTMLButtonElement).disabled;
    expect([off('Kamer omhoog'), off('Kamer omlaag'), off('Leeslamp omhoog'), off('Leeslamp omlaag')]).toEqual([true, false, false, true]);
    await press('Kamer omlaag');
    expect([cards(), focused()]).toEqual([['Lampen', 'Kamer', 'Leeslamp'], 'Kamer omlaag']);
    await press('Kamer omlaag');
    // there is nothing under it any more: the button beside it is next
    expect([cards(), focused(), seen.length]).toEqual([['Lampen', 'Leeslamp', 'Kamer'], 'Kamer omhoog', 2]);
    await press('Kamer omhoog');
    expect([cards(), focused()]).toEqual([['Lampen', 'Kamer', 'Leeslamp'], 'Kamer omhoog']);
  });

  test('a setting that is taken out leaves the focus on the next one, and at the end on what adds one', async () => {
    const { press, cards, focused, root } = await show(work());
    await press('Lampen weghalen');
    expect([cards(), focused()]).toEqual([['Kamer', 'Leeslamp'], 'Leeslamp weghalen']);
    await press('Leeslamp weghalen');
    expect(focused()).toBe('Kamer weghalen');
    await press('Kamer weghalen');
    expect([cards(), focused(), deepText(root).includes('Nog geen instellingen.')]).toEqual([[], 'Instelling toevoegen', true]);
  });

  test('what was typed in one setting never shows in another that takes its place', async () => {
    const numbers = ['A', 'B'].map((title) => ({ id: title.toLowerCase(), type: 'number', title }));
    const { type, press, value } = await show(work({ settings: numbers }));
    await type('Kleinste · A', '1-');
    await press('A weghalen');
    expect(value('Kleinste · B')).toBe('');
  });
});

// ----- adding one -----

describe('adding a setting', () => {
  test('gives every kind an own widget can have and no other, and goes to the title of the new one', async () => {
    const { press, menu, rest, settings, focused, seen, cards } = await show(work());
    await press('Instelling toevoegen');
    expect(menu().map((one) => one.textContent!.trim())).toEqual(settingTypes(2).map((type) => t(`workbench.type.${type as 'text'}`)));
    menu().find((one) => one.textContent!.trim() === 'Keuze')!.click();
    await rest();
    expect([settings().length, settings()[3]!['type'], seen.length, menu().length]).toEqual([4, 'dropdown', 1, 0]);
    expect([focused(), cards().at(-1)]).toEqual(['Titel in het Nederlands · Dropdown', 'Dropdown']);
    expect(parsedWork(seen.at(-1)!.work).ok).toBe(true);
  });

  test('Escape closes the list and goes back to the button, and nobody around it hears of it', async () => {
    const { press, menu, rest, focused, seen } = await show(work());
    const heard = record(document.body, 'keydown');
    await press('Instelling toevoegen');
    key(menu()[0]!, 'Escape');
    await rest();
    expect([menu().length, focused(), heard.length, seen.length]).toEqual([0, 'Instelling toevoegen', 0, 0]);
  });

  test('a widget of the first version has only the kinds it can have, and one with a store cannot get another', async () => {
    const one = await show(first());
    await one.press('Instelling toevoegen');
    expect(one.menu().map((item) => item.textContent!.trim())).toEqual(settingTypes(1).map((type) => t(`workbench.type.${type as 'text'}`)));
    document.body.replaceChildren();
    const { press, menu } = await show(work({ permissions: ['storage'], settings: [{ id: 'store', type: 'store', title: 'Notes' }] }));
    await press('Instelling toevoegen');
    expect(menu().filter((item) => item.getAttribute('aria-disabled') === 'true').map((item) => item.textContent!.trim())).toEqual(['Opslag']);
  });

  test('stops when there are as many as a file has room for, and says so', async () => {
    const settings = Array.from({ length: MAX_SETTINGS }, (_, index) => ({ id: `text${index}`, type: 'text', title: `T${index}` }));
    const { named, press, root } = await show(work({ settings }));
    expect([(named('Instelling toevoegen') as HTMLButtonElement).disabled, deepText(root).includes('Hooguit 12 instellingen.')]).toEqual([true, true]);
    await press('T3 weghalen');
    expect([(named('Instelling toevoegen') as HTMLButtonElement).disabled, deepText(root).includes('Hooguit 12 instellingen.')]).toEqual([false, false]);
  });
});

// ----- a first version, a file that cannot be read, and only reading -----

test('a widget of the first version says what that is and can become the second, that has rights and sizes', async () => {
  const { root, has, press, file, seen, ticks, focused } = await show(first());
  expect([deepText(root).includes(t('workbench.form.format1')), ticks(), has('Breedte van'), has('Naam in het Engels'), has('Soort · Lamp')]).toEqual([true, [], false, true, true]);
  await press('Omzetten naar formaat 2');
  expect([file()['version'], file()['permissions'], seen.length]).toEqual([2, ['devices', 'control'], 1]);
  expect([deepText(root).includes(t('workbench.form.format1')), has('Breedte van'), ticks().length]).toEqual([false, true, WIDGET_PERMISSIONS.length]);
  // the button is gone, and what came in its place is next
  expect((deepActiveElement() as HTMLElement).closest('[role="radiogroup"]')?.getAttribute('aria-label')).toBe('Breedte van');
  expect(focused()).not.toBe('');
});

test('of a file that cannot be read there is no form, and it comes back with the file', async () => {
  const { element, root, all, has, rest } = await show(setFile(work(), '{ "id": '));
  expect([all(), deepText(root).trim()]).toEqual([[], t('workbench.form.broken')]);
  element.work = work();
  await rest();
  expect(has('Kenmerk')).toBe(true);
});

test('what comes from outside takes the place of what was typed', async () => {
  const { element, type, value, rest } = await show(work({ settings: [{ id: 'limit', type: 'number', title: 'Limit' }] }));
  await type('Kleinste · Limit', '1-');
  element.work = work({ settings: [{ id: 'limit', type: 'number', title: 'Limit', min: 7 }] });
  await rest();
  expect(value('Kleinste · Limit')).toBe('7');
});

test('to read only, everything stands there and nothing can be changed', async () => {
  const from = work({ permissions: ['devices', 'assets'], settings: [
    ...SETTINGS, { id: 'form', type: 'dropdown', title: 'Form', values: [{ id: 'small', title: 'Small' }], default: 'small' }, { id: 'limit', type: 'number', title: 'Limit', min: 0.5, max: 4 },
    { id: 'some', type: 'devices', title: 'Some', max: 3, kind: 'media' }, { id: 'on', type: 'checkbox', title: 'On', default: true }, { id: 'pic', type: 'asset', title: 'Pic', file: 'icon' },
  ] });
  const { root, all, seen, ticks, cards } = await show(from, { readonly: true });
  expect(all().map(({ name, control }) => [name, control.getAttribute('aria-disabled')])).toEqual(RIGHTS.map((name) => [name, 'true']));
  for (const { control } of all()) control.click();
  expect([seen, ticks().filter(([, on]) => on).length]).toEqual([[], 2]);
  expect(cards()).toEqual(['Kamer', 'Lampen', 'Leeslamp', 'Form', 'Limit', 'Some', 'On', 'Pic']);
  const read = [...root.querySelectorAll('.read')].map((one) => [...one.children].map((part) => part.textContent!.trim()).join(': '));
  expect(read).toEqual(expect.arrayContaining([
    'Naam in het Nederlands: Kamerkaart', 'Uitleg in het Nederlands: Geen', 'Kenmerk: room-card', 'Versie: 2.0.1', 'Breedte van: 1', 'Breedte tot: 4', 'Hoogte tot: 3', 'Ook als paneel: Aan', 'Ook op het hele scherm: Uit',
    'Soort: Soort apparaten', 'Kenmerk in de code: lamps', 'Alleen deze soort: lampen', 'Hoort bij: Kamer', 'Keuzes: small = Small', 'Begint met: Small', 'Kleinste: 0,5', 'Grootste: 4', 'Hooguit hoeveel: 3', 'Alleen deze soort: speakers en tv’s', 'Begint met: Aan', 'Bestand: Pictogram',
  ]));
});

test('a widget of the first version cannot become the second while it is only read', async () => {
  const { root, has } = await show(first(), { readonly: true });
  expect([deepText(root).includes(t('workbench.form.format1')), has('Omzetten naar formaat 2')]).toEqual([true, false]);
});

test('somebody can be led to one of the settings, also where it is only to be read', async () => {
  for (const readonly of [false, true]) {
    const { element } = await show(withKinds(['device', 'store']), { readonly });
    const at = (): (string | null | undefined)[] => {
      const active = deepActiveElement();
      const own = active?.closest('[data-setting]') ? active : (active?.getRootNode() as ShadowRoot).host;
      return [own?.closest('[data-setting]')?.getAttribute('data-setting'), own?.localName];
    };
    await element.goTo(1);
    expect(at()).toEqual(['1', readonly ? 'h4' : 'mh-text-field']);
    await element.goTo(0);
    expect(at()).toEqual(['0', readonly ? 'h4' : 'mh-text-field']);
    // one that is not there leaves it where it is
    await element.goTo(7);
    expect(at()[0]).toBe('0');
    element.remove();
  }
});

test('every field has a name of its own, that says which setting it belongs to, in both languages', async () => {
  const english: string[] = [];
  for (const types of KINDS) {
    const { names, element, rest } = await show(withKinds(types));
    const check = (): void => {
      const all = names();
      expect(all.filter((name) => name === '')).toEqual([]);
      expect(all.filter((name, index) => all.indexOf(name) !== index)).toEqual([]);
    };
    check();
    element.t = createTranslate('en');
    await rest();
    check();
    english.push(...names());
  }
  expect(english).toEqual(expect.arrayContaining(['Kind · Dropdown', 'Choices · Dropdown', 'Name in English', 'Move Dropdown up', 'Remove Asset']));
});

test('everything can be reached with the keyboard', async () => {
  const { all, named, press, root } = await show(work());
  const reachable = (one: HTMLElement): boolean => (one.getAttribute('role') === 'radiogroup' ? one.querySelector('[tabindex="0"]') !== null : one.tabIndex >= 0 || (one as HTMLButtonElement).disabled);
  expect(all().filter(({ control }) => !reachable(control)).map(({ name }) => name)).toEqual([]);
  key(named('Ook als paneel'), 'Enter');
  key(named('Breedte van').querySelector('[tabindex="0"]')!, 'ArrowRight');
  await press(t('workbench.form.right.zones'));
  expect(root.querySelectorAll('.check[aria-checked="true"]').length).toBe(2);
});

describe('the kinds of tiles it draws', () => {
  const kindOf = (kind: string): string => t(`css.kind.${kind}` as 'css.kind.light');
  const right = (one: string): string => t(`workbench.form.right.${one}` as 'workbench.form.right.devices');
  const isOff = (control: HTMLElement): boolean => control.getAttribute('aria-disabled') === 'true' || (control as HTMLButtonElement).disabled;

  /** With the kinds unfolded. */
  async function open(from: Work, props: Partial<MhWidgetForm> = {}) {
    const s = await show(from, props);
    s.root.querySelector('mh-fold-row.draws')!.dispatchEvent(new CustomEvent('toggle', { detail: { open: true } }));
    await s.rest();
    return s;
  }

  test('each of them can be chosen, and then what it cannot have is off, with the reason', async () => {
    const s = await open(work());
    expect(s.root.querySelector('mh-fold-row.draws')).toMatchObject({ heading: t('workbench.draws'), sub: t('template.option.none') });
    for (const kind of TEMPLATE_KINDS) expect(s.has(kindOf(kind)), kind).toBe(true);
    expect(s.root.textContent).not.toContain(t('workbench.drawsWhy'));
    s.named(kindOf('climate')).click();
    await s.rest();
    expect(s.file()).toMatchObject({ draws: { kinds: ['climate'] }, permissions: [], settings: [] });
    expect(s.named(kindOf('climate')).getAttribute('aria-checked')).toBe('true');
    expect(s.root.textContent).toContain(t('workbench.drawsWhy'));
    for (const one of WIDGET_PERMISSIONS) expect(isOff(s.named(right(one))), one).toBe(true);
    expect([s.named(t('workbench.form.full')), s.named(t('workbench.form.add'))].map(isOff)).toEqual([true, true]);
    const told = s.seen.length;
    s.named(right('devices')).click();
    await s.rest();
    expect(s.seen.length).toBe(told);
  });

  test('without a kind everything is there again', async () => {
    const s = await open(work());
    const before = s.file();
    s.named(kindOf('climate')).click();
    await s.rest();
    s.named(kindOf('climate')).click();
    await s.rest();
    expect(s.file()).toEqual(before);
    expect(isOff(s.named(right('devices')))).toBe(false);
  });

  test('what a file has all the same can be taken away, and nothing can be put in its place', async () => {
    const s = await open(written({ draws: { kinds: ['climate'] } }));
    expect([isOff(s.named(right('devices'))), isOff(s.named(right('storage')))]).toEqual([false, true]);
    s.named(right('devices')).click();
    await s.rest();
    expect(s.file()['permissions']).toEqual([]);
  });

  test('who only reads can choose none, and a file of version 1 has no such choice', async () => {
    const s = await open(work({ permissions: [], settings: [], draws: { kinds: ['climate'] } }), { readonly: true });
    s.named(kindOf('light')).click();
    await s.rest();
    expect(s.seen).toEqual([]);
    expect((await show(first())).root.querySelector('mh-fold-row.draws')).toBeNull();
  });
});
