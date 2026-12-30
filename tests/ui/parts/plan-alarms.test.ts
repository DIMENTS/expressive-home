// @vitest-environment happy-dom
import { beforeEach, describe, expect, test } from 'vitest';
import type { Rect } from '../../../src/plan/geometry';
import { edgeLabels, placeAlarms, type AlarmPlace } from '../../../src/plan/place';
import type { UiContext } from '../../../src/ui/app/context';
import type { AlarmMark } from '../../../src/ui/model/plan-view';
import { PLAN_NARROW_MAX_PX } from '../../../src/ui/breakpoints';
import type { MhPlanAlarms } from '../../../src/ui/parts/plan-alarms';
import '../../../src/ui/parts/plan-alarms';
import { mount, record } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

const AREA: Rect = { x: 0, y: 0, w: 800, h: 320 };
const LABEL = { w: 180, h: 48 };

function markOf(id: string, name: string, alarm: string, x: number, y: number, deviceId = id): AlarmMark {
  return { id, point: `${id}@0`, alarm: { kind: 'alarm', deviceId, id: `${deviceId}/alarm`, text: `${name} · ${alarm}`, name, alarm }, at: { x, y } };
}
const DOOR = markOf('door', 'Voordeur', 'Sabotage', 200, 100);
const HOUSE = markOf('house', 'Huisalarm', 'Inbraak', 230, 110);
const SMOKE = markOf('smoke', 'Rookmelder', 'Rook', 600, 200);

const placed = (marks: readonly AlarmMark[], touches: readonly Rect[] = [], area = AREA): AlarmPlace[] => placeAlarms({ marks: marks.map(({ id, at }) => ({ id, at, label: LABEL })), touches, area, gap: 8, mark: 22 });

let context: ReturnType<typeof fakeContext>;
beforeEach(() => { document.body.replaceChildren(); context = fakeContext([]); });

const alarms = (props: Partial<MhPlanAlarms> = {}): Promise<MhPlanAlarms> => mount<MhPlanAlarms>('mh-plan-alarms', { ctx: context.ctx, ...props });
const all = <E extends Element = HTMLElement>(layer: MhPlanAlarms, selector: string): E[] => [...layer.shadowRoot!.querySelectorAll<E>(selector)];
const labels = (layer: MhPlanAlarms) => all(layer, 'mh-chip[data-mark]');
const edges = (layer: MhPlanAlarms) => all(layer, 'mh-chip[data-edge]');
const press = (chip: Element): void => chip.shadowRoot!.querySelector<HTMLElement>('button')!.click();
const put = (element: HTMLElement): string[] => ['--_x', '--_y'].map((name) => element.style.getPropertyValue(name));

/** What the rules of the layer say, without the comments. */
const css = (): string => {
  const flat = (styles: unknown): string => (Array.isArray(styles) ? styles.map(flat).join('\n') : String((styles as { cssText?: string }).cssText ?? ''));
  return flat((customElements.get('mh-plan-alarms') as unknown as { styles: unknown }).styles).replace(/\/\*[\s\S]*?\*\//g, '');
};
/** What every rule with exactly this selector says. */
const rule = (selector: string): string => [...css().matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, name]) => name!.trim() === selector).map(([, , says]) => says).join(' ');

