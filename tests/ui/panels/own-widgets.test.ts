// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, test } from 'vitest';
import '../../../src/ui/panels/own-widgets';
import { t } from '../../../src/i18n';
import type { StoreInfo } from '../../../src/widgets/stores';
import { parseWidgetFile, toWidgetCode, type WidgetFile } from '../../../src/widgets/widget-file';
import { deep, deepText } from '../../helpers/deep';
import { inside, mount, record, settle } from '../../helpers/mount';

afterEach(() => { document.body.replaceChildren(); });
const gauge = () => { const p = parseWidgetFile(JSON.parse(readFileSync('docs/widgets/gauge.widget.json', 'utf8'))); if (!p.ok) throw new Error('bad'); return p.widget; };

test('a pasted code shows what the widget may do before it is taken in', async () => {
  const part = await mount<HTMLElement & { stand: unknown }>('mh-own-widgets', { t, widgets: [], stand: { kind: 'import' } });
  const field = inside(part, 'mh-text-field');
  field.dispatchEvent(new CustomEvent('input', { detail: { value: toWidgetCode(gauge()) } }));
  await settle(part as never);
  const text = part.shadowRoot!.textContent!.replace(/\s+/g, ' ');
  expect(text).toContain('Wat deze widget mag');
  expect(text).toContain('(1)');
  expect(text).toContain('Geen andere apparaten');
  const installs = record<{ widget: { id: string } }>(part, 'install-widget');
  [...part.shadowRoot!.querySelectorAll<HTMLElement>('mh-button')].find((b) => b.textContent!.trim() === 'Toevoegen')!.click();
  expect(installs.map((i) => i.widget.id)).toEqual(['gauge']);
});

test('a damaged code is refused with a reason, and nothing can be added', async () => {
  const part = await mount<HTMLElement>('mh-own-widgets', { t, widgets: [], stand: { kind: 'import' } });
  inside(part, 'mh-text-field').dispatchEvent(new CustomEvent('input', { detail: { value: 'EW1.abc.def' } }));
  await settle(part as never);
  expect(inside(part, 'mh-note[tone="error"]').textContent).toContain('beschadigd');
});

test('the list places a widget with the plus; nothing is placed by itself', async () => {
  const part = await mount<HTMLElement>('mh-own-widgets', { t, widgets: [gauge()], stand: { kind: 'list' } });
  const places = record<{ widget: { id: string } }>(part, 'place-widget');
  expect(places).toEqual([]);
  inside(part, '[data-own="gauge"] mh-button.add').click();
  expect(places.map((p) => p.widget.id)).toEqual(['gauge']);
});

test('on a page paired from outside the own widgets are only placed and shared: changing them happens at home', async () => {
  const part = await mount<HTMLElement & { stand: unknown }>('mh-own-widgets', { t, widgets: [gauge()], stand: { kind: 'list' }, atHomeOnly: true });
  const text = part.shadowRoot!.textContent!.replace(/\s+/g, ' ');
  expect(text).toContain('Eigen widgets verander je alleen thuis.');
  expect([...part.shadowRoot!.querySelectorAll<HTMLElement>('mh-button')].map((b) => b.textContent!.trim())).not.toContain('Widget toevoegen');
  expect(part.shadowRoot!.querySelector('[data-own="gauge"] mh-button.add')).not.toBeNull();
});

