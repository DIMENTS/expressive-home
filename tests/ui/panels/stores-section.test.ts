// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createTranslate } from '../../../src/i18n';
import type { StoreInfo, StoreManage } from '../../../src/widgets/stores';
import '../../../src/ui/panels/stores-section';
import type { MhStoresSection } from '../../../src/ui/panels/stores-section';
import type { MhButton } from '../../../src/ui/parts/button';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import { OTHER_STORE, STORE } from '../../helpers/lists';
import { mount, settle } from '../../helpers/mount';

// In the settings: every store of a widget, with how large it is and where it stands, and taking one away or putting it back.

const NOON = Date.UTC(2026, 11, 23, 11, 0);
const DAY = 86_400_000;
const THIRD = '3'.repeat(32);

beforeEach(() => { vi.useFakeTimers({ now: NOON, toFake: ['Date'] }); });
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

const info = (partial: Partial<StoreInfo> = {}): StoreInfo => ({ id: STORE, widget: 'list', name: 'Boodschappen', bytes: 12 * 1024, changed: NOON - DAY, boards: 2, away: true, ...partial });
const open = (infos: StoreInfo[], props: Record<string, unknown> = {}) => mount<MhStoresSection>('mh-stores-section', { t: createTranslate('nl'), infos, may: true, where: 'home', ...props });
const rows = (section: HTMLElement) => [...section.shadowRoot!.querySelectorAll('[role="listitem"]')];
/** The name in a row, and the lines under it. */
const said = (row: Element) => {
  const name = [...row.querySelector('.label')!.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.textContent).join('');
  return [name, ...[...row.querySelectorAll('small')].map((line) => line.textContent!)];
};
const buttonIn = (row: Element | undefined) => (row?.querySelector('mh-button') ?? null) as MhButton | null;
const inner = (button: MhButton | null) => button!.shadowRoot!.querySelector('button')!;
const all = (section: HTMLElement) => section.shadowRoot!.textContent!.replace(/\s+/g, ' ');
/** Lets a question, an answer and what is drawn after it pass. */
const passed = async (section: MhStoresSection): Promise<void> => { for (let i = 0; i < 6; i += 1) await settle(section); };

/** The hub: what it was asked, and what it says next. */
function hub(answer: 'ok' | 'refused' | 'unreachable' = 'ok') {
  const asked: StoreManage[] = [];
  let release: (() => void) | null = null;
  const state = { answer, held: false };
  return {
    asked, state, go: () => release?.(),
    manage: async (op: StoreManage) => {
      asked.push(op);
      if (state.held) await new Promise<void>((done) => { release = done; });
      return state.answer;
    },
  };
}

describe('what stands there', () => {
  test('of each store its name, the widget, how large it is, when it changed and on how many dashboards it stands', async () => {
    const section = await open([
      info(), info({ id: OTHER_STORE, name: 'Klussen', bytes: 300, changed: Date.UTC(2025, 2, 6, 11, 0), boards: 1 }),
      info({ id: THIRD, widget: 'own:notes', name: 'Notities', bytes: 0, changed: null, boards: 0 }),
    ], { nameOf: (widget: string) => (widget === 'own:notes' ? 'Mijn notities' : undefined) });
    expect(section.shadowRoot!.querySelector('h3')!.textContent).toBe('Opslag van widgets');
    expect(rows(section).map(said)).toEqual([
      ['Boodschappen', 'Lijstje · 12 kB van 64 kB · bijgewerkt op 22 december', 'Op 2 dashboards'],
      ['Klussen', 'Lijstje · 1 kB van 64 kB · bijgewerkt op 6 maart 2025', 'Op 1 dashboard'],
      ['Notities', 'Mijn notities · 0 kB van 64 kB', 'Niet in gebruik'],
    ]);
    expect(section.shadowRoot!.querySelector('[role="list"]')!.contains(rows(section)[0]!)).toBe(true);
  });

  test('they stand by their name, whatever the order they came in; without a name one is called after its widget', async () => {
    const section = await open([info({ name: 'Zolder' }), info({ id: OTHER_STORE, name: '' }), info({ id: THIRD, widget: 'own:gone', name: '' })]);
    expect(rows(section).map((row) => said(row)[0])).toEqual(['Lijstje', 'Widget', 'Zolder']);
    // the name of the widget is not said twice
    expect(said(rows(section)[0]!)[1]).toBe('12 kB van 64 kB · bijgewerkt op 22 december');
  });

  test('a long name without a space goes on on the next line, at every width: the window never becomes wider than it is', () => {
    const own = (customElements.get('mh-stores-section') as unknown as { styles: { cssText?: string }[] }).styles.at(-1)!.cssText!;
    expect(own.split('@media')[0]).toMatch(/\n\s*\.label \{[^}]*overflow-wrap: anywhere;/);
  });

  test('in English', async () => {
    const section = await open([info()], { t: createTranslate('en') });
    expect(all(section)).toContain('Storage of widgets');
    expect(said(rows(section)[0]!)).toEqual(['Boodschappen', 'List · 12 kB of 64 kB · updated on 22 December', 'On 2 dashboards']);
  });

  test.each([
    [{ unreadable: true as const }, 'Niet meer te lezen · Op 2 dashboards'], [{ missing: true as const, boards: 0 }, 'De inhoud is weg van je Homey · Niet in gebruik'],
  ])('one of which nothing is left to read says so, and can only be taken away: %#', async (partial, state) => {
    const section = await open([info({ bytes: 0, ...partial })]);
    const [row] = rows(section);
    expect(said(row!)).toEqual(['Boodschappen', 'Lijstje · bijgewerkt op 22 december', state]);
    expect([...row!.querySelectorAll('mh-button')].map((button) => button.textContent!.trim())).toEqual(['Weghalen']);
  });

  test('one that the hub has no room for says that it waits', async () => {
    const section = await open([info({ disk: true })]);
    expect(said(rows(section)[0]!)).toEqual(['Boodschappen', 'Lijstje · 12 kB van 64 kB · bijgewerkt op 22 december', 'Wacht op ruimte op je Homey · Op 2 dashboards']);
  });

  test.each([[0, 'Weggehaald · nog 7 dagen'], [2.5, 'Weggehaald · nog 5 dagen'], [6.1, 'Weggehaald · nog 1 dag'], [9, 'Weggehaald · nog 1 dag'], [-3, 'Weggehaald · nog 7 dagen']])(
    'one that was taken away %s days ago says how long it can still be put back, whatever the clock of this device', async (days, state) => {
      const section = await open([info({ removed: NOON - days * DAY })]);
      expect(said(rows(section)[0]!)).toEqual(['Boodschappen', 'Lijstje · 12 kB van 64 kB · bijgewerkt op 22 december', state]);
      expect(buttonIn(rows(section)[0])!.textContent!.trim()).toBe('Terugzetten');
    });
});

