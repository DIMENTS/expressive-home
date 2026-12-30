// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Device } from '../../../../src/homey/types';
import type { TileLayout } from '../../../../src/layout/types';
import type { PlanFloor, PlanPoint, PlanSpot } from '../../../../src/plan/types';
import type { ChoiceBase } from '../../../../src/ui/parts/choice-group';
import { cap, device } from '../../../helpers/build';
import { renderedText } from '../../../helpers/deep';
import { sensorTile } from '../../../helpers/layout';
import { aFloor, aSpot } from '../../../helpers/plans';
import { DEVICES, FLOOR, LEFT, lampTile, nearlyFull, planEditor, TOP, type EditorWay } from '../../../helpers/plan-editor';

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ROOM = { x: 100, y: 40, w: 400, h: 320 };
const HALL = { x: 500, y: 40, w: 200, h: 320 };
const AT: PlanPoint = [228, 60];
const LAMP = (at: Partial<PlanSpot> = {}): TileLayout => lampTile('t-1', 'left', [aSpot({ x: AT[0], y: AT[1], look: 'dot', ...at })]);
const CONTACT = (at: Partial<PlanSpot> = {}): TileLayout => sensorTile('t-1', 'front', 'alarm_contact', { at: [aSpot({ x: AT[0], y: AT[1], ...at })] });
const HOUSE: Device[] = [...DEVICES, device({ id: 'front', name: 'Contact voordeur', deviceClass: 'sensor', caps: [cap('alarm_contact', { type: 'boolean', value: false })] })];
const WINDOW = { id: 'o-2', kind: 'window' as const, x1: 200, y1: 40, x2: 300, y2: 40, hinge: 'start' as const, side: 1 as const };

/** Of a floor with only what is said, with the point on it chosen. */
async function chosen(tile = LAMP(), partial: Partial<PlanFloor> = FLOOR(), way: EditorWay = {}) {
  const s = await planEditor({ plan: { floors: [aFloor('f-in', partial)] }, tiles: [tile], devices: HOUSE, ...way });
  await s.tap(AT);
  const group = (label: string) => s.all('mh-choice-group, mh-radio-list').find((one) => (one as ChoiceBase).label === label) as ChoiceBase | undefined;
  const option = (label: string, name: string) => [...group(label)!.shadowRoot!.querySelectorAll<HTMLElement>('[role="radio"]')].find((one) => renderedText(one).trim() === name)!;
  const picked = (label: string) => { const one = group(label); return one?.options.find(({ id }) => id === one.value)?.label; };
  return {
    ...s, group, option, picked,
    pick: (label: string, name: string) => s.click(option(label, name)),
    /** Everything that can take the colour, and what does. */
    which: () => group('Wat kleurt mee')?.options.map(({ label }) => label),
    taken: () => picked('Wat kleurt mee'),
    spot: () => s.stored().tiles[0]!.at![0]!,
    /** What lights up in the drawing. */
    lit: () => s.all('.outline.marked').map((path) => path.getAttribute('d')),
    headings: () => [...s.one('mh-plan-props').shadowRoot!.querySelectorAll('h3')].map((heading) => heading.textContent!.trim()),
    reads: () => renderedText(s.one('mh-plan-props')).replace(/\s+/g, ' ').trim(),
    // in the place that was there before the panel was, and that is on the page while the sheet of a phone is not
    hears: () => s.said(),
    tools: () => s.all('.tools [aria-pressed="true"]').map((button) => button.textContent!.trim()),
  };
}
const path = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }) => `M${x} ${y}L${x + w} ${y}L${x + w} ${y + h}L${x} ${y + h}Z`;

