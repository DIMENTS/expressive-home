// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { PlanDoor, PlanFloor } from '../../../src/plan/types';
import { MhPlanEditor } from '../../../src/ui/panels/plan-editor';
import { MhPlanItems } from '../../../src/ui/panels/plan-tools/item';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import { themePixels } from '../../../src/ui/theme-pixels';
import { aFloor } from '../../helpers/plans';
import { FLOOR, lampTile, nearlyFull, planEditor, type EditorWay } from '../../helpers/plan-editor';
import { enter, hears, nameOf, tabStops, tabTo } from '../../helpers/reader';

// Drawing a plan with only the keys, with what a screen reader says of it, and on a phone: over everything that can be drawn.

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const EMPTY = (partial: Partial<PlanFloor> = {}): PlanFloor => aFloor('f-in', partial);
const TOOLS = ['Kiezen', 'Kamer', 'Vrije vorm', 'Deur', 'Meubel', 'Tekst', 'Ondergrond'];
const PORTRAIT = (query: string) => ({ matches: query.includes('portrait') || query.includes('width <'), addEventListener: () => undefined, removeEventListener: () => undefined });

/** An editor for somebody who has only keys. */
async function drawing(way: EditorWay = {}) {
  const s = await planEditor({ undoes: true, ...way });
  const { element } = s;
  const at = (): Element | null => deepActiveElement();
  const ear = hears(element);
  const settled = async (): Promise<void> => { await s.settled(); ear.listen(); };
  /** Goes on with Tab, or back with Shift, until something there is called that. */
  const tab = async (to: string | ((stop: HTMLElement) => boolean), back = false): Promise<void> => {
    const stops = tabStops(element);
    const from = stops.indexOf(at() as HTMLElement);
    const way = back ? stops.slice(0, Math.max(0, from)).reverse() : stops.slice(from + 1);
    const found = way.find((stop) => (typeof to === 'string' ? nameOf(stop) === to : to(stop)));
    if (!found) throw new Error(`Tab does not come to ${String(to)}, only to ${way.map(nameOf).join(' | ')}`);
    tabTo(found);
    await settled();
  };
  const keys = async (...names: string[]): Promise<void> => { for (const name of names) { await s.press(name.replace('Shift+', ''), { shiftKey: name.startsWith('Shift+') }); ear.listen(); } };
  const inTools = (stop: Element | null): boolean => stop?.closest('[role="toolbar"]')?.getAttribute('aria-label') === 'Gereedschap';
  return {
    ...s, at, tab, keys, ear, enter: () => enter(settled),
    tools: () => s.all('.tools .tool'),
    pressed: () => s.all('.tools [aria-pressed="true"]').map(nameOf),
    /** Takes a tool out of the row of them, which Tab comes to, and the arrows go through. */
    take: async (name: string) => {
      const stop = tabStops(element).find(inTools)!;
      stop.focus();
      for (let i = 0; i < TOOLS.length && nameOf(at()) !== name; i += 1) await keys('ArrowRight');
      expect(nameOf(at())).toBe(name);
      await enter(settled);
    },
    onPlan: () => at()?.closest('.stage') != null,
    /** Long enough for whatever waits until it is quiet. */
    rest: async () => { await vi.advanceTimersByTimeAsync(1000); await settled(); },
    write: async (text: string) => {
      const field = at() as HTMLInputElement;
      field.value = text;
      field.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      await settled();
    },
  };
}
const times = (n: number, name: string): string[] => Array.from({ length: n }, () => name);