describe('taking away', () => {
  test('asks first, and does nothing without a yes', async () => {
    const { asked, manage } = hub();
    const questions: StoreInfo[] = [];
    const section = await open([info()], { manage, ask: async (about: StoreInfo) => { questions.push(about); return false; } });
    const button = buttonIn(rows(section)[0]);
    expect([button!.textContent!.trim(), inner(button).getAttribute('aria-label')]).toEqual(['Weghalen', 'Boodschappen weghalen']);
    inner(button).click();
    await passed(section);
    expect([questions, asked]).toEqual([[info()], []]);
  });

  test('after a yes it goes, and stands there as taken away; the focus is on the button that puts it back', async () => {
    const { asked, manage } = hub();
    const section = await open([info(), info({ id: OTHER_STORE, name: 'Klussen' })], { manage, ask: async () => true });
    inner(buttonIn(rows(section)[0])).focus();
    inner(buttonIn(rows(section)[0])).click();
    await passed(section);
    expect(asked).toEqual([{ remove: STORE }]);
    // until the hub says what there is now
    expect(buttonIn(rows(section)[0])!.busy).toBe(true);
    section.infos = [info({ id: OTHER_STORE, name: 'Klussen' }), info({ removed: NOON })];
    await passed(section);
    const button = buttonIn(rows(section)[0]);
    expect([button!.busy, button!.textContent!.trim(), inner(button).getAttribute('aria-label')]).toEqual([false, 'Terugzetten', 'Boodschappen, Terugzetten']);
    expect(deepActiveElement()).toBe(inner(button));
  });

  test('what there is now can come before the answer, and an older list after it: the button waits for neither too long nor too short', async () => {
    const { manage, state, go } = hub();
    state.held = true;
    const section = await open([info()], { manage, ask: async () => true });
    const button = () => buttonIn(rows(section)[0])!;
    inner(button()).click();
    await passed(section);
    section.infos = [info({ removed: NOON })];
    await passed(section);
    expect(button().busy).toBe(true);
    go();
    await passed(section);
    expect([button().busy, button().textContent!.trim()]).toEqual([false, 'Terugzetten']);

    inner(button()).click();
    await passed(section);
    go();
    await passed(section);
    // asked before it was put back
    section.infos = [info({ removed: NOON })];
    await passed(section);
    expect(button().busy).toBe(true);
    section.infos = [info()];
    await passed(section);
    expect([button().busy, button().textContent!.trim()]).toEqual([false, 'Weghalen']);

    // and somebody else who undid it at once keeps nobody waiting
    inner(button()).click();
    await passed(section);
    go();
    await passed(section);
    for (let i = 0; i < 2; i += 1) {
      section.infos = [info()];
      await passed(section);
    }
    expect([button().busy, button().textContent!.trim()]).toEqual([false, 'Weghalen']);
  });

  test('the focus is found again when the browser took it from the button that waited', async () => {
    const { manage } = hub();
    const section = await open([info()], { manage, ask: async () => true });
    inner(buttonIn(rows(section)[0])).focus();
    inner(buttonIn(rows(section)[0])).click();
    await passed(section);
    (deepActiveElement() ?? document.body).blur();
    section.infos = [info({ removed: NOON })];
    await passed(section);
    expect(deepActiveElement()).toBe(inner(buttonIn(rows(section)[0])));
  });

  test('somebody who went on to something else meanwhile keeps the focus there', async () => {
    const { manage } = hub();
    const section = await open([info(), info({ id: OTHER_STORE, name: 'Klussen' })], { manage, ask: async () => true });
    inner(buttonIn(rows(section)[0])).click();
    await passed(section);
    const other = inner(buttonIn(rows(section)[1]));
    other.focus();
    section.infos = [info({ removed: NOON }), info({ id: OTHER_STORE, name: 'Klussen' })];
    await passed(section);
    expect(deepActiveElement()).toBe(other);
  });

  test('putting back asks nothing, and the focus is on the button that takes it away again', async () => {
    const { asked, manage } = hub();
    const ask = vi.fn(async () => true);
    const section = await open([info({ removed: NOON - DAY })], { manage, ask });
    inner(buttonIn(rows(section)[0])).focus();
    inner(buttonIn(rows(section)[0])).click();
    await passed(section);
    section.infos = [info()];
    await passed(section);
    expect([asked, ask.mock.calls.length]).toEqual([[{ restore: STORE }], 0]);
    expect([buttonIn(rows(section)[0])!.textContent!.trim(), deepActiveElement()]).toEqual(['Weghalen', inner(buttonIn(rows(section)[0]))]);
  });

  test('one at a time: while the hub has yet to answer nothing else goes', async () => {
    const { asked, manage, state, go } = hub();
    state.held = true;
    const section = await open([info({ removed: NOON }), info({ id: OTHER_STORE, name: 'Klussen', removed: NOON })], { manage });
    inner(buttonIn(rows(section)[0])).click();
    await passed(section);
    inner(buttonIn(rows(section)[1])).click();
    await passed(section);
    expect(asked).toEqual([{ restore: STORE }]);
    go();
    await passed(section);
    section.infos = [info(), info({ id: OTHER_STORE, name: 'Klussen', removed: NOON })];
    await passed(section);
    inner(buttonIn(rows(section)[1])).click();
    await passed(section);
    expect(asked).toEqual([{ restore: STORE }, { restore: OTHER_STORE }]);
  });
});