describe('an area that takes the colour of a device', () => {
  test('is the room around it by itself, and any other thing on the floor can be chosen instead', async () => {
    const s = await chosen();
    await s.pick('Toon als', 'Vlak');
    expect([s.spot(), s.edits.length, s.picked('Toon als')]).toEqual([{ floor: 'f-in', x: 228, y: 60, look: 'area', area: ROOM }, 1, 'Vlak']);
    expect([s.which(), s.taken(), s.hears()]).toEqual([['Slaapkamer', 'Hal', 'Vorm 1', 'Deur 1'], 'Slaapkamer', 'Wat kleurt mee · Slaapkamer']);
    expect(s.reads()).toContain('Het vlak kleurt mee met dit apparaat. Het punt blijft de knop.');
    await s.pick('Wat kleurt mee', 'Hal');
    expect([s.spot().area, s.taken(), s.edits.length]).toEqual([HALL, 'Hal', 2]);
    await s.pick('Wat kleurt mee', 'Deur 1');
    expect([s.spot().area, s.taken()]).toEqual([{ x: 493, y: 160, w: 14, h: 60 }, 'Deur 1']);
  });

  test('is the smallest of what lies around it, and for a contact the nearest window or door', async () => {
    const small = await chosen(LAMP(), FLOOR({ shapes: [{ id: 's-1', shape: { x: 200, y: 50, w: 60, h: 40 }, line: 'thin' }] }));
    await small.pick('Toon als', 'Vlak');
    expect(small.taken()).toBe('Vorm 1');
    document.body.replaceChildren();
    const s = await chosen(CONTACT(), FLOOR({ doors: [...FLOOR().doors, WINDOW] }));
    await s.pick('Toon als', 'Vlak');
    expect([s.spot().area, s.taken()]).toEqual([{ x: 200, y: 33, w: 100, h: 14 }, 'Raam 1']);
  });

  test('has no size and no glow, and is gone as soon as the point is shown in another way', async () => {
    const s = await chosen(LAMP({ size: 'large', glow: false }));
    expect(s.headings()).toEqual(expect.arrayContaining(['Grootte', 'Licht']));
    await s.pick('Toon als', 'Vlak');
    expect([s.headings().includes('Grootte'), s.headings().includes('Licht'), s.reads().includes('Gloed')]).toEqual([false, false, false]);
    await s.pick('Toon als', 'Punt');
    expect([s.spot(), s.which(), s.headings()]).toEqual([{ floor: 'f-in', x: 228, y: 60, look: 'dot', size: 'large', glow: false }, undefined, expect.arrayContaining(['Grootte', 'Licht'])]);
  });

  test('is not there for what is never on, and it is said why', async () => {
    const s = await chosen(sensorTile('t-1', 'boiler', 'measure_temperature', { at: [aSpot({ x: AT[0], y: AT[1], look: 'value' })] }));
    expect([s.option('Toon als', 'Vlak').getAttribute('aria-disabled'), s.reads().includes('Dit apparaat is niet aan of uit, dus er valt niets te kleuren.')]).toEqual(['true', true]);
    await s.pick('Toon als', 'Vlak');
    expect([s.edits, s.picked('Toon als'), s.which()]).toEqual([[], 'Waarde', undefined]);
    // and the arrow keys go past it
    s.option('Toon als', 'Waarde').focus();
    await s.press('ArrowLeft');
    expect(s.picked('Toon als')).toBe('Icoon');
    document.body.replaceChildren();
    expect((await chosen()).reads()).not.toContain('Dit apparaat is niet aan of uit');
  });

  test('goes along with its room, and is a shape of its own when that is taken away', async () => {
    const s = await chosen(LAMP({ look: 'area', area: ROOM }));
    expect([s.taken(), s.edits]).toEqual(['Slaapkamer', []]);
    const wider = { ...ROOM, w: 380 };
    const { plan } = s.stored();
    const [floor] = plan!.floors;
    const where = { dashboardId: 'd-1', sectionId: 'own:plan' };
    await s.elsewhere({ type: 'set-plan', ...where, plan: { floors: [{ ...floor!, rooms: floor!.rooms.slice(1) }] } });
    expect([s.which(), s.taken()]).toEqual([['Hal', 'Vorm 1', 'Deur 1', 'Eigen vorm'], 'Eigen vorm']);
    await s.elsewhere({ type: 'set-plan', ...where, plan: { floors: [{ ...floor!, rooms: [{ ...floor!.rooms[0]!, shape: wider }] }] }, at: { 't-1': [{ ...s.spot(), area: wider }] } });
    expect([s.which(), s.taken(), s.lit()]).toEqual([['Slaapkamer', 'Vorm 1', 'Deur 1'], 'Slaapkamer', [path(wider)]]);
  });

  test('stays with the one that was chosen of two that are the very same', async () => {
    const s = await chosen(LAMP(), { rooms: [{ id: 'r-1', name: 'Slaapkamer', shape: ROOM }], shapes: [{ id: 's-1', shape: ROOM, line: 'wall' }] });
    await s.pick('Toon als', 'Vlak');
    await s.pick('Wat kleurt mee', 'Vorm 1');
    expect([s.taken(), s.edits.length]).toEqual(['Vorm 1', 1]);
  });

  test('is not chosen when the plan is full', async () => {
    const s = await chosen(LAMP(), undefined, nearlyFull(0, FLOOR(), [LAMP()]));
    await s.pick('Toon als', 'Vlak');
    expect([s.edits, s.picked('Toon als'), s.which(), s.bar().includes('De plattegrond is vol.')]).toEqual([[], 'Punt', undefined, true]);
  });
});