describe('the tools', () => {
  test('are one stop for Tab, which is where it was left, and say which of them is in the hand', async () => {
    const s = await drawing();
    const stops = () => tabStops(s.element).filter((stop) => s.tools().includes(stop)).map(nameOf);
    expect([s.tools().map(nameOf), stops(), s.pressed()]).toEqual([TOOLS, ['Kiezen'], ['Kiezen']]);
    expect(s.tools().map((tool) => tool.getAttribute('aria-pressed'))).toEqual(['true', ...times(6, 'false')]);
    s.tools()[0]!.focus();
    await s.keys('ArrowRight', 'ArrowRight');
    expect([nameOf(s.at()), stops(), s.pressed()]).toEqual(['Vrije vorm', ['Vrije vorm'], ['Kiezen']]);
    await s.keys('End');
    expect(nameOf(s.at())).toBe('Ondergrond');
    await s.keys('ArrowRight');
    expect(nameOf(s.at())).toBe('Kiezen');
    await s.keys('ArrowLeft', 'Home');
    expect([nameOf(s.at()), stops()]).toEqual(['Kiezen', ['Kiezen']]);
    // from there Tab goes on to the plan itself, and the buttons to zoom come after that
    await s.tab(() => true);
    expect(nameOf(s.at())).toMatch(/^Leeslamp rechts, lamp, aan/);
    const all = tabStops(s.element);
    expect(all.map(nameOf).indexOf('Uitzoomen')).toBeGreaterThan(all.indexOf(s.at() as HTMLElement));
    await s.take('Vrije vorm');
    expect([s.pressed(), stops()]).toEqual([['Vrije vorm'], ['Vrije vorm']]);
  });

  test('leave the focus on the drawing, and a text in its field', async () => {
    for (const name of ['Vrije vorm', 'Deur', 'Tekst']) {
      const s = await drawing();
      await s.take(name);
      expect([name, s.onPlan(), nameOf(s.at())]).toEqual([name, true, name]);
      s.element.remove();
    }
    const s = await drawing();
    await s.take('Kamer');
    expect([s.onPlan(), s.focused()]).toEqual([true, s.floor().rooms.at(-1)!.id]);
    await s.take('Deur');
    await s.enter();
    expect([s.onPlan(), s.focused()]).toEqual([true, s.floor().doors.at(-1)!.id]);
    await s.take('Vrije vorm');
    await s.keys('Enter', 'Shift+ArrowRight', 'Enter', 'Shift+ArrowDown', 'Enter', 'Enter');
    expect([s.onPlan(), s.focused()]).toEqual([true, s.floor().shapes.at(-1)!.id]);
    await s.take('Meubel');
    expect(nameOf(s.at())).toBe('Bed');
    await s.enter();
    expect([s.onPlan(), s.focused()]).toEqual([true, s.floor().items.at(-1)!.id]);
    await s.take('Tekst');
    await s.enter();
    const field = s.at() as HTMLInputElement;
    expect([field.localName, field.value, s.onPlan(), s.chosen()]).toEqual(['input', 'Tekst', false, [s.floor().texts.at(-1)!.id]]);
  });

  test('go back to the drawing once the last corner is taken back with the button, which cannot be pressed then', async () => {
    const s = await drawing({ plan: { floors: [EMPTY()] }, tiles: [] });
    await s.take('Vrije vorm');
    await s.keys('Enter', 'Shift+ArrowRight', 'Enter');
    await s.tab('Ongedaan maken', true);
    await s.enter();
    expect([nameOf(s.at()), s.all('.mark').length]).toEqual(['Ongedaan maken', 2]);
    await s.enter();
    expect([nameOf(s.at()), s.onPlan(), s.said()]).toEqual(['Vrije vorm', true, 'Hoek 1 weggehaald.']);
    await s.keys('Enter');
    expect(s.said()).toMatch(/^Hoek 1: /);
  });
});