describe('storage that is there already', () => {
  const notes = (widgetVersion: string, permissions: string[] = ['storage']): WidgetFile => {
    const parsed = parseWidgetFile({ format: 'expressive-home-widget', version: 2, id: 'notes', name: 'Briefjes', widgetVersion, html: '', css: '', js: '', permissions });
    if (!parsed.ok) throw new Error(parsed.reason);
    return parsed.widget;
  };
  const info = (n: number, more: Partial<StoreInfo> = {}): StoreInfo => ({ id: String(n).repeat(32), widget: 'own:notes', name: 'Notities', bytes: 12 * 1024, changed: 1, boards: 1, away: false, ...more });
  const KEEP = 'Opslag houden';
  const FRESH = 'Nieuwe opslag beginnen';

  /** A newer version of the notes was pasted, or, with nothing in the house, the notes themselves. */
  async function pasted(props: Record<string, unknown> = {}, next = notes('2.0')) {
    const element = await mount<HTMLElement>('mh-own-widgets', { t, widgets: [notes('1.0')], stand: { kind: 'import' }, ...props });
    const installs = record<Record<string, unknown>>(element, 'install-widget');
    inside(element, 'mh-text-field').dispatchEvent(new CustomEvent('input', { detail: { value: toWidgetCode(next) } }));
    await settle(element as never);
    await settle(element as never);
    const question = () => element.shadowRoot!.querySelector<HTMLElement>('.storage');
    const options = () => [...(question() ? inside(element, 'mh-radio-list').shadowRoot!.querySelectorAll<HTMLElement>('[role="radio"]') : [])];
    return {
      element, installs, question, options,
      says: () => deepText(element).replace(/\s+/g, ' '),
      chosen: () => options().find((one) => one.getAttribute('aria-checked') === 'true')?.textContent?.trim() ?? null,
      async choose(label: string): Promise<void> { options().find((one) => one.textContent!.trim() === label)!.click(); await settle(element as never); },
      install: () => [...element.shadowRoot!.querySelectorAll<HTMLElement & { disabled: boolean }>('.actions mh-button:not(.see-code)')].at(-1),
    };
  }

  test('a newer version that can read it asks what happens to it, and keeps it unless somebody chooses otherwise', async () => {
    const p = await pasted({ stores: [info(1)] });
    expect(p.says()).toContain('Deze versie kan bij de opslag van Notities (12 kB)');
    expect([p.options().map((one) => one.textContent!.trim()), p.chosen()]).toEqual([[KEEP, FRESH], KEEP]);
    // the question stands between what the widget wants and the button, and a screen reader hears what it is about
    expect(deep(p.element, '[role="radiogroup"]').getAttribute('aria-label')).toContain('opslag van Notities');
    expect(p.question()!.compareDocumentPosition(p.install()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(p.says()).not.toContain('De oude blijft bij Instellingen staan');
    p.install()!.click();
    expect(p.installs).toEqual([{ widget: notes('2.0'), stores: 'keep' }]);
  });

  test('new storage is chosen, and what becomes of the old one is said', async () => {
    const p = await pasted({ stores: [info(1)] });
    await p.choose(FRESH);
    expect([p.chosen(), p.says().includes('De oude blijft bij Instellingen staan tot je hem weghaalt.')]).toEqual([FRESH, true]);
    p.install()!.click();
    expect(p.installs).toEqual([{ widget: notes('2.0'), stores: 'new' }]);
  });

  test('without storage, or without the right to it, nothing is asked', async () => {
    const others = [info(1, { widget: 'own:other' }), info(2, { widget: 'list' }), info(3, { closed: true })];
    for (const [props, next] of [[{ stores: [] }, notes('2.0')], [{ stores: others }, notes('2.0')], [{ stores: [info(1)] }, notes('2.0', [])], [{ stores: null }, notes('2.0', [])], [{}, notes('2.0')]] as const) {
      const p = await pasted(props, next);
      expect([p.question(), p.install()!.disabled]).toEqual([null, false]);
      p.install()!.click();
      expect(p.installs).toEqual([{ widget: next }]);
      document.body.replaceChildren();
    }
  });

  test('one that was taken away in the settings can be put back, so it is asked about as well', async () => {
    expect((await pasted({ stores: [info(1, { removed: 5 })] })).chosen()).toBe(KEEP);
  });

  test('of more of them the first is named, and the choice is for all', async () => {
    const p = await pasted({ stores: [info(1), info(2, { name: 'Oud', bytes: 1024 }), info(3, { name: '', bytes: 0 })] });
    expect(p.says()).toContain('Deze versie kan bij de opslag van Notities, en nog 2 (13 kB)');
    expect(p.options()).toHaveLength(2);
  });

  test('one without a name is called as its widget, and one with little in it is not nothing', async () => {
    expect((await pasted({ stores: [info(1, { name: ' ', bytes: 20 })] })).says()).toContain('Deze versie kan bij de opslag van Briefjes (1 kB)');
  });

  test('what somebody else made of a widget of this house begins with new storage, unless somebody chooses otherwise', async () => {
    const made = (mark: string | null) => pasted({ stores: [info(1)], from: (id: string) => (id === 'notes' ? mark : null) });
    const p = await made('house');
    expect(p.chosen()).toBe(FRESH);
    await p.choose(KEEP);
    p.install()!.click();
    expect(p.installs).toEqual([{ widget: notes('2.0'), stores: 'keep' }]);
    for (const mark of ['other', null]) expect((await made(mark)).chosen()).toBe(KEEP);
  });

  test('storage that an earlier widget with this id left is asked about before a new one can read it, and new storage stands first', async () => {
    const p = await pasted({ widgets: [], stores: [info(1, { boards: 0 })], placed: () => 1 });
    expect(p.says()).toContain('Er is nog een opslag van een eerdere widget: Notities (12 kB). Deze widget kan daar dan bij.');
    expect(p.chosen()).toBe(FRESH);
    p.install()!.click();
    expect(p.installs).toEqual([{ widget: notes('2.0'), stores: 'new' }]);
    expect((await pasted({ widgets: [], stores: [] })).question()).toBeNull();
  });

  test('storage without a name is not called as the widget that wants to come in: nobody knows whose it was', async () => {
    const p = await pasted({ widgets: [], stores: [info(1, { boards: 0, name: '' })] });
    expect(p.says()).toContain('Er is nog een opslag van een eerdere widget: Widget (12 kB)');
    // a newer version can have another name than the one that kept it
    const renamed: WidgetFile = { ...notes('2.0'), name: { nl: 'Kladblok' } };
    expect((await pasted({ stores: [info(1, { name: '' })] }, renamed)).says()).toContain('Deze versie kan bij de opslag van Briefjes (12 kB)');
  });

  test('where nothing can be kept a widget that keeps something does not come in: nobody knows what is there of an earlier one', async () => {
    for (const widgets of [[], [notes('1.0')]]) {
      const p = await pasted({ widgets, stores: [], noStores: true });
      expect([p.question(), p.install(), p.says().includes('Deze widget bewaart iets, en dat kan je Homey nu niet.')]).toEqual([null, undefined, true]);
      document.body.replaceChildren();
      const other = await pasted({ widgets, stores: [], noStores: true }, notes('2.0', []));
      other.install()!.click();
      expect(other.installs).toEqual([{ widget: notes('2.0', []) }]);
      document.body.replaceChildren();
    }
  });

  test('as long as nobody knows what is there, the button waits', async () => {
    for (const widgets of [[], [notes('1.0')]]) {
      const p = await pasted({ widgets, stores: null });
      expect([p.question(), p.install()!.disabled, p.says().includes('Even geduld…')]).toEqual([null, true, true]);
      p.install()!.click();
      expect(p.installs).toEqual([]);
      (p.element as unknown as { stores: unknown }).stores = [info(1)];
      await settle(p.element as never);
      await settle(p.element as never);
      expect([p.options().length, p.install()!.disabled, p.says().includes('Even geduld…')]).toEqual([2, false, false]);
      document.body.replaceChildren();
    }
  });

  test('a choice is for what was pasted then, not for the next one', async () => {
    const p = await pasted({ stores: [info(1)] });
    await p.choose(FRESH);
    [...p.element.shadowRoot!.querySelectorAll<HTMLElement>('mh-button')].find((one) => one.textContent!.trim() === 'Andere code')!.click();
    await settle(p.element as never);
    inside(p.element, 'mh-text-field').dispatchEvent(new CustomEvent('input', { detail: { value: toWidgetCode(notes('3.0')) } }));
    await settle(p.element as never);
    await settle(p.element as never);
    expect(p.chosen()).toBe(KEEP);
  });
});