describe('what is lit up', () => {
  test('is what takes the colour, or what the mouse is on in the list', async () => {
    const s = await chosen();
    expect(s.lit()).toEqual([]);
    await s.pick('Toon als', 'Vlak');
    expect(s.lit()).toEqual([path(ROOM)]);
    s.option('Wat kleurt mee', 'Hal').dispatchEvent(new PointerEvent('pointerover', { bubbles: true, composed: true }));
    await s.settled();
    expect([s.lit(), s.edits.length]).toEqual([[path(HALL)], 1]);
    // the arrow keys choose while the mouse stays where it is
    s.group('Wat kleurt mee')!.focus();
    await s.press('ArrowUp');
    expect([s.taken(), s.lit().length, s.lit()[0] === path(HALL)]).toEqual(['Deur 1', 1, false]);
    await s.press('ArrowDown');
    s.option('Wat kleurt mee', 'Hal').dispatchEvent(new PointerEvent('pointerover', { bubbles: true, composed: true }));
    await s.settled();
    expect(s.lit()).toEqual([path(HALL)]);
    s.group('Wat kleurt mee')!.dispatchEvent(new PointerEvent('pointerleave'));
    await s.settled();
    expect(s.lit()).toEqual([path(ROOM)]);
    await s.pick('Toon als', 'Icoon');
    expect(s.lit()).toEqual([]);
  });

  test('is another one for another point', async () => {
    const other = lampTile('t-2', 'right', [aSpot({ x: 600, y: 200, look: 'area', area: HALL })]);
    const s = await chosen(LAMP({ look: 'area', area: ROOM }), FLOOR(), { tiles: [LAMP({ look: 'area', area: ROOM }), other] });
    expect(s.lit()).toEqual([path(ROOM)]);
    await s.tap([600, 200]);
    expect([s.chosen(), s.lit(), s.taken(), s.edits]).toEqual([['t-2@0'], [path(HALL)], 'Hal', []]);
  });
});

test('of a long list the one that takes the colour is in sight, and nothing else moves for it', async () => {
  const rooms = Array.from({ length: 12 }, (_, i) => ({ id: `r-${i}`, name: `Kamer ${i}`, shape: { x: (11 - i) * 80, y: 0, w: 80, h: 400 } }));
  const s = await chosen(LAMP(), { rooms });
  const scroller = () => s.all('.areas')[0]!;
  const into = vi.spyOn(Element.prototype, 'scrollIntoView');
  // twelve rows of 48, of which 200 can be seen
  vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(function rect(this: HTMLElement) {
    if (this.classList.contains('stage')) return new DOMRect(LEFT, TOP, 1000, 400);
    if (this === scroller()) return new DOMRect(0, 300, 300, 200);
    const at = this.getAttribute('role') === 'radio' ? /^r-(\d+)$/.exec(this.dataset['id']!)?.[1] : undefined;
    return at === undefined ? new DOMRect() : new DOMRect(0, 300 + 48 * Number(at) - scroller().scrollTop, 300, 48);
  });
  await s.pick('Toon als', 'Vlak');
  expect([s.taken(), scroller().scrollTop]).toEqual(['Kamer 9', 48 * 10 - 200]);
  await s.pick('Wat kleurt mee', 'Kamer 8');
  expect(scroller().scrollTop).toBe(48 * 10 - 200);
  await s.pick('Wat kleurt mee', 'Kamer 2');
  expect([scroller().scrollTop, into.mock.calls]).toEqual([48 * 2, []]);
  // a browser forgets it of what is hidden, as the sheet of a phone is while an outline is drawn
  await s.click(s.button('Zelf tekenen'));
  scroller().scrollTop = 480;
  await s.click(s.button('Kiezen'));
  expect([s.taken(), scroller().scrollTop]).toEqual(['Kamer 2', 48 * 2]);
});