describe('what is heard', () => {
  test('is every change, and each of them once', async () => {
    const s = await drawing({ plan: { floors: [EMPTY()] }, tiles: [] });
    await s.take('Kamer');
    expect(s.ear.so()).toEqual(['Kamer 1 toegevoegd.']);
    await s.take('Deur');
    await s.enter();
    expect(s.ear.so()).toEqual(['Deur 1 toegevoegd.']);
    for (let i = 0; i < 2; i += 1) {
      await s.take('Meubel');
      await s.enter();
      // the same piece once more is heard once more
      expect(s.ear.so()).toEqual(['Bed toegevoegd.']);
    }
    for (let i = 0; i < 2; i += 1) {
      await s.take('Tekst');
      await s.enter();
      expect(s.ear.so()).toEqual(['Tekst toegevoegd.']);
    }
    await s.keys('Escape');
    s.thing(s.floor().items[0]!.id).focus();
    await s.enter();
    await s.keys('r');
    expect(s.ear.so()).toEqual(['Bed: 90 graden gedraaid.']);
    await s.keys('Delete');
    expect([s.ear.so(), s.floor().items.length]).toEqual([['Bed weggehaald.'], 1]);
    s.thing(s.floor().items[0]!.id).focus();
    await s.enter();
    await s.keys('Backspace');
    expect([s.ear.so(), s.floor().items.length]).toEqual([['Bed weggehaald.'], 0]);
  });

  test('is a row of arrows only once it is quiet', async () => {
    const s = await drawing();
    s.thing('i-1').focus();
    await s.enter();
    await s.keys('ArrowRight', 'ArrowRight', 'Shift+ArrowDown');
    expect(s.ear.so()).toEqual([]);
    await s.rest();
    expect([s.ear.so(), s.edits.length]).toEqual([['Bed staat op 122, 130.'], 1]);
    // there and back again is somewhere it was before
    await s.keys('ArrowRight');
    await s.rest();
    await s.keys('ArrowLeft');
    await s.rest();
    expect(s.ear.so()).toEqual(['Bed staat op 123, 130.', 'Bed staat op 122, 130.']);
  });

  test('is why something cannot be, each time it is asked, but in a row of arrows only once', async () => {
    const s = await drawing({ plan: { floors: [EMPTY({ items: [{ id: 'i-1', kind: 'bed', x: 0, y: 0, w: 160, h: 100, turn: 0 }], doors: [{ id: 'o-1', kind: 'door', x1: 500, y1: 160, x2: 500, y2: 220, hinge: 'start', side: 1 }] })] }, tiles: [] });
    const none = 'Hier is geen muur. Een deur of raam staat altijd in een muur.';
    await s.take('Deur');
    await s.enter();
    expect(s.ear.so()).toEqual([none]);
    await s.enter();
    expect(s.ear.so()).toEqual([none]);
    await s.keys('Escape');
    s.thing('o-1').focus();
    await s.enter();
    s.ear.so();
    await s.keys('ArrowRight', 'ArrowRight', 'ArrowRight');
    expect(s.ear.so()).toEqual([none]);
    await s.rest();
    await s.keys('ArrowRight', 'ArrowRight');
    expect(s.ear.so()).toEqual([none]);
  });

  test('is why what is typed cannot be kept, once for as long as somebody types in that field', async () => {
    const full = 'De plattegrond is vol. Haal vormen, meubels of tekst weg.';
    const field = (label: string) => (stop: HTMLElement): boolean => stop.matches('input, textarea') && nameOf(stop) === label;
    const s = await drawing(nearlyFull(0));
    /** Ten letters after what is there, of which only the first says why. */
    const types = async (): Promise<string[]> => {
      const was = (s.at() as HTMLInputElement).value;
      for (let n = 1; n <= 10; n += 1) await s.write(was + 'n'.repeat(n));
      return s.ear.so();
    };
    for (const [id, label] of [['x-1', 'Tekst op de plattegrond'], ['r-1', 'Naam']] as const) {
      s.thing(id).focus();
      await s.enter();
      await s.tab(field(label));
      s.ear.so();
      expect([label, await types()]).toEqual([label, [full]]);
      // somebody who comes back to it is told again
      await s.tab(() => true);
      await s.tab(field(label), true);
      expect([label, await types()]).toEqual([label, [full]]);
    }
    // so is somebody who presses a button again
    s.thing('i-1').focus();
    await s.enter();
    await s.keys('Escape');
    await s.take('Tekst');
    for (let i = 0; i < 2; i += 1) { await s.enter(); expect(s.ear.so()).toEqual([full]); }
  });

  test('is why a corner cannot be where it is typed, once for each of its fields', async () => {
    const s = await drawing({ plan: { floors: [EMPTY({ shapes: [{ id: 's-1', shape: { points: [[100, 100], [300, 100], [300, 300]] }, line: 'wall', fill: true }] })] }, tiles: [] });
    s.thing('s-1').focus();
    await s.enter();
    await s.tab('Volgende hoek');
    await s.enter();
    await s.enter();
    s.ear.so();
    await s.tab((stop) => stop.localName === 'input' && nameOf(stop) === 'y');
    for (const text of ['100', '0100', '00100']) await s.write(text);
    expect(s.ear.so()).toEqual(['Zet minstens drie hoeken die niet op één lijn liggen.']);
    // once it can be there it is told again when it cannot
    await s.write('200');
    await s.write('100');
    expect(s.ear.so()).toEqual(['Zet minstens drie hoeken die niet op één lijn liggen.']);
  });

  test('is where the cross is at the edge too, but not over and over while a key is held there', async () => {
    const s = await drawing({ plan: { floors: [EMPTY()] }, tiles: [] });
    await s.take('Vrije vorm');
    await s.keys(...times(21, 'Shift+ArrowUp'));
    expect(s.ear.so().slice(-2)).toEqual(['x 500, y 0', 'x 500, y 0']);
    for (let i = 0; i < 3; i += 1) await s.press('ArrowUp', { repeat: true });
    expect(s.ear.so()).toEqual([]);
  });

  test('is what a button in the panel does, also the second time', async () => {
    const s = await drawing();
    s.thing('o-1').focus();
    await s.enter();
    for (const name of ['Scharnier aan de andere kant', 'Naar de andere kant open']) {
      await s.tab(name);
      for (let i = 0; i < 2; i += 1) {
        await s.enter();
        expect([s.ear.so(), nameOf(s.at())]).toEqual([[name], name]);
      }
    }
    s.thing('i-1').focus();
    await s.enter();
    await s.tab('Een kwartslag draaien');
    for (const deg of [90, 180, 270, 0, 90]) {
      await s.enter();
      expect(s.ear.so()).toEqual([`Bed: ${deg} graden gedraaid.`]);
    }
  });

  test('is the corner of a shape that the panel is about, also when it was that one before', async () => {
    const s = await drawing();
    s.thing('s-1').focus();
    await s.enter();
    await s.tab('Volgende hoek');
    await s.enter();
    expect(s.ear.so()).toEqual(['Hoek 2: x 940, y 20.']);
    await s.tab('Hoek erbij');
    await s.enter();
    expect(s.ear.so()).toEqual(['Hoek 3: x 940, y 200.']);
    await s.tab('Vorige hoek', true);
    await s.enter();
    expect(s.ear.so()).toEqual(['Hoek 2: x 940, y 20.']);
  });

  test('is what takes the colour of a device, as soon as that is chosen, and once it is drawn, also on a phone', async () => {
    for (const phone of [false, true]) {
      if (phone) vi.stubGlobal('matchMedia', PORTRAIT);
      const s = await drawing({ props: { phone } });
      s.thing('t-left@0').focus();
      await s.enter();
      if (phone) { await s.tab((stop) => stop === s.one('.peek')); await s.enter(); }
      await s.tab('Punt');
      s.ear.so();
      await s.keys('ArrowRight', 'ArrowRight');
      expect([phone, nameOf(s.at()), s.ear.so()]).toEqual([phone, 'Vlak', ['Wat kleurt mee · Slaapkamer']]);
      // the list says by itself what is chosen in it
      await s.tab('Slaapkamer');
      await s.keys('ArrowRight');
      expect([phone, nameOf(s.at()), s.ear.so()]).toEqual([phone, 'Hal', []]);
      await s.tab('Zelf tekenen');
      await s.enter();
      await s.keys('Enter', 'Shift+ArrowRight', 'Enter', 'Shift+ArrowDown', 'Enter', 'Enter');
      expect([phone, s.stored().tiles[0]!.at![0]!.look, s.ear.so().at(-1)]).toEqual([phone, 'area', 'Wat kleurt mee · Eigen vorm']);
      s.element.remove();
    }
  });

  test('is nothing of a step back: whoever takes it says so', async () => {
    const s = await drawing();
    await s.take('Kamer');
    s.ear.so();
    await s.tab('Ongedaan maken', true);
    await s.enter();
    expect([s.ear.so(), s.floor().rooms.length, s.happened.at(-1)]).toEqual([[], 2, 'plan-undo']);
  });
});

