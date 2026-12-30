// @vitest-environment happy-dom
import { html } from 'lit';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { addShape, setCorner, setPart, swapKind } from '../../../../src/plan/draw';
import type { PlanOutline, PlanPoint } from '../../../../src/plan/types';
import type { ChoiceBase } from '../../../../src/ui/parts/choice-group';
import { renderedText } from '../../../helpers/deep';
import { aFloor, aSpot } from '../../../helpers/plans';
import { FLOOR, lampTile, planEditor, type EditorWay } from '../../../helpers/plan-editor';

// What every part of the panel with a file of its own can rely on, with parts that are only for this.

const trial = vi.hoisted(() => ({ outlines: [] as unknown[] }));

vi.mock('../../../../src/ui/panels/plan-parts/shape-part', async () => {
  const { changed, PlanPanelPart: Base } = await import('../../../../src/ui/panels/plan-parts/part');
  class ShapePart extends Base {
    override render() {
      const { now, floor, thing } = this;
      if (!now || !thing || thing.kind === 'point') return html``;
      const swap = () => { this.tell('plan-draw', { drawn: swapKind(now.view, floor, thing, 'Berging', now.spots), said: 'Omgezet.' }); };
      const full = () => { this.tell('plan-draw', { drawn: addShape(now.view, floor, [[0, 0], [5, 5], [10, 10]], 'thin', now.spots) }); };
      return html`<button id="swap" @click=${swap}>${thing.kind}</button><button id="wrong" @click=${full}></button>
        <button id="mark" @click=${() => { this.tell('plan-mark', { corner: 2, area: { x: 0, y: 0, w: 10, h: 10 } }); }}></button>
        ${this.fields.number('Zijde', 7, (from, value) => changed(from, setCorner(from.view, floor, thing, 0, [value, 100], from.spots)))}`;
    }
  }
  customElements.define('mh-plan-shape-part', ShapePart);
  return {};
});
vi.mock('../../../../src/ui/panels/plan-parts/door-part', async () => {
  const { changed, PlanPanelPart: Base } = await import('../../../../src/ui/panels/plan-parts/part');
  class DoorPart extends Base {
    override render() {
      const { floor, thing } = this;
      return this.fields.number('Deurbreedte', 60, (from, value) => (thing?.kind === 'door' ? changed(from, setPart(from.view, floor, thing, { width: value }, from.spots)) : 'gone'), floor === 'f-none');
    }
  }
  customElements.define('mh-plan-door-part', DoorPart);
  return {};
});
vi.mock('../../../../src/ui/panels/plan-parts/spot-area', async () => {
  const { PlanPanelPart: Base } = await import('../../../../src/ui/panels/plan-parts/part');
  class SpotArea extends Base {
    override render() {
      const pick = (area: PlanOutline | undefined) => () => { this.tell('plan-spot', { change: { look: 'area', area } }); };
      const light = () => { this.tell('plan-mark', { area: { x: 0, y: 0, w: 10, h: 10 } }); };
      return html`<button id="area" @click=${pick({ x: 100, y: 40, w: 400, h: 320 })} @focus=${light}>${this.point?.id}</button><button id="same" @click=${pick(undefined)}></button>
        <button id="own" @click=${() => { this.tell('plan-outline', { done: (points: unknown) => { trial.outlines.push(points); } }); }}></button>`;
    }
  }
  customElements.define('mh-plan-spot-area', SpotArea);
  return { SPOT_AREA: true };
});
vi.mock('../../../../src/ui/panels/plan-parts/spot-text', async () => {
  const { PlanPanelPart: Base } = await import('../../../../src/ui/panels/plan-parts/part');
  class SpotText extends Base {
    override render() {
      return html`<button id="label" @click=${() => { this.tell('plan-spot', { change: { label: { text: 'Bij het bed' } }, group: 'label' }); }}></button>`;
    }
  }
  customElements.define('mh-plan-spot-text', SpotText);
  return { SPOT_TEXT: true };
});
// nothing draws an outline here
vi.mock('../../../../src/ui/panels/plan-tools/shape', () => ({ shapeTool: null }));
vi.mock('../../../../src/ui/panels/plan-parts/link-rooms', async () => {
  const { PlanPanelPart: Base } = await import('../../../../src/ui/panels/plan-parts/part');
  class LinkRooms extends Base {
    static override properties = { list: { type: Boolean } };
    declare list: boolean;
    override render() {
      const go = () => { this.dispatchEvent(new CustomEvent('plan-link', { detail: { list: !this.list }, bubbles: true, composed: true })); };
      const light = () => { this.tell('plan-mark', { area: { x: 0, y: 0, w: 10, h: 10 } }); };
      return html`<button id="link" @click=${go} @focus=${light}>${this.list ? 'Terug' : 'Koppelen'}</button>`;
    }
    override focus() { this.renderRoot.querySelector('button')!.focus(); }
  }
  customElements.define('mh-plan-link-rooms', LinkRooms);
  return {};
});

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); trial.outlines.length = 0; });
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const L: PlanPoint[] = [[300, 100], [600, 100], [600, 180], [440, 180], [440, 300], [300, 300]];
const AT = { lamp: [228, 60], room: [350, 330], door: [500, 190], text: [820, 200] } satisfies Record<string, PlanPoint>;
async function chosen(on: PlanPoint | null, way: EditorWay = {}) {
  const s = await planEditor(way);
  if (on) await s.tap(on);
  const labelled = (label: string) => s.all('mh-text-field').find((field) => (field as unknown as { label: string }).label === label);
  const group = (label: string) => s.all('mh-choice-group, mh-radio-list').find((one) => (one as ChoiceBase).label === label) as ChoiceBase | undefined;
  return {
    ...s, group, labelled,
    type: async (label: string, ...texts: string[]) => {
      const input = labelled(label)!.shadowRoot!.querySelector('input')!;
      for (const text of texts) {
        input.value = text;
        input.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }));
        await s.settled();
      }
    },
    value: (label: string) => labelled(label)!.shadowRoot!.querySelector('input')!.value,
    pick: (label: string, option: string) => s.click([...group(label)!.shadowRoot!.querySelectorAll<HTMLElement>('[role="radio"]')].find((one) => renderedText(one).trim() === option)),
  };
}
/** The names of the parts and the sections of the panel, from top to bottom. */
const order = (s: Awaited<ReturnType<typeof chosen>>) => [...s.all('mh-plan-props')[0]!.shadowRoot!.children]
  .flatMap((one) => (one.localName.startsWith('mh-plan-') ? [one.localName] : one.localName === 'section' ? [one.querySelector('h3')!.textContent!.trim()] : []));

