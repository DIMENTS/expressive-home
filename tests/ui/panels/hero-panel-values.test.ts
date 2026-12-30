// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { pickHero } from '../../../src/dashboard/hero';
import { createTranslate } from '../../../src/i18n';
import { boardFromDashboard } from '../../../src/layout/board';
import type { HeroChoice } from '../../../src/layout/types';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import type { MhSheet } from '../../../src/ui/parts/sheet';
import { MhHeroPanel } from '../../../src/ui/panels/hero-panel';
import type { MhValueTextField } from '../../../src/ui/panels/value-text-field';
import { camper } from '../../helpers/camper';
import { deep, deepAll } from '../../helpers/deep';
import { key, mount, record } from '../../helpers/mount';
import { buttonIn, pickDevice, words } from '../../helpers/text-house';

beforeEach(() => { vi.useFakeTimers({ now: new Date(2026, 10, 24, 19, 8), toFake: ['setTimeout', 'clearTimeout', 'Date'] }); });
afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); });

const ref = (deviceId: string, capabilityId: string) => ({ deviceId, capabilityId });
const TANK: HeroChoice = { main: ref('device-4', 'tank_level'), line: ref('device-4', 'measure_content_volume'), stats: [ref('device-13', 'measure_temperature')], name: null };
type Place = 'heroName' | 'heroLine';

/** The panel, with a page around it that stores what it says, unless `stores` is false. */
async function panel(choice: HeroChoice | null, { stores = true, lang = 'nl' as 'nl' | 'en' } = {}) {
  const fake = camper();
  const element = await mount<MhHeroPanel>('mh-hero-panel', {
    ctx: { ...fake.ctx, t: createTranslate(lang) }, choice, automatic: pickHero(fake.snapshot, 'nl'), board: boardFromDashboard(fake.dashboard, 'overview'), boardName: 'Overzicht',
  });
  const drawn = async (): Promise<void> => { for (let i = 0; i < 12; i += 1) { await element.updateComplete; await Promise.resolve(); } };
  const sets = record<{ hero: HeroChoice | null; typing?: boolean | string }>(element, 'set-hero');
  if (stores) element.addEventListener('set-hero', (e) => { element.choice = (e as CustomEvent<{ hero: HeroChoice | null }>).detail.hero; });
  const closes = record(element, 'close');
  element.open = true;
  await drawn();
  const field = (place: Place) => element.shadowRoot!.querySelector<MhValueTextField>(`mh-value-text-field[place="${place}"]`);
  const area = (place: Place) => deep(field(place)!, 'textarea') as HTMLTextAreaElement;
  return {
    ...fake, element, sets, closes, field, area, drawn,
    sheet: () => deep(element, 'mh-sheet') as MhSheet,
    type: async (place: Place, text: string) => {
      area(place).focus();
      area(place).value = text;
      area(place).setSelectionRange(text.length, text.length);
      area(place).dispatchEvent(new Event('input', { bubbles: true }));
      await drawn();
    },
    push: async (name: string) => { buttonIn(element, name).click(); await drawn(); },
    pick: async (deviceId: string, capabilityId?: string) => { await pickDevice(element, deviceId, capabilityId); await drawn(); },
    apply: async (next: HeroChoice | null) => { element.choice = next; await drawn(); },
    slots: () => deepAll(element, '[data-slot] .text').map(words),
    trouble: (place: Place) => words(field(place)!.shadowRoot!.querySelector('#problem')),
  };
}
const focused = (): Element | undefined => (deepActiveElement()?.getRootNode() as ShadowRoot | undefined)?.host;

test('the automatic hero keeps the name and the line it has by itself', async () => {
  const p = await panel(null);
  expect(deepAll(p.element, 'mh-value-text-field')).toEqual([]);
});