test('keys in a field for text do nothing to the drawing', async () => {
  const s = await drawing();
  s.thing('x-1').focus();
  await s.enter();
  await s.tab((stop) => stop.localName === 'input');
  const before = JSON.stringify(s.floor());
  for (const name of ['r', 'R', 'Delete', 'Backspace', 'Escape', 'ArrowRight', 'Home']) {
    const event = await s.press(name);
    await s.rest();
    expect([name, event.defaultPrevented, JSON.stringify(s.floor()) === before, s.chosen(), (s.at() as HTMLElement).localName]).toEqual([name, false, true, ['x-1'], 'input']);
  }
  s.thing('i-1').focus();
  await s.enter();
  await s.tab((stop) => stop.localName === 'input');
  for (const name of ['r', 'Delete', 'Backspace', 'Escape']) await s.keys(name);
  await s.rest();
  expect([JSON.stringify(s.floor()) === before, s.edits, s.chosen()]).toEqual([true, [], ['i-1']]);
});

test('with less motion the plan slides in one go to what the keys go to', async () => {
  for (const [calm, glides] of [[true, false], [false, true]] as const) {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: calm && query.includes('reduced-motion'), addEventListener: () => undefined, removeEventListener: () => undefined }));
    const s = await drawing({ plan: { floors: [EMPTY({ texts: [{ id: 'x-1', x: 60, y: 60, text: 'Links' }, { id: 'x-2', x: 940, y: 60, text: 'Rechts' }] })] }, tiles: [] });
    s.element.style.setProperty('--motion-effects', '200ms ease');
    s.thing('x-1').focus();
    for (let i = 0; i < 3; i += 1) { s.button('Inzoomen')!.click(); await s.rest(); }
    s.thing('x-1').focus();
    await s.keys('ArrowRight');
    const glide = s.thing('x-2').style.transition || s.one('mh-plan-drawing').style.transition;
    expect([calm, s.focused(), glide !== '']).toEqual([calm, 'x-2', glides]);
    await s.rest();
    const stood = parseFloat(s.thing('x-2').style.getPropertyValue('--_x'));
    expect(stood > 0 && stood < 1000).toBe(true);
    s.element.remove();
  }
});