describe('a part with a file of its own', () => {
  test('stands in its place in the panel of what it is for', async () => {
    const shape = await chosen([400, 140], { plan: { floors: [aFloor('f-in', { shapes: [{ id: 's-2', shape: { points: L }, line: 'thin' }] })] } });
    expect(order(shape)).toEqual(['mh-plan-shape-part', 'Plek']);
    expect(order(await chosen(AT.text)).slice(0, 2)).toEqual(['mh-plan-words-part', 'Plek']);
    expect(order(await chosen(AT.door)).slice(0, 2)).toEqual(['mh-plan-door-part', 'Welk contact tekent hem open']);
    const room = order(await chosen(AT.room, { plan: { floors: [FLOOR({ shapes: [], items: [] })] } }));
    expect([room.at(-1), room.indexOf('mh-plan-link-rooms') > room.indexOf('Kamer van Homey')]).toEqual(['mh-plan-shape-part', true]);
  });

  test('tells what it did to the drawing, and what that made is chosen from then on', async () => {
    const s = await chosen([400, 140], { plan: { floors: [aFloor('f-in', { shapes: [{ id: 's-2', shape: { points: L }, line: 'thin' }] })] } });
    await s.click(s.one('#swap'));
    expect([s.floor().rooms.map(({ name, shape }) => [name, shape]), s.floor().shapes, s.edits.length, s.said()]).toEqual([[['Berging', { points: L }]], [], 1, 'Omgezet.']);
    expect([s.chosen(), s.one('#swap').textContent]).toEqual([[s.floor().rooms[0]!.id], 'room']);
  });

  test('says in the bar why it cannot be', async () => {
    const s = await chosen([400, 140], { plan: { floors: [aFloor('f-in', { shapes: [{ id: 's-2', shape: { points: L }, line: 'thin' }] })] } });
    await s.click(s.one('#wrong'));
    expect([s.edits, s.said(), s.chosen()]).toEqual([[], 'Zet minstens drie hoeken die niet op één lijn liggen.', ['s-2']]);
  });

  test('has fields that are one step back, counted from before the first key', async () => {
    const s = await chosen(AT.door);
    // on the way to 80 there is an 8, which is made as narrow as a door can be
    await s.type('Deurbreedte', '8', '80');
    const { y1, y2 } = s.floor().doors[0]!;
    expect([y2 - y1, (y1 + y2) / 2, s.value('Deurbreedte'), new Set(s.edits.map(({ group }) => group))]).toEqual([80, 190, '80', new Set(['plan:field:o-1:Deurbreedte'])]);
    await s.type('Deurbreedte', 'x');
    expect(s.labelled('Deurbreedte')!.getAttribute('state')).toBe('error');
    s.labelled('Deurbreedte')!.dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true }));
    await s.settled();
    expect([s.value('Deurbreedte'), s.labelled('Deurbreedte')!.hasAttribute('disabled')]).toEqual(['60', false]);
  });

  test('can light something up in the drawing, until something else is chosen', async () => {
    const s = await chosen([400, 140], { plan: { floors: [aFloor('f-in', { shapes: [{ id: 's-2', shape: { points: L }, line: 'thin' }] })] } });
    const lit = () => [s.all('.outline.marked').map((path) => path.getAttribute('d')), s.all('.corner').flatMap((corner, i) => (corner.classList.contains('marked') ? [i] : []))];
    expect(lit()).toEqual([[], []]);
    await s.click(s.one('#mark'));
    expect(lit()).toEqual([['M0 0L10 0L10 10L0 10Z'], [2]]);
    await s.tap([900, 390]);
    await s.tap([400, 140]);
    expect(lit()).toEqual([[], []]);
  });

  test('lights nothing up any more when the panel is closed, or when it is not there any longer itself', async () => {
    const s = await chosen([400, 140], { plan: { floors: [aFloor('f-in', { shapes: [{ id: 's-2', shape: { points: L }, line: 'thin' }] })] } });
    const lit = () => s.all('.outline.marked').length;
    await s.click(s.one('#mark'));
    await s.click(s.button('Sluiten'));
    expect([s.chosen(), lit()]).toEqual([[], 0]);
    const lamp = await chosen(AT.lamp);
    await lamp.pick('Toon als', 'Vlak');
    lamp.one('#area').focus();
    await lamp.settled();
    expect(lamp.all('.outline.marked')).toHaveLength(1);
    await lamp.pick('Toon als', 'Icoon');
    expect([lamp.chosen(), lamp.all('.outline.marked')]).toEqual([['t-left@0'], []]);
  });

  test('lights nothing up any more when all of the panel is gone: folded on a phone, or with something else in its place', async () => {
    const phone = await chosen([400, 140], { props: { phone: true }, plan: { floors: [aFloor('f-in', { shapes: [{ id: 's-2', shape: { points: L }, line: 'thin' }] })] } });
    const fold = async () => { await phone.click(phone.one('.peek')); };
    await fold();
    await phone.click(phone.one('#mark'));
    expect(phone.all('.outline.marked')).toHaveLength(1);
    await fold();
    expect([phone.chosen(), phone.all('mh-plan-props'), phone.all('.outline.marked'), phone.all('.corner.marked')]).toEqual([['s-2'], [], [], []]);
    await fold();
    expect([phone.all('mh-plan-props').length, phone.all('.outline.marked')]).toEqual([1, []]);
    document.body.replaceChildren();
    const s = await chosen(null);
    s.one('#link').focus();
    await s.settled();
    expect(s.all('.outline.marked')).toHaveLength(1);
    await s.click(s.button('Ondergrond'));
    expect([s.all('#link'), s.all('.outline.marked')]).toEqual([[], []]);
  });

  test('keeps what it lit up while that stays what is chosen', async () => {
    const s = await chosen([400, 140], { plan: { floors: [aFloor('f-in', { shapes: [{ id: 's-2', shape: { points: L }, line: 'thin' }] })] } });
    await s.click(s.one('#mark'));
    await s.drag([400, 140], [420, 140]);
    await s.drop([420, 140]);
    expect([s.edits.length, s.all('.corner.marked')]).toMatchObject([1, [expect.anything()]]);
  });

  test('forgets what was typed as soon as it is about something else', async () => {
    const other = { id: 'o-2', kind: 'door' as const, x1: 100, y1: 160, x2: 100, y2: 220, hinge: 'start' as const, side: 1 as const };
    const s = await chosen(AT.door, { plan: { floors: [FLOOR({ doors: [...FLOOR().doors, other] })] } });
    await s.type('Deurbreedte', 'x');
    await s.tap([100, 190]);
    expect([s.chosen(), s.value('Deurbreedte'), s.labelled('Deurbreedte')!.hasAttribute('state')]).toEqual([['o-2'], '60', false]);
  });

  test('has the first field, before those of the panel itself', async () => {
    const s = await chosen(AT.door);
    await (s.all('mh-plan-props')[0] as unknown as { toField(): Promise<void> }).toField();
    const field = s.labelled('Deurbreedte')!;
    expect(field.shadowRoot!.activeElement).toBe(field.shadowRoot!.querySelector('input'));
  });
});