describe('an alarm that is in sight', () => {
  test('has a mark on its place, and the label of the dashboard with the words of the header', async () => {
    const marks = [DOOR, SMOKE];
    const layer = await alarms({ marks, places: placed(marks) });
    expect(labels(layer).map((chip) => [chip.tagName, chip.getAttribute('tone'), chip.textContent])).toEqual([['MH-CHIP', 'alert', 'Voordeur · Sabotage'], ['MH-CHIP', 'alert', 'Rookmelder · Rook']]);
    expect(labels(layer).every((chip) => chip.shadowRoot!.querySelector('button.chip.hit') !== null)).toBe(true);
    expect(all(layer, '.mark').map((mark) => [put(mark), mark.getAttribute('aria-hidden'), mark.tagName])).toEqual([[['200px', '100px'], 'true', 'SPAN'], [['600px', '200px'], 'true', 'SPAN']]);
    expect(labels(layer).map(put)).toEqual([['219px', '76px'], ['619px', '176px']]);
  });

  test('is one mark when a device raises two, each with a label', async () => {
    const marks = [DOOR, { ...markOf('door-2', 'Voordeur', 'Klemt', 200, 100, 'door'), point: DOOR.point }];
    const layer = await alarms({ marks, places: placed(marks) });
    expect([all(layer, '.mark').length, labels(layer).map((chip) => chip.textContent)]).toEqual([1, ['Voordeur · Sabotage', 'Voordeur · Klemt']]);
  });

  test('shows only the alarm on a narrow plan; whoever listens hears all of it', async () => {
    const layer = await alarms({ marks: [DOOR], places: placed([DOOR]) });
    const name = labels(layer)[0]!.querySelector('.name')!;
    expect([name.textContent, labels(layer)[0]!.textContent, name.hasAttribute('aria-hidden')]).toEqual(['Voordeur · ', 'Voordeur · Sabotage', false]);
    expect(PLAN_NARROW_MAX_PX).toBe(480);
    // not `display: none`, which would take it from who listens too
    const narrow = css().slice(css().indexOf('@container (width < 480px)'));
    expect(narrow).toMatch(/^@container \(width < 480px\) \{\s*\.name \{[^}]*clip-path: inset\(50%\)/);
    expect(narrow.slice(0, narrow.indexOf('}'))).not.toContain('display');
    expect(rule(':host')).toContain('container-type: inline-size');
  });

  test('opens the window of its device', async () => {
    const layer = await alarms({ marks: [DOOR, SMOKE], places: placed([DOOR, SMOKE]) });
    press(labels(layer)[1]!);
    expect(context.actions.openDevice.mock.calls).toEqual([['smoke']]);
  });

  test('has a line to its mark when its label is not beside it', async () => {
    const marks = [DOOR, HOUSE, SMOKE];
    const places = placed(marks);
    const layer = await alarms({ marks, places });
    const lines = places.flatMap(({ line }) => (line ? [line] : []));
    expect(lines).toHaveLength(2);
    expect(all<SVGLineElement>(layer, 'svg line').map((line) => ['x1', 'y1', 'x2', 'y2'].map((name) => Number(line.getAttribute(name))))).toEqual(lines.map(([from, to]) => [from.x, from.y, to.x, to.y]));
    expect(all(layer, 'svg').map((svg) => [svg.getAttribute('aria-hidden'), svg.namespaceURI])).toEqual([['true', 'http://www.w3.org/2000/svg']]);
  });

  test('has its label under the drawing when there is no room on it', async () => {
    const small: Rect = { x: 0, y: 0, w: 300, h: 60 };
    const marks = [{ ...DOOR, at: { x: 60, y: 30 } }, { ...SMOKE, at: { x: 240, y: 30 } }];
    const places = placed(marks, [], small);
    expect(places.map(({ where }) => where)).toEqual(['below', 'below']);
    const layer = await alarms({ marks, places });
    expect(labels(layer).map(put)).toEqual(places.map(({ at }) => [`${at.x}px`, `${at.y}px`]));
    expect(all(layer, 'svg line')).toHaveLength(2);
  });

  test('is there before its label has a place: at its mark', async () => {
    const layer = await alarms({ marks: [DOOR] });
    expect([labels(layer).map(put), all(layer, '.mark').length]).toEqual([[['200px', '100px']], 1]);
    layer.places = placed([DOOR]);
    await layer.updateComplete;
    expect(labels(layer).map(put)).toEqual([['219px', '76px']]);
  });

  test('says how large its label is to touch, for whoever looks for a place', async () => {
    const layer = await alarms({ marks: [DOOR, SMOKE] });
    labels(layer).forEach((chip, i) => { Object.defineProperty(chip, 'offsetWidth', { value: 150 + i }); Object.defineProperty(chip, 'offsetHeight', { value: 48 }); });
    expect([...layer.sizes()]).toEqual([['door', { w: 150, h: 48 }], ['smoke', { w: 151, h: 48 }]]);
  });
});

describe('an alarm that is out of sight', () => {
  const beyond = [markOf('door', 'Voordeur', 'Sabotage', 900, 100), SMOKE];
  const all4 = [beyond[0]!, markOf('house', 'Huisalarm', 'Inbraak', 1000, 200), markOf('up', 'Zolder', 'Rook', 300, -40), markOf('left', 'Kelder', 'Water', -40, 100), markOf('down', 'Schuur', 'Rook', 300, 400)];

  test('is at the edge by its name, with an arrow; not as a mark', async () => {
    const layer = await alarms({ marks: beyond, places: placed([SMOKE]), edges: edgeLabels(beyond, AREA) });
    const [edge] = edges(layer);
    expect(edges(layer)).toHaveLength(1);
    expect([edge!.getAttribute('tone'), edge!.dataset['edge'], edge!.querySelector('.short')!.textContent, edge!.querySelector('mh-icon')!.getAttribute('name')]).toEqual(['alert', 'right', 'Voordeur', 'chevron_right']);
    expect([labels(layer).map((chip) => chip.dataset['mark']), all(layer, '.mark').length]).toEqual([['smoke'], 1]);
    expect(put(edge!)).toEqual(['800px', '100px']);
  });

  test('says to who listens which alarms they are, and that a tap goes there', async () => {
    const layer = await alarms({ marks: all4, edges: edgeLabels(all4, AREA) });
    const heard = (chip: Element): string => [...chip.children].filter((part) => part.getAttribute('aria-hidden') !== 'true').map((part) => part.textContent!.trim()).filter(Boolean).join(' ');
    expect(edges(layer).map((chip) => [chip.dataset['edge'], heard(chip)])).toEqual([
      ['left', 'Kelder · Water, buiten beeld, ga ernaartoe'],
      ['right', '2 alarmen, Voordeur · Sabotage, Huisalarm · Inbraak, buiten beeld, ga ernaartoe'],
      ['top', 'Zolder · Rook, buiten beeld, ga ernaartoe'],
      ['bottom', 'Schuur · Rook, buiten beeld, ga ernaartoe'],
    ]);
    expect(edges(layer).map((chip) => chip.querySelector('.short')!.textContent)).toEqual(['Kelder', '2 alarmen', 'Zolder', 'Schuur']);
  });

  test('a tap on it reports which one to go to, and opens nothing', async () => {
    const layer = await alarms({ marks: all4, edges: edgeLabels(all4, AREA) });
    const went = record<{ id: string; ids: string[] }>(document.body, 'plan-go');
    press(edges(layer)[1]!);
    press(edges(layer)[0]!);
    expect(went).toEqual([{ id: 'door', ids: ['door', 'house'] }, { id: 'left', ids: ['left'] }]);
    expect(context.actions.openDevice).not.toHaveBeenCalled();
  });

  test('says which room its labels take, so that others stay clear of them', async () => {
    const layer = await alarms({ marks: beyond, edges: edgeLabels(beyond, AREA) });
    layer.getBoundingClientRect = () => new DOMRect(20, 300, 800, 320);
    edges(layer)[0]!.getBoundingClientRect = () => new DOMRect(700, 376, 112, 48);
    expect(layer.taken()).toEqual([{ edge: 'right', label: { x: 680, y: 76, w: 112, h: 48 } }]);
  });

  test('stands where it was slid to along its edge, and at its alarms again without that', async () => {
    const layer = await alarms({ marks: beyond, edges: edgeLabels(beyond, AREA), slid: new Map([['right', 30]]) });
    const along = (): string => edges(layer)[0]!.style.getPropertyValue('--_along');
    expect([along(), ...put(edges(layer)[0]!)]).toEqual(['30px', '800px', '100px']);
    layer.slid = new Map();
    await layer.updateComplete;
    expect(along()).toBe('');
    expect(rule('[data-edge="left"], [data-edge="right"]')).toContain('top: var(--_along, clamp(');
    expect(rule('[data-edge="top"], [data-edge="bottom"]')).toContain('left: var(--_along, clamp(');
  });
});

test('while the plan moves everything goes along that has a place on it, a label and its line with its mark, but not the labels at the edges', async () => {
  // the label of this one is at its left
  const right = markOf('right', 'Schuur', 'Water', 780, 250);
  const marks = [DOOR, HOUSE, right];
  const layer = await alarms({ marks: [...marks, markOf('far', 'Zolder', 'Rook', 900, 20)], places: placed(marks), edges: [{ edge: 'right', ids: ['far'], at: { x: 800, y: 20 } }] });
  expect(layer.goes().map(({ element, of }) => [element.localName === 'mh-chip' ? element.dataset['mark'] : element.localName, of])).toEqual([
    ['span', DOOR.at], ['span', HOUSE.at], ['span', right.at], ['door', DOOR.at], ['house', HOUSE.at], ['right', right.at], ['line', DOOR.at], ['line', HOUSE.at],
  ]);
  // each line with the mark that it begins at
  for (const [i, { x, y }] of [DOOR.at, HOUSE.at].entries()) expect(['x1', 'y1'].map((name) => all<SVGElement>(layer, 'line')[i]!.getAttribute(name))).toEqual([String(x), String(y)]);
});

describe('the keyboard', () => {
  test('comes to every label, or only to the one that was chosen', async () => {
    const marks = [DOOR, SMOKE];
    const layer = await alarms({ marks, places: placed(marks) });
    const stops = (): (string | null)[] => labels(layer).map((chip) => chip.getAttribute('tabindex'));
    expect(stops()).toEqual([null, null]);
    layer.stop = 'smoke';
    await layer.updateComplete;
    expect(stops()).toEqual(['-1', null]);
    layer.stop = '';
    await layer.updateComplete;
    expect(stops()).toEqual(['-1', '-1']);
  });

  test('stays at a label that becomes the one it comes to', async () => {
    const layer = await alarms({ marks: [DOOR, SMOKE], places: placed([DOOR, SMOKE]), stop: '' });
    const smoke = labels(layer).find((chip) => chip.dataset['mark'] === 'smoke')!;
    layer.focusOn('smoke');
    layer.stop = 'smoke';
    await layer.updateComplete;
    // a browser lets go of what has the focus in an element whose tabindex goes
    expect(smoke.getAttribute('tabindex')).toBe('-1');
    smoke.shadowRoot!.querySelector('button')!.blur();
    await layer.updateComplete;
    expect(labels(layer).map((chip) => chip.getAttribute('tabindex'))).toEqual(['-1', null]);
  });

  test('can be brought to a label', async () => {
    const layer = await alarms({ marks: [DOOR, SMOKE], places: placed([DOOR, SMOKE]) });
    expect([layer.focusOn('smoke'), layer.focusOn('gone')]).toEqual([true, false]);
    expect(labels(layer)[1]!.shadowRoot!.activeElement?.tagName).toBe('BUTTON');
  });

  test('keeps the label it is on when another alarm comes or goes', async () => {
    const layer = await alarms({ marks: [DOOR, SMOKE], places: placed([DOOR, SMOKE]) });
    const [, smoke] = labels(layer);
    layer.marks = [SMOKE];
    layer.places = placed([SMOKE]);
    await layer.updateComplete;
    expect(labels(layer)).toEqual([smoke]);
  });
});

describe('the layer itself', () => {
  test('has no name for own CSS anywhere, and hands none on', async () => {
    const layer = await alarms({ marks: [DOOR, HOUSE, markOf('far', 'Zolder', 'Rook', 900, 20)], places: placed([DOOR, HOUSE]), edges: [{ edge: 'right', ids: ['far'], at: { x: 800, y: 20 } }] });
    const every = (root: ParentNode): Element[] => [...root.querySelectorAll('*')].flatMap((one) => [one, ...(one.shadowRoot ? every(one.shadowRoot) : [])]);
    const found = [layer, ...every(layer.shadowRoot!)];
    expect(found.length).toBeGreaterThan(12);
    expect(found.filter((one) => one.hasAttribute('part') || one.hasAttribute('exportparts'))).toEqual([]);
    // measured places go through the CSSOM of the elements that have one, nothing is written as an attribute in the template
    expect(all(layer, 'svg [style], svg[style]')).toEqual([]);
  });

  test('lets a finger through everywhere but on its labels', () => {
    expect(rule(':host')).toContain('pointer-events: none');
    expect(rule('mh-chip')).toContain('pointer-events: auto');
    expect(css().match(/pointer-events/g)).toHaveLength(2);
  });

  test('draws nothing around the section: no border, tint or shadow of its own', () => {
    expect(rule(':host')).not.toMatch(/background|border(?!-box)|outline|box-shadow|opacity|filter/);
  });

  test('lies on top as a layer of its own, and its labels are as large to touch as they have to be', () => {
    expect(rule(':host')).toContain('isolation: isolate');
    expect(rule('mh-chip')).toMatch(/height: var\(--target-min\)/);
    expect(rule('mh-chip')).toMatch(/min-width: var\(--target-min\)/);
  });

  test('is empty without an alarm', async () => {
    const layer = await alarms();
    expect(layer.shadowRoot!.querySelectorAll('mh-chip, .mark, svg')).toHaveLength(0);
    const { ctx: _ctx, ...bare } = { ctx: null as UiContext | null };
    expect((await mount<MhPlanAlarms>('mh-plan-alarms', bare)).shadowRoot!.children.length).toBe(0);
  });
});