describe('on a phone', () => {
  const phone = async (way: EditorWay = {}) => {
    vi.stubGlobal('matchMedia', PORTRAIT);
    return drawing({ props: { phone: true }, room: { w: 342, h: 590 }, ...way });
  };
  const css = [MhPlanEditor.styles].flat(3).map(({ cssText }) => cssText).join('\n');

  test('it is said that a larger screen is easier, and what is chosen is a sheet that leaves half of the drawing free', async () => {
    const s = await phone();
    expect(s.says()).toContain('Op een groter scherm gaat dit makkelijker.');
    s.thing('i-1').focus();
    await s.enter();
    const peek = s.one('.sheet .peek');
    expect([peek.getAttribute('aria-expanded'), s.all('mh-plan-props').length]).toEqual(['false', 0]);
    await s.tab((stop) => stop === peek);
    await s.enter();
    expect([peek.getAttribute('aria-expanded'), s.all('.sheet mh-plan-props').length]).toEqual(['true', 1]);
    // no higher than what half of the plan and the bar above it leave, but never so low that nothing is left of it
    expect(css).toContain('max-height: clamp(40%, calc(100% - var(--plan-height-phone) / 2 - var(--_bar, var(--edit-bar-height)) - var(--space-8)), var(--sheet-wide-phone-height));');
  });

  test('the plan goes to where the sheet leaves it free, with what is chosen in it', async () => {
    const s = await phone();
    const page = { up: 0 };
    // a bar of 100 at the top, a plan of 590 that begins at 400, and a sheet of 460 at the bottom of 844
    const boxes: [string, () => DOMRect][] = [['frame', () => new DOMRect(16, 400 - page.up, 358, 590)], ['sheet', () => new DOMRect(0, 384, 390, 460)], ['bar', () => new DOMRect(16, 8, 358, 92)]];
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function rect(this: HTMLElement) {
      if (this.classList.contains('stage')) return new DOMRect(20, 408 - page.up, 236, 590);
      return boxes.find(([name]) => this.classList.contains(name))?.[1]() ?? new DOMRect();
    });
    const into = vi.fn(function scroll(this: HTMLElement) { page.up = 400 - parseFloat(this.style.scrollMarginTop); });
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 16));
    HTMLElement.prototype.scrollIntoView = into;
    const open = async (id: string) => {
      s.thing(id).focus();
      await s.enter();
      await s.rest();
      if (s.one('.peek').getAttribute('aria-expanded') === 'false') { await s.tab((stop) => stop === s.one('.peek')); await s.enter(); await s.rest(); }
    };
    const free = () => { const [frame, sheet, bar] = boxes.map(([, box]) => box()) as [DOMRect, DOMRect, DOMRect]; return Math.min(frame.bottom, sheet.top) - Math.max(frame.top, bar.bottom); };
    const middleOf = (id: string) => 408 - page.up + parseFloat(s.thing(id).style.getPropertyValue('--_y'));
    for (const id of ['i-1', 'x-1', 'o-1']) {
      await open(id);
      expect([id, middleOf(id) > 100 && middleOf(id) < 384, free() >= 284 && free() <= 590]).toEqual([id, true, true]);
    }
    expect(into).toHaveBeenCalled();
    delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
  });

  test('the sheet goes aside while a shape is drawn for what is in it, and comes back with it', async () => {
    const s = await phone({ plan: { floors: [EMPTY()] } });
    s.thing('t-left@0').focus();
    await s.enter();
    await s.tab((stop) => stop === s.one('.peek'));
    await s.enter();
    await s.tab('Punt');
    await s.keys(...times(3, 'ArrowRight'));
    expect([s.one('.sheet').classList.contains('aside'), s.onPlan(), css.includes('.sheet.aside { display: none; }')]).toEqual([true, true, true]);
    await s.keys('Escape');
    expect([s.one('.sheet').classList.contains('aside'), s.focused()]).toEqual([false, 't-left@0']);
  });

  test('the furniture is one row that goes under the finger, so that the plan stays in sight', () => {
    expect([MhPlanItems.styles].flat(3).map(({ cssText }) => cssText).join('\n')).toMatch(/@media \(width < 600px\) \{ \.row \{ flex-wrap: nowrap; overflow-x: auto;/);
  });

  test('the ring around the piece that has the focus is not cut off by that row', () => {
    const row = /@media \(width < 600px\) \{ \.row \{[^}]*margin: calc\(-1 \* var\(--([a-z0-9-]+)\)\); padding: var\(--([a-z0-9-]+)\);/.exec([MhPlanItems.styles].flat(3).map(({ cssText }) => cssText).join('\n'));
    const [margin, padding] = [row![1]!, row![2]!].map(themePixels);
    expect([margin, padding! >= themePixels('focus-width') + themePixels('focus-offset')]).toEqual([padding, true]);
  });

  test('which way a door that is chosen opens lights up as it does on a large screen, with the sheet open and closed', async () => {
    const s = await phone();
    const lit = () => s.all('.outline.marked').map((path) => path.getAttribute('d'));
    s.thing('o-1').focus();
    await s.enter();
    const shut = lit();
    expect([s.one('.peek').getAttribute('aria-expanded'), shut.length]).toEqual(['false', 1]);
    await s.tab((stop) => stop === s.one('.peek'));
    await s.enter();
    expect([s.one('.peek').getAttribute('aria-expanded'), lit()]).toEqual(['true', shut]);
    await s.tab('Naar de andere kant open');
    await s.enter();
    const other = lit();
    expect(other).not.toEqual(shut);
    await s.tab((stop) => stop === s.one('.peek'), true);
    await s.enter();
    expect([s.one('.peek').getAttribute('aria-expanded'), lit()]).toEqual(['false', other]);
    // it is not lit for what is chosen next
    s.thing('i-1').focus();
    await s.enter();
    expect(lit()).toEqual([]);
  });

  test('what lies at the bottom of the page is not under the bar with the dashboards', () => {
    expect(css).toMatch(/:host\(\[phone\]\) \.panel:not\(\.sheet\) \{[^}]*--_under: var\(--nav-bar-height\)/);
  });
});

test('what a finger showed while it moved is gone once a second one comes, or the browser takes it over', async () => {
  const touch = { pointerType: 'touch' };
  for (const way of ['second finger', 'browser'] as const) {
    const s = await planEditor();
    const shown = () => s.all('.hand path.outline').length;
    await s.click(s.button('Deur'));
    s.finger('pointerdown', [500, 80], touch);
    s.finger('pointermove', [500, 100], touch);
    await s.settled();
    expect([way, shown()]).toEqual([way, 1]);
    if (way === 'browser') s.finger('pointercancel', [500, 100], touch);
    else s.finger('pointerdown', [700, 100], { ...touch, pointerId: 2, isPrimary: false });
    await s.settled();
    expect([way, shown(), s.edits]).toEqual([way, 0, []]);
    s.element.remove();
  }
});

const LOOSE = (): PlanFloor => EMPTY({
  rooms: [{ id: 'r-1', name: 'Slaapkamer', shape: { x: 100, y: 40, w: 400, h: 320 } }], doors: [{ id: 'o-1', kind: 'door', x1: 800, y1: 160, x2: 800, y2: 220, hinge: 'start', side: 1 }],
});

test('a door that stands in no wall any more goes into the nearest one with an arrow, and along that with the next', async () => {
  const s = await drawing({ plan: { floors: [LOOSE()] }, tiles: [] });
  s.thing('o-1').focus();
  await s.enter();
  await s.keys('ArrowUp');
  await s.rest();
  const place = () => { const { x1, y1, x2, y2 } = s.floor().doors[0]!; return [x1, x2, Math.min(y1, y2), Math.max(y1, y2)]; };
  expect([place(), s.ear.so()]).toEqual([[500, 500, 160, 220], ['Deur 1 staat op 500, 160.']]);
  await s.keys('Shift+ArrowUp', 'ArrowUp');
  await s.rest();
  expect([place(), s.ear.so()]).toEqual([[500, 500, 149, 209], ['Deur 1 staat op 500, 149.']]);
});

test.each([90, 200])('a door of %s wide goes into a wall at the edge of the floor, and on along it with the very next key', async (wide) => {
  const none = 'Hier is geen muur. Een deur of raam staat altijd in een muur.';
  const place = ({ x1, y1, x2, y2 }: PlanDoor) => [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)];
  const door = (x1: number, y1: number, x2: number, y2: number): PlanDoor => ({ id: 'o-1', kind: 'door', x1, y1, x2, y2, hinge: 'start', side: 1 });
  const [least, most] = [300 - wide / 2, 300 + wide / 2];
  for (const [what, floor, key, stands] of [
    ['top', EMPTY({ rooms: [{ id: 'r-1', name: 'Hal', shape: { x: 0, y: 0, w: 600, h: 500 } }], doors: [door(300, 20, 300, 20 + wide)], h: 1000 }), 'ArrowRight', [least + 40, 0, most + 40, 0]],
    ['left', EMPTY({ rooms: [{ id: 'r-1', name: 'Hal', shape: { x: 0, y: 0, w: 500, h: 600 } }], doors: [door(20, 300, 20 + wide, 300)], h: 1000 }), 'ArrowDown', [0, least + 40, 0, most + 40]],
    ['right', EMPTY({ rooms: [{ id: 'r-1', name: 'Hal', shape: { x: 500, y: 0, w: 500, h: 600 } }], doors: [door(980 - wide, 300, 980, 300)], h: 1000 }), 'ArrowDown', [1000, least + 40, 1000, most + 40]],
  ] as const) {
    const s = await drawing({ plan: { floors: [floor] }, tiles: [] });
    s.thing('o-1').focus();
    await s.enter();
    s.ear.so();
    await s.keys(...times(5, `Shift+${key}`));
    await s.rest();
    expect([what, place(s.floor().doors[0]!), s.ear.so().includes(none), s.edits.length]).toEqual([what, stands, false, 1]);
    s.element.remove();
  }
});