describe('an area, and a text of ones own', () => {
  const LAMP = (at = {}): EditorWay => ({ tiles: [lampTile('t-left', 'left', [aSpot({ x: 228, y: 60, look: 'icon', ...at })])] });
  const looks = (s: Awaited<ReturnType<typeof chosen>>) => s.group('Toon als')!.options.map(({ label }) => label);

  test('is something to choose from, and only stored when there is one', async () => {
    const s = await chosen(AT.lamp, LAMP());
    expect([looks(s), s.all('#area'), s.group('Grootte') === undefined]).toEqual([['Punt', 'Icoon', 'Vlak', 'Waarde'], [], false]);
    await s.pick('Toon als', 'Vlak');
    expect([s.edits, s.group('Toon als')!.value, s.one('#area').textContent, s.group('Grootte'), order(s).includes('Licht')]).toEqual([[], 'area', 't-left@0', undefined, false]);
    const button = s.one('#area');
    button.focus();
    await s.click(button);
    // the button that took it is still there, with the focus
    expect([s.one('#area') === button, s.one('mh-plan-spot-area').shadowRoot!.activeElement === button]).toEqual([true, true]);
    expect(s.stored().tiles[0]!.at![0]).toMatchObject({ look: 'area', area: { x: 100, y: 40, w: 400, h: 320 } });
    expect(s.group('Toon als')!.value).toBe('area');
    await s.pick('Toon als', 'Punt');
    expect([s.stored().tiles[0]!.at![0]!.look, s.stored().tiles[0]!.at![0]!.area, s.group('Grootte') === undefined, order(s).includes('Licht'), s.edits.length]).toEqual(['dot', undefined, false, true, 2]);
  });

  test('that nothing came of is not chosen any more', async () => {
    const s = await chosen(AT.lamp, LAMP());
    await s.pick('Toon als', 'Vlak');
    await s.click(s.one('#same'));
    expect(s.group('Toon als')!.value).toBe(s.stored().tiles[0]!.at![0]!.look);
    await s.pick('Toon als', 'Icoon');
    await s.pick('Toon als', 'Vlak');
    await s.tap([900, 390]);
    await s.tap(AT.lamp);
    expect(s.group('Toon als')!.value).toBe('icon');
  });

  test('cannot be drawn as long as nothing draws', async () => {
    const s = await chosen(AT.lamp, LAMP());
    await s.pick('Toon als', 'Vlak');
    await s.click(s.one('#own'));
    expect(trial.outlines).toEqual([null]);
  });

  test('a text of ones own is there instead of the others', async () => {
    const s = await chosen(AT.lamp, LAMP());
    expect(s.group('Tekst eronder')!.options.map(({ label }) => label).at(-1)).toBe('Eigen tekst');
    await s.pick('Tekst eronder', 'Eigen tekst');
    expect([s.edits, s.group('Tekst eronder')!.value]).toEqual([[], 'own']);
    await s.click(s.one('#label'));
    expect([s.stored().tiles[0]!.at![0]!.label, s.edits[0]!.group, s.group('Tekst eronder')!.value]).toEqual([{ text: 'Bij het bed' }, 'label', 'own']);
    await s.pick('Tekst eronder', 'Niets');
    expect([s.stored().tiles[0]!.at![0]!.label, s.stored().tiles[0]!.at![0]!.text, s.group('Tekst eronder')!.value]).toEqual([undefined, 'none', 'none']);
  });
});

describe('linking the rooms', () => {
  test('is offered beside a plan with nothing chosen, and takes the place of what is not on it', async () => {
    const s = await chosen(null);
    expect([s.all('#link').map((button) => button.textContent), s.all('.chip').length > 0]).toEqual([['Koppelen'], true]);
    await s.click(s.one('#link'));
    expect([s.one('#link').textContent, s.all('.chip')]).toEqual(['Terug', []]);
    await s.click(s.one('#link'));
    expect(s.all('.chip').length).toBeGreaterThan(0);
    await s.tap(AT.lamp);
    expect(s.all('#link')).toEqual([]);
  });

  test('and in the panel of a room, with the focus back on it', async () => {
    const s = await chosen(AT.room, { plan: { floors: [FLOOR({ shapes: [], items: [] })] } });
    await s.click(s.one('#link'));
    expect([s.one('#link').textContent, s.all('mh-text-field')]).toEqual(['Terug', []]);
    await s.click(s.one('#link'));
    expect([s.one('#link').textContent, s.all('mh-text-field').length > 0]).toEqual(['Koppelen', true]);
    const link = s.all('mh-plan-link-rooms')[0]!;
    expect(link.shadowRoot!.activeElement).toBe(s.one('#link'));
  });
});