describe('an area of ones own', () => {
  const bare: Partial<PlanFloor> = { rooms: [{ id: 'r-2', name: 'Hal', shape: HALL }] };
  const OWN: PlanPoint[] = [[120, 40], [320, 40], [320, 240]];

  test('is drawn at once where nothing is around the point', async () => {
    const s = await chosen(LAMP(), bare);
    await s.pick('Toon als', 'Vlak');
    expect([s.edits, s.tools(), s.bar().includes('Teken het vlak'), s.which(), s.taken()]).toEqual([[], ['Vrije vorm'], true, ['Hal'], undefined]);
    for (const at of [...OWN, OWN[0]!]) await s.tap(at);
    expect([s.spot(), s.edits.length, s.floor().shapes]).toEqual([{ floor: 'f-in', x: 228, y: 60, look: 'area', area: { points: OWN } }, 1, []]);
    expect([s.tools(), s.chosen(), s.picked('Toon als'), s.which(), s.taken(), s.hears()]).toEqual([['Kiezen'], ['t-1@0'], 'Vlak', ['Hal', 'Eigen vorm'], 'Eigen vorm', 'Wat kleurt mee · Eigen vorm']);
  });

  test('is drawn at once for a contact without a door or a window', async () => {
    const s = await chosen(CONTACT(), FLOOR({ doors: [] }));
    await s.pick('Toon als', 'Vlak');
    expect([s.edits, s.tools()]).toEqual([[], ['Vrije vorm']]);
  });

  test('that is not finished leaves the point as it was', async () => {
    const s = await chosen(LAMP(), bare);
    await s.pick('Toon als', 'Vlak');
    await s.tap(OWN[0]!);
    s.stage().querySelector<HTMLElement>('.hand')!.focus();
    await s.press('Escape');
    expect([s.edits, s.tools(), s.picked('Toon als'), s.which()]).toEqual([[], ['Kiezen'], 'Punt', undefined]);
  });

  test('takes the place of another area, that stays when it is not finished', async () => {
    const s = await chosen(LAMP({ look: 'area', area: ROOM }));
    await s.click(s.button('Zelf tekenen'));
    await s.click(s.button('Kiezen'));
    expect([s.edits, s.taken()]).toEqual([[], 'Slaapkamer']);
    await s.click(s.button('Zelf tekenen'));
    for (const at of [...OWN, OWN[0]!]) await s.tap(at);
    expect([s.spot().area, s.which()!.at(-1), s.taken()]).toEqual([{ points: OWN }, 'Eigen vorm', 'Eigen vorm']);
    // what is drawn can be the very same as a room
    await s.click(s.button('Zelf tekenen'));
    for (const at of [[500, 40], [700, 40], [700, 360], [500, 360], [500, 40]] as PlanPoint[]) await s.tap(at);
    expect([s.taken(), s.which()]).toEqual(['Hal', ['Slaapkamer', 'Hal', 'Vorm 1', 'Deur 1']]);
  });

  test('is not drawn any further when something else is chosen meanwhile', async () => {
    const s = await chosen(LAMP(), bare);
    await s.pick('Toon als', 'Vlak');
    await s.tap(OWN[0]!);
    const area = s.one('mh-plan-spot-area');
    await s.pick('Wat kleurt mee', 'Hal');
    expect([s.tools(), s.spot().area, s.edits.length, s.one('mh-plan-spot-area') === area]).toEqual([['Kiezen'], HALL, 1, true]);
    await s.pick('Toon als', 'Icoon');
    for (const name of ['Icoon', 'Punt']) {
      await s.pick('Toon als', 'Vlak');
      expect(s.tools()).toEqual(['Vrije vorm']);
      await s.pick('Toon als', name);
      expect([s.tools(), s.picked('Toon als'), s.all('.mark')]).toEqual([['Kiezen'], name, []]);
    }
  });

  test.each([[true, 'a phone is turned on its side'], [false, 'a window is made narrow']])('comes at the point too when the panel is made anew meanwhile (phone: %s): %s', async (phone) => {
    for (const area of [undefined, ROOM]) {
      const s = await chosen(area ? LAMP({ look: 'area', area }) : LAMP(), bare, { props: { phone } });
      if (phone) await s.click(s.one('.peek'));
      if (area) await s.click(s.button('Zelf tekenen'));
      else await s.pick('Toon als', 'Vlak');
      await s.tap(OWN[0]!);
      s.element.phone = !phone;
      await s.settled();
      expect([s.tools(), s.edits, s.bar().includes('Teken het vlak'), s.all('.mark').length]).toEqual([['Vrije vorm'], [], true, 1]);
      if (phone) expect([s.picked('Toon als'), s.taken()]).toEqual(['Vlak', area && 'Eigen vorm']);
      for (const at of [...OWN.slice(1), OWN[0]!]) await s.tap(at);
      expect([s.spot(), s.edits.length, s.tools(), s.chosen()]).toEqual([{ floor: 'f-in', x: 228, y: 60, look: 'area', area: { points: OWN } }, 1, ['Kiezen'], ['t-1@0']]);
      expect([s.picked('Toon als'), s.taken(), s.hears()]).toEqual(['Vlak', 'Eigen vorm', 'Wat kleurt mee · Eigen vorm']);
      document.body.replaceChildren();
    }
  });

  test('that is not finished after the panel was made anew leaves the point as it was', async () => {
    const s = await chosen(LAMP(), bare);
    await s.pick('Toon als', 'Vlak');
    await s.tap(OWN[0]!);
    for (const phone of [true, false]) { s.element.phone = phone; await s.settled(); }
    s.stage().querySelector<HTMLElement>('.hand')!.focus();
    await s.press('Escape');
    expect([s.edits, s.tools(), s.picked('Toon als'), s.said()]).toEqual([[], ['Kiezen'], 'Punt', 'Gestopt. De vorm is niet bewaard.']);
  });

  test('goes on while a list is open in the panel, and is begun again by the same button', async () => {
    const s = await chosen(LAMP(), bare, { context: (ctx) => ({ ...ctx, widgets: { boards: () => [{ id: 'd-1', name: 'Camper' }] } as unknown as NonNullable<typeof ctx.widgets> }) });
    await s.pick('Toon als', 'Vlak');
    await s.tap([700, 380]);
    await s.click(s.button('Zelf tekenen'));
    expect([s.tools(), s.picked('Toon als'), s.all('.mark')]).toEqual([['Vrije vorm'], 'Vlak', []]);
    await s.tap(OWN[0]!);
    s.one('mh-gesture-part').dispatchEvent(new CustomEvent('pick-gesture', { detail: { gesture: 'tap', what: 'place' }, bubbles: true, composed: true }));
    await s.settled();
    expect(s.all('mh-plan-spot-area')).toEqual([]);
    await s.tap(OWN[1]!);
    await s.click(s.button('Terug'));
    expect([s.tools(), s.all('.mark').length, s.picked('Toon als'), s.edits]).toEqual([['Vrije vorm'], 2, 'Vlak', []]);
    s.one('mh-gesture-part').dispatchEvent(new CustomEvent('pick-gesture', { detail: { gesture: 'tap', what: 'place' }, bubbles: true, composed: true }));
    await s.settled();
    for (const at of [OWN[2]!, OWN[0]!]) await s.tap(at);
    expect([s.spot().area, s.edits.length]).toEqual([{ points: OWN }, 1]);
    await s.click(s.button('Terug'));
    expect([s.picked('Toon als'), s.taken(), s.tools()]).toEqual(['Vlak', 'Eigen vorm', ['Kiezen']]);
  });

  test('goes on whatever else is chosen of the point meanwhile', async () => {
    const s = await chosen(LAMP(), bare);
    await s.pick('Toon als', 'Vlak');
    for (const at of OWN.slice(0, 2)) await s.tap(at);
    await s.pick('Tekst eronder', 'Niets');
    expect([s.picked('Toon als'), s.picked('Tekst eronder'), s.all('.mark').length]).toEqual(['Vlak', 'Niets', 2]);
    await s.pick('Tekst eronder', 'Eigen tekst');
    const field = s.one('mh-value-text-field').shadowRoot!.querySelector('textarea')!;
    field.focus();
    for (const text of ['B', '']) {
      field.value = text;
      field.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      await s.settled();
      expect([s.picked('Toon als'), s.picked('Tekst eronder'), s.tools(), s.all('.mark[data-look="first"], .mark[data-look="corner"]').length]).toEqual(['Vlak', 'Eigen tekst', ['Vrije vorm'], 2]);
    }
    for (const at of [OWN[2]!, OWN[0]!]) await s.tap(at);
    expect(s.spot()).toEqual({ floor: 'f-in', x: 228, y: 60, look: 'area', text: 'none', area: { points: OWN } });
  });

  test('is heard once it takes the colour, also when it is drawn again, and not when it could not be kept', async () => {
    const s = await chosen(LAMP({ look: 'area', area: ROOM }));
    const status = s.one('.said');
    const heard: string[] = [];
    new MutationObserver(() => { heard.push(status.textContent!.trim()); }).observe(status, { childList: true, characterData: true, subtree: true });
    const further: PlanPoint[] = [[120, 40], [320, 40], [320, 300]];
    for (const points of [OWN, further]) {
      await s.click(s.button('Zelf tekenen'));
      for (const at of [...points, points[0]!]) await s.tap(at);
      expect([s.spot().area, s.hears()]).toEqual([{ points }, 'Wat kleurt mee · Eigen vorm']);
    }
    expect(heard.filter((text) => text.startsWith('Wat kleurt mee'))).toEqual(['Wat kleurt mee · Eigen vorm', 'Wat kleurt mee · Eigen vorm']);
    document.body.replaceChildren();
    const tile = LAMP({ look: 'area', area: ROOM });
    const full = await chosen(tile, undefined, nearlyFull(0, FLOOR(), [tile]));
    await full.click(full.button('Zelf tekenen'));
    for (const at of [...OWN, OWN[0]!]) await full.tap(at);
    expect([full.edits, full.taken(), full.hears()]).toEqual([[], 'Slaapkamer', expect.stringContaining('De plattegrond is vol')]);
  });

  test('is not undone by the click of the last tap, which comes on the sheet that is back under the finger by then', async () => {
    const TOUCH: PointerEventInit = { pointerType: 'touch' };
    const s = await chosen(LAMP(), bare, { props: { phone: true } });
    /** What a browser makes of a tap there, after what the tap did. */
    const follows = async ([x, y]: PlanPoint, on: HTMLElement) => { on.dispatchEvent(new MouseEvent('click', { detail: 1, clientX: LEFT + x, clientY: TOP + y, bubbles: true, composed: true, cancelable: true })); await s.settled(); };
    await follows(AT, s.one('.peek'));
    expect(s.one('.peek').getAttribute('aria-expanded')).toBe('false');
    await s.click(s.one('.peek'));
    await s.pick('Toon als', 'Vlak');
    for (const at of [...OWN, OWN[0]!]) await s.tap(at, TOUCH);
    await follows(OWN[0]!, s.option('Toon als', 'Icoon'));
    expect([s.spot().area, s.picked('Toon als'), s.edits.length]).toEqual([{ points: OWN }, 'Vlak', 1]);
    // another tap at the very same place is one
    s.finger('pointerdown', OWN[0]!, TOUCH, s.option('Toon als', 'Icoon'));
    s.finger('pointerup', OWN[0]!, TOUCH, s.option('Toon als', 'Icoon'));
    await follows(OWN[0]!, s.option('Toon als', 'Icoon'));
    expect([s.spot().look, s.picked('Toon als')]).toEqual(['icon', 'Icoon']);
  });

  test('is explained for the mouse or a finger when that chose it, whatever key was the last', async () => {
    const s = await chosen(LAMP(), bare);
    for (const label of ['Vlak', 'Zelf tekenen']) {
      await s.press('Shift');
      await s.press('a');
      const button = label === 'Vlak' ? s.option('Toon als', label) : s.button(label)!;
      s.finger('pointerdown', [0, 0], { pointerType: 'touch' }, button);
      await s.click(button);
      expect([s.tools(), s.bar().includes('Teken het vlak: tik de hoeken aan.'), s.all('.mark')]).toEqual([['Vrije vorm'], true, []]);
    }
  });
});

test('an area is chosen, and one is drawn, with only the keyboard', async () => {
  const s = await chosen();
  s.option('Toon als', 'Punt').focus();
  await s.press('ArrowRight');
  await s.press('ArrowRight');
  expect([s.picked('Toon als'), s.taken(), s.focused()]).toEqual(['Vlak', 'Slaapkamer', 'area']);
  s.group('Wat kleurt mee')!.focus();
  await s.press('ArrowDown');
  expect([s.taken(), s.focused(), s.lit()]).toEqual(['Hal', 'r-2', [path(HALL)]]);
  const draw = s.button('Zelf tekenen')!;
  draw.focus();
  draw.click();
  await s.settled();
  await s.press('Enter');
  for (const way of ['Right', 'Down', 'Left']) {
    for (let i = 0; i < 10; i += 1) await s.press(`Arrow${way}`, { shiftKey: true });
    await s.press('Enter');
  }
  await s.press('Enter');
  expect([s.spot().area, s.taken(), s.focused()]).toEqual([{ points: [[500, 200], [600, 200], [600, 300], [500, 300]] }, 'Eigen vorm', 't-1@0']);
});