test.each([
  ['nearer', [{ id: 'r-1', name: 'Kast', shape: { x: 100, y: 100, w: 400, h: 20 } }], [560, 80], [420, 100, 480, 100], 'ArrowLeft'],
  ['in the same line', [{ id: 'r-1', name: 'Nis', shape: { x: 500, y: 200, w: 300, h: 20 } }, { id: 'r-2', name: 'Hal', shape: { x: 100, y: 0, w: 400, h: 400 } }], [480, 180], [500, 200, 500, 260], 'ArrowDown'],
] as const)('a door in no wall goes past a wall that is too short for it, to the nearest one that has room: the short one is %s', async (_, rooms, [x, y], [x1, y1, x2, y2], key) => {
  const s = await drawing({ plan: { floors: [EMPTY({ rooms: [...rooms], doors: [{ id: 'o-1', kind: 'door', x1: x, y1: y, x2: x, y2: y + 60, hinge: 'start', side: 1 }] })] }, tiles: [] });
  s.thing('o-1').focus();
  await s.enter();
  s.ear.so();
  await s.keys(...times(3, `Shift+${key}`));
  await s.rest();
  expect([s.floor().doors[0], s.ear.so()]).toMatchObject([{ x1, y1, x2, y2 }, [`Deur 1 staat op ${x1}, ${y1}.`]]);
});