describe('the name', () => {
  test('is the field that fills in, with nothing else about it', async () => {
    const p = await panel({ ...TANK, name: 'Water' });
    const field = p.field('heroName')!;
    expect([field.label, field.hideLabel, field.icon, field.text, field.plainMax, field.direct]).toEqual(['Naam van de blikvanger', true, 'edit', 'Water', 60, true]);
    expect(field.scope!.read('value')).toMatchObject({ kind: 'cap' });
    expect(deepAll(p.element, 'mh-value-slots')).toEqual([]);
  });

  test('with values goes beside the plain one, which stays', async () => {
    const p = await panel({ ...TANK, name: 'Water' });
    await p.type('heroName', 'Water {value}');
    expect(p.sets).toEqual([{ hero: { ...TANK, name: 'Water', nameText: { text: 'Water {value}' } }, typing: true }]);
    expect(p.field('heroName')!.help).toBe('In menu’s en op oudere schermen staat: Water');
    await p.type('heroName', 'Schoon water');
    expect(p.sets.at(-1)).toEqual({ hero: { ...TANK, name: 'Schoon water' }, typing: true });
    await p.type('heroName', '');
    expect(p.sets.at(-1)).toEqual({ hero: TANK, typing: true });
  });

  test('says the name of the device for one without a name', async () => {
    const p = await panel({ ...TANK, nameText: { text: '{value}' } });
    expect(p.field('heroName')!.help).toBe(`In menu’s en op oudere schermen staat: ${p.snapshot.devices['device-4']!.name}`);
  });

  test('that cannot be stored leaves what was there, and the field says so', async () => {
    const p = await panel({ ...TANK, name: 'Water' });
    for (const wrong of ['{if value > 1}Vol', 'x'.repeat(61), `${'x'.repeat(120)}{value}`]) await p.type('heroName', wrong);
    vi.advanceTimersByTime(2000);
    await p.drawn();
    expect([p.sets, p.field('heroName')!.text.length, p.trouble('heroName')]).toEqual([[], 127, expect.stringContaining('127')]);
    // something else that is stored leaves the text that is being written alone
    await p.apply({ ...TANK, name: 'Water', stats: [] });
    expect(p.field('heroName')!.text).toHaveLength(127);
  });

  test('goes on as it is typed, and follows a step back and another hero', async () => {
    const p = await panel({ ...TANK, name: 'Water' }, { stores: false });
    await p.type('heroName', 'Water ');
    await p.apply({ ...TANK, name: 'Water' });
    expect(p.field('heroName')!.text).toBe('Water ');
    await p.type('heroName', 'Water {value}');
    await p.apply({ ...TANK, name: 'Water', nameText: { text: 'Water {value}' } });
    await p.apply({ ...TANK, name: 'Wat' });
    expect(p.field('heroName')!.text).toBe('Wat');
    await p.type('heroName', '{if ');
    p.element.open = false;
    await p.drawn();
    p.element.open = true;
    await p.drawn();
    expect(p.field('heroName')!.text).toBe('Wat');
  });
});

describe('the text of the line', () => {
  test('is asked for under a value that is chosen for it', async () => {
    const none = await panel({ ...TANK, line: null });
    expect(none.field('heroLine')).toBeNull();
    const p = await panel(TANK);
    const field = p.field('heroLine')!;
    expect([field.label, field.hideLabel, field.text, field.placeholder, field.help, field.direct]).toEqual(['Tekst van de regel', false, '', '{line}', 'Leeg laten toont de gekozen waarde. Met {line} staat die in je tekst.', true]);
    expect(field.closest('section')!.querySelector('h3')!.textContent).toBe('Regel eronder');
  });

  test('offers what is chosen for the line', async () => {
    const p = await panel(TANK);
    await p.type('heroLine', 'Nog {');
    const offered = deepAll(p.field('heroLine')!, '[role="option"]').map(words);
    expect(offered.slice(0, 2)).toEqual([expect.stringMatching(/^value\} /), expect.stringMatching(/^line\} /)]);
    key(p.area('heroLine'), 'ArrowDown');
    await p.drawn();
    key(p.area('heroLine'), 'Enter');
    await p.drawn();
    expect(p.sets.at(-1)).toEqual({ hero: { ...TANK, lineText: { text: 'Nog {line}' } }, typing: 'line' });
  });

  test('may be words alone, and nothing is the value again', async () => {
    const p = await panel(TANK);
    await p.type('heroLine', 'Genoeg voor {{een}} dag');
    expect(p.sets.at(-1)).toEqual({ hero: { ...TANK, lineText: { text: 'Genoeg voor {{een}} dag' } }, typing: 'line' });
    await p.type('heroLine', '  ');
    expect(p.sets.at(-1)).toEqual({ hero: TANK, typing: 'line' });
    expect(p.field('heroLine')!.text).toBe('  ');
  });

  test('that cannot be stored leaves what was there', async () => {
    const before: HeroChoice = { ...TANK, lineText: { text: 'Nog {line}' } };
    const p = await panel(before);
    await p.type('heroLine', '{if line > 3}Genoeg');
    await p.type('heroLine', 'x'.repeat(161));
    expect(p.sets).toEqual([]);
  });

  test('stays with another value, and goes away with the line', async () => {
    const before: HeroChoice = { ...TANK, lineText: { text: 'Nog {line}' } };
    const p = await panel(before);
    await p.push('Regel weghalen');
    expect(p.sets).toEqual([{ hero: { ...TANK, line: null } }]);
    await p.apply(before);
    buttonIn(p.field('heroLine')!.closest('section')!, 'Wijzigen').click();
    await p.drawn();
    await p.pick('device-13', 'measure_temperature');
    expect(p.sets.at(-1)).toEqual({ hero: { ...before, line: ref('device-13', 'measure_temperature') } });
  });
});

