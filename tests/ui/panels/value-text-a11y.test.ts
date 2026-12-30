// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Slots } from '../../../src/value-text/types';
import '../../../src/ui/panels/greeting-dialog';
import type { MhGreetingDialog } from '../../../src/ui/panels/greeting-dialog';
import '../../../src/ui/panels/hero-panel';
import type { MhHeroPanel } from '../../../src/ui/panels/hero-panel';
import '../../../src/ui/panels/name-icon-dialog';
import type { MhNameIconDialog } from '../../../src/ui/panels/name-icon-dialog';
import '../../../src/ui/panels/widget-panel';
import type { MhWidgetPanel } from '../../../src/ui/panels/widget-panel';
import { themePixels } from '../../../src/ui/theme-pixels';
import { t } from '../../../src/i18n';
import { builtInSettings } from '../../../src/widgets/settings';
import { deep, deepAll, renderedText } from '../../helpers/deep';
import { mount } from '../../helpers/mount';
import { buttonIn, textHouse } from '../../helpers/text-house';

// Everything that can be pressed or typed in while a text with values is written has a name and is large enough for a finger.

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); });

const CONTROLS = 'button, input, textarea, summary, [role="option"], [role="listbox"]';
const SLOTS: Slots = { buiten: { deviceId: 'out' }, accu: { deviceId: 'accu', capabilityId: 'measure_battery' } };

type Window = MhGreetingDialog | MhNameIconDialog | MhHeroPanel | MhWidgetPanel;
const drawn = async (element: Window): Promise<void> => { for (let i = 0; i < 12; i += 1) { await element.updateComplete; await Promise.resolve(); } };
const seen = (element: Window): HTMLElement[] => deepAll(element, CONTROLS).filter((control) => {
  for (let node: Node | null = control; node; node = node instanceof ShadowRoot ? node.host : node.parentNode) if (node instanceof HTMLElement && node.hidden) return false;
  return true;
});

function nameOf(control: HTMLElement): string {
  const label = control.getAttribute('aria-label') ?? (control.id ? (control.getRootNode() as ShadowRoot).querySelector(`label[for="${control.id}"]`)?.textContent : null);
  return (label ?? renderedText(control)).replace(/\s+/g, ' ').trim();
}

/** The rules of its own part that are about this element. */
function rulesOf(control: Element): string[] {
  const host = (control.getRootNode() as ShadowRoot).host;
  const { styles } = customElements.get(host.localName) as unknown as { styles: { cssText?: string }[] };
  const css = styles.map((part) => part.cssText ?? '').join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, selectors = '', rule = '']) =>
    (selectors.split(',').some((selector) => !/[:@]/.test(selector) && control.matches(selector.trim())) ? [rule] : []));
}

/** How high it is at least: what its style says, or the room a finger has around it. */
function targetOf(control: Element): number {
  if (control.classList.contains('hit')) return themePixels('target-min');
  const sizes = rulesOf(control).flatMap((rule) => {
    const height = /(?:^|[;\s])min-height:\s*([^;]+)/.exec(rule)?.[1];
    const row = /--_row:\s*([^;]+)/.exec(rule)?.[1];
    // a text area has its height from the room around its line
    const around = /(?:^|[;\s])padding:[^;]*(var\(--field-height\))/.exec(rule)?.[1];
    return [...`${height ?? ''} ${row ?? ''} ${around ?? ''}`.matchAll(/var\(--([a-z][\w-]*)\)/g)].map(([, name]) => themePixels(name!));
  });
  // a field fills the box around it
  return sizes.length > 0 ? Math.max(...sizes) : control.matches('input, textarea, [role="option"]') && control.parentElement ? targetOf(control.parentElement) : 0;
}