test('a door that is pulled to where no wall is says so once, and no more once it is in one', async () => {
  const s = await planEditor({ plan: { floors: [LOOSE()] }, tiles: [] });
  const none = 'Hier is geen muur.';
  s.finger('pointerdown', [800, 190]);
  s.finger('pointermove', [780, 190]);
  await s.settled();
  const said = s.one('.said').textContent;
  expect([s.bar().includes(none), said!.startsWith(none)]).toEqual([true, true]);
  for (const x of [760, 740, 720]) { s.finger('pointermove', [x, 190]); await s.settled(); }
  expect(s.one('.said').textContent).toBe(said);
  s.finger('pointermove', [510, 200]);
  await s.settled();
  expect(s.bar()).not.toContain(none);
  await s.drop([510, 200]);
  expect(s.floor().doors[0]).toMatchObject({ x1: 500, x2: 500 });
});

test('the panel of a window has the picture of a window', async () => {
  const s = await planEditor();
  await s.tap([500, 190]);
  const icon = () => s.one('.chosen .head .box mh-icon').getAttribute('name');
  expect([s.chosen(), icon()]).toEqual([['o-1'], 'door_front']);
  await s.elsewhere({ type: 'set-plan', dashboardId: 'd-1', sectionId: 'own:plan', plan: { floors: [FLOOR({ doors: [{ ...FLOOR().doors[0]!, kind: 'window' }] })] } });
  expect(icon()).toBe('window');
});