describe('the text of a line whose value is gone', () => {
  const alone: HeroChoice = { ...TANK, line: null, lineText: { text: 'Nog {time}' } };

  test('can be emptied and written anew in one go', async () => {
    const p = await panel(alone);
    const area = p.area('heroLine');
    await p.type('heroLine', '');
    expect([p.sets, p.field('heroLine') !== null, deepActiveElement()]).toEqual([[{ hero: { ...TANK, line: null }, typing: 'line' }], true, area]);
    await p.type('heroLine', 'Vol');
    expect([p.sets.at(-1), p.area('heroLine')]).toEqual([{ hero: { ...alone, lineText: { text: 'Vol' } }, typing: 'line' }, area]);
  });

  test('can lose its device and still be written on', async () => {
    const p = await panel({ ...alone, lineText: { text: '{y}', slots: { y: { deviceId: 'device-9' } } } });
    await p.push('y wijzigen');
    await p.push('Weghalen');
    expect([p.sets, focused()]).toEqual([[{ hero: { ...TANK, line: null }, typing: 'line' }], p.field('heroLine')]);
    expect(p.field('heroLine')).not.toBeNull();
  });

  test('is asked for no longer once the panel is opened again, or its new value is taken away', async () => {
    const p = await panel(alone);
    await p.type('heroLine', '');
    p.element.open = false;
    await p.drawn();
    p.element.open = true;
    await p.drawn();
    expect(p.field('heroLine')).toBeNull();
    await p.apply(alone);
    await p.type('heroLine', '');
    await p.apply(TANK);
    await p.push('Regel weghalen');
    expect([p.sets.at(-1), p.field('heroLine')]).toEqual([{ hero: { ...TANK, line: null } }, null]);
  });

  test('goes with a step back to before it', async () => {
    const p = await panel(TANK);
    await p.type('heroLine', 'Nog');
    await p.type('heroLine', '');
    await p.apply({ ...TANK, line: null });
    expect(p.field('heroLine')).toBeNull();
  });
});

describe('a device', () => {
  test('is chosen in the place of the settings, and comes where it was asked for', async () => {
    const p = await panel({ ...TANK, name: 'Water' });
    await p.type('heroLine', 'Buiten {');
    key(p.area('heroLine'), 'ArrowUp');
    await p.drawn();
    key(p.area('heroLine'), 'Enter');
    await p.drawn();
    expect([p.sheet().heading, p.sheet().back, deepAll(p.element, 'mh-slot-picker').length]).toEqual(['Kies een apparaat', true, 1]);
    expect(p.field('heroLine')!.closest('[hidden]')).not.toBeNull();
    await p.pick('device-13', 'measure_temperature');
    const text = p.area('heroLine').value;
    const [name] = /(?<=\{)[^}]+/.exec(text)!;
    expect(p.sets).toEqual([{ hero: { ...TANK, name: 'Water', lineText: { text: `Buiten {${name}}`, slots: { [name]: ref('device-13', 'measure_temperature') } } }, typing: 'line' }]);
    expect([p.sheet().back, p.slots().length, deepActiveElement()]).toEqual([false, 1, p.area('heroLine')]);
  });

  test('is changed in its row, and going back does nothing', async () => {
    const before: HeroChoice = { ...TANK, nameText: { text: '{x}', slots: { x: { deviceId: 'device-13' } } } };
    const p = await panel(before);
    await p.push('x wijzigen');
    p.sheet().dispatchEvent(new CustomEvent('back', { bubbles: true, composed: true }));
    await p.drawn();
    expect([p.sets, p.closes, p.sheet().back, focused()]).toEqual([[], [], false, buttonIn(p.element, 'x wijzigen')]);
    await p.push('x wijzigen');
    await p.pick('device-9');
    expect(p.sets).toEqual([{ hero: { ...TANK, nameText: { text: '{x}', slots: { x: { deviceId: 'device-9' } } } }, typing: true }]);
  });

  test('of the name and of the line do not get in each other’s way', async () => {
    const p = await panel({ ...TANK, nameText: { text: '{x}', slots: { x: { deviceId: 'device-13' } } }, lineText: { text: '{y}', slots: { y: { deviceId: 'device-9' } } } });
    expect(deepAll(p.element, 'mh-value-slots')).toHaveLength(2);
    await p.push('y wijzigen');
    await p.push('Weghalen');
    expect(p.sets).toEqual([{ hero: { ...TANK, nameText: { text: '{x}', slots: { x: { deviceId: 'device-13' } } } }, typing: 'line' }]);
    expect(focused()).toBe(p.field('heroLine'));
  });
});

test('follows a value in a text', async () => {
  const p = await panel({ ...TANK, nameText: { text: '{x}', slots: { x: ref('device-13', 'measure_temperature') } } });
  p.store.apply({ type: 'capability', deviceId: 'device-13', capabilityId: 'measure_temperature', value: 33, at: null });
  p.flush();
  await p.drawn();
  expect(p.field('heroName')!.scope!.read('x')).toMatchObject({ cap: { value: 33 } });
});

test('what is out of sight takes no room, and it follows the language', async () => {
  const css = MhHeroPanel.styles.map((part) => ('cssText' in part ? part.cssText : '')).join('\n');
  expect(css).toMatch(/\[hidden\]\s*\{\s*display:\s*none;?\s*\}/);
  const p = await panel(TANK, { lang: 'en' });
  expect([p.field('heroLine')!.label, p.field('heroName')!.label]).toEqual(['Text of the line', 'Name of the highlight']);
});