/** `under` are the names of buttons that are told apart by the heading they stand under. */
function check(element: Window, least: number, under: readonly string[] = []): void {
  const controls = seen(element);
  expect(controls.length).toBeGreaterThanOrEqual(least);
  for (const control of controls) {
    const what = `${control.localName} ${nameOf(control)} in ${((control.getRootNode() as ShadowRoot).host).localName}`;
    expect([what, nameOf(control) !== '']).toEqual([what, true]);
    if (control.getAttribute('role') !== 'listbox') expect([what, targetOf(control)]).toEqual([what, expect.toSatisfy((size: number) => size >= 48)]);
  }
  // two buttons with the same name say what they are about
  const names = controls.filter((control) => control.localName === 'button' && !['Kiezen', ...under].includes(nameOf(control)))
    .map((control) => `${control.closest('[role="group"]')?.getAttribute('aria-label') ?? ''} ${nameOf(control)}`);
  expect(new Set(names).size).toBe(names.length);
}

test('the window with the text, also with the list open', async () => {
  const { ctx } = textHouse();
  const element = await mount<MhGreetingDialog>('mh-greeting-dialog', { ctx, open: true, greeting: { text: 'Buiten {buiten}, accu {accu} {kelder}', slots: SLOTS } });
  await drawn(element);
  check(element, 12);
  const area = deep(element, 'textarea') as HTMLTextAreaElement;
  area.value = 'Hallo {';
  area.dispatchEvent(new Event('input', { bubbles: true }));
  await drawn(element);
  expect(deepAll(element, '[role="option"]').length).toBeGreaterThan(5);
  check(element, 18);
});

test('choosing a device, for a new name and for one that is there', async () => {
  const { ctx } = textHouse();
  const element = await mount<MhGreetingDialog>('mh-greeting-dialog', { ctx, open: true, greeting: { text: 'Buiten {buiten}', slots: SLOTS } });
  await drawn(element);
  buttonIn(element, 'buiten wijzigen').click();
  await drawn(element);
  deep(element, '[data-device="lamp"] .row-main').click();
  await drawn(element);
  check(element, 8);
  expect(seen(element).map(nameOf)).toEqual(expect.arrayContaining(['Terug', 'Naam in de tekst', 'Weghalen', 'Zoek een apparaat']));
});

test('the window with the name of a section', async () => {
  const { ctx } = textHouse();
  const element = await mount<MhNameIconDialog>('mh-name-icon-dialog', { ctx, heading: 'Naam en icoon', confirmLabel: 'Bewaren', name: 'Licht', value: { text: '{on} aan, {buiten}', slots: SLOTS }, open: true });
  await drawn(element);
  check(element, 11);
  expect(seen(element).map(nameOf)).toEqual(expect.arrayContaining(['Naam', 'buiten wijzigen', 'Bewaren']));
  buttonIn(element, 'buiten wijzigen').click();
  await drawn(element);
  check(element, 6);
});

test('the panel of a hero, with two texts in it', async () => {
  const { ctx } = textHouse();
  const outside = { deviceId: 'out', capabilityId: 'measure_temperature' };
  const element = await mount<MhHeroPanel>('mh-hero-panel', { ctx, boardName: 'Overzicht', open: true, choice: { main: outside, line: outside, stats: [], name: 'Buiten', lineText: { text: '{line}, {accu}', slots: SLOTS } } });
  await drawn(element);
  check(element, 16, ['Wijzigen']);
  expect(seen(element).map(nameOf)).toEqual(expect.arrayContaining(['Naam van de blikvanger', 'Tekst van de regel', 'accu wijzigen']));
  buttonIn(element, 'accu wijzigen').click();
  await drawn(element);
  check(element, 6);
});

test('the panel of a note', async () => {
  const { ctx } = textHouse();
  const spec = { kind: 'widget' as const, id: 't-1', size: 'single' as const, widget: 'note', settings: { text: '{buiten}' }, values: { text: '{buiten}', slots: SLOTS } };
  const element = await mount<MhWidgetPanel>('mh-widget-panel', { t, ctx, settings: builtInSettings('note', t), sectionName: 'Woonkamer', open: true, tile: { id: 't-1', spec, size: 'single', label: null, icon: null, source: 'device' } });
  await drawn(element);
  check(element, 11);
  buttonIn(element, 'buiten wijzigen').click();
  await drawn(element);
  check(element, 6);
});