test('two rooms, a shape, a door, a bed, stairs, a text, an area and a text of ones own are made with only the keys, and all of it goes back', async () => {
  const s = await drawing({ plan: { floors: [EMPTY()] }, tiles: [lampTile('t-left', 'left')] });
  const before = JSON.stringify(s.stored());
  const heard: string[] = [];
  const hear = (): void => { heard.push(...s.ear.so()); };
  /** On to the next thing of the panel, and through a row of choices to that one. */
  const choose = async (group: string, name: string): Promise<void> => {
    await s.tab((stop) => stop.getAttribute('role') === 'radio' && (stop.closest('[role="radiogroup"]')?.getAttribute('aria-label') === group));
    for (let i = 0; i < 6 && nameOf(s.at()) !== name; i += 1) await s.keys('ArrowRight');
    expect(nameOf(s.at())).toBe(name);
  };

  await s.take('Kamer');
  await s.keys(...times(20, 'Shift+ArrowLeft'));
  await s.rest();
  hear();
  await s.take('Kamer');
  hear();
  await s.take('Vrije vorm');
  await s.keys('Shift+ArrowUp', 'Enter', ...times(5, 'Shift+ArrowRight'), 'Enter', ...times(5, 'Shift+ArrowDown'), 'Enter', 'Enter');
  hear();
  await s.take('Deur');
  await s.enter();
  await s.keys('Shift+ArrowRight');
  await s.rest();
  hear();
  await s.take('Meubel');
  await s.enter();
  await s.keys(...times(20, 'Shift+ArrowLeft'));
  await s.rest();
  hear();
  await s.take('Meubel');
  await s.keys('End');
  expect(nameOf(s.at())).toBe('Trap');
  await s.enter();
  await s.keys('r');
  hear();
  await s.take('Tekst');
  await s.enter();
  await s.write('Tuin');
  await s.rest();
  hear();
  await s.tab('Leeslamp links');
  await s.enter();
  await choose('Toon als', 'Vlak');
  hear();
  await choose('Tekst eronder', 'Eigen tekst');
  await s.tab((stop) => stop.localName === 'textarea');
  await s.write('Lamp {value}');
  await s.rest();
  hear();

  const { rooms, shapes, doors, items, texts } = s.floor();
  expect([rooms.length, shapes.length, doors.length, items.map(({ kind, turn }) => [kind, turn]), texts.map(({ text }) => text)]).toEqual([2, 1, 1, [['bed', 0], ['stairs', 90]], ['Tuin']]);
  expect(rooms[0]!.shape).not.toEqual(rooms[1]!.shape);
  const [spot] = s.stored().tiles[0]!.at!;
  expect([spot!.look, spot!.area !== undefined, spot!.label]).toEqual(['area', true, { text: 'Lamp {value}' }]);
  // beside where the cross went
  expect(heard.filter((text) => !/^x \d+, y \d+$/.test(text))).toEqual([
    'Kamer 1 toegevoegd.', 'Kamer 1 staat op 220, 140.', 'Kamer 2 toegevoegd.',
    'Hoek 1: x 500, y 190.', 'Hoek 2: x 550, y 190.', 'Hoek 3: x 550, y 240.', 'Vorm met 3 hoeken toegevoegd.',
    'Deur 1 toegevoegd.', 'Deur 1 staat op 465, 140.', 'Bed toegevoegd.', 'Bed staat op 180, 50.', 'Trap toegevoegd.', 'Trap: 90 graden gedraaid.', 'Tekst toegevoegd.', 'Leeslamp links staat in het midden.', 'Wat kleurt mee · Kamer 2',
  ]);

  await s.tab('Ongedaan maken', true);
  for (let i = 0; i < 40 && nameOf(s.at()) === 'Ongedaan maken'; i += 1) await s.enter();
  expect([JSON.stringify(s.stored()) === before, nameOf(s.at())]).toEqual([true, 'Klaar']);
});