describe('when it cannot be', () => {
  test.each([
    ['unreachable' as const, 'home', 'Niet gelukt: je Homey is niet bereikbaar.'], ['refused' as const, 'home', 'Weghalen kan alleen thuis, op een apparaat dat mag bewerken.'],
    ['refused' as const, 'here', 'Niet gelukt: deze browser kon het niet bewaren.'], ['unreachable' as const, 'here', 'Niet gelukt: deze browser kon het niet bewaren.'],
  ])('%s, %s: the store stays as it is, a message says why, and the focus is where it was', async (answer, where, why) => {
    const { asked, manage, state } = hub(answer);
    const section = await open([info()], { manage, where, ask: async () => true });
    expect(section.shadowRoot!.querySelector('[role="alert"]')).toBeNull();
    inner(buttonIn(rows(section)[0])).focus();
    inner(buttonIn(rows(section)[0])).click();
    await passed(section);
    expect(asked).toEqual([{ remove: STORE }]);
    expect(section.shadowRoot!.querySelector('[role="alert"]')!.textContent!.trim()).toBe(why);
    const button = buttonIn(rows(section)[0]);
    expect([button!.textContent!.trim(), button!.busy, deepActiveElement()]).toEqual(['Weghalen', false, inner(button)]);
    // the next try says nothing of the last one
    state.answer = 'ok';
    inner(button).click();
    await passed(section);
    expect(section.shadowRoot!.querySelector('[role="alert"]')).toBeNull();
  });

  test('away from home, or on a device that may only use, nothing can be taken away or put back, and it says where that can', async () => {
    const section = await open([info(), info({ id: OTHER_STORE, name: 'Klussen', removed: NOON })], { may: false });
    expect(section.shadowRoot!.querySelectorAll('mh-button')).toHaveLength(0);
    expect(rows(section).map((row) => said(row)[2])).toEqual(['Op 2 dashboards', 'Weggehaald · nog 7 dagen']);
    expect(all(section)).toContain('Weghalen kan alleen thuis, op een apparaat dat mag bewerken.');
    section.may = true;
    await settle(section);
    expect(all(section)).not.toContain('Weghalen kan alleen thuis');
  });
});
