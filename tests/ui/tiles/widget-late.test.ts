// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import '../../../src/ui/tiles/index';
import { NOTHING_FREE } from '../../../src/theme/css/free-places';
import type { BoxContext } from '../../../src/ui/app/context';
import { PLAIN_BOX } from '../../../src/ui/own-css';
import { inside, settle } from '../../helpers/mount';
import { structure } from '../../helpers/structure';
import { widgetTile } from '../../helpers/every-widget';

// What own CSS needs to draw a widget is a file that is fetched for it. A file of its own, for here it is not there yet.

let arrive = (): void => {};
const asked = vi.fn();
vi.mock('../../../src/ui/tiles/widget-inside', async (original) => {
  asked();
  await new Promise<void>((resolve) => { arrive = resolve; });
  return original();
});
afterEach(() => { document.body.replaceChildren(); });

const freeing: BoxContext = { ...PLAIN_BOX, version: 2, cssKey: 'css', house: true, free: { ...NOTHING_FREE, tile: 'all' } };

test('until what own CSS draws a widget with is there the plain widget stays, all of it, and nothing is asked for without own CSS', async () => {
  await widgetTile('people');
  await widgetTile('people', { box: { ...freeing, version: 1 } });
  await widgetTile('people', { box: { ...freeing, free: NOTHING_FREE } });
  expect(asked).not.toHaveBeenCalled();
  const drawn = new Map<string, HTMLElement>();
  for (const widget of ['people', 'care', 'mood']) {
    const plain = (await widgetTile(widget, { box: { ...freeing, free: NOTHING_FREE } })).tile;
    const { tile } = await widgetTile(widget, { box: freeing });
    expect([widget, structure(tile)]).toEqual([widget, structure(plain)]);
    expect([widget, tile.state]).toEqual([widget, plain.state]);
    drawn.set(widget, tile);
  }
  await vi.waitFor(() => expect(asked).toHaveBeenCalledTimes(1));
  const people = drawn.get('people')! as Awaited<ReturnType<typeof widgetTile>>['tile'];
  const face = inside(drawn.get('mood')!, 'mh-mood-face');
  inside(people, 'button').focus();
  arrive();
  await vi.waitFor(() => expect([...drawn.values()].map((tile) => tile.shadowRoot!.querySelectorAll('.inside').length)).toEqual([1, 1, 1]));
  await settle(people);
  // the one button there is keeps the focus, and what is used is the same as before
  expect([people.shadowRoot!.querySelectorAll('button').length, people.shadowRoot!.activeElement?.localName]).toEqual([1, 'button']);
  expect(inside(drawn.get('mood')!, 'mh-mood-face')).toBe(face);
  await vi.waitFor(() => expect(face.shadowRoot!.querySelectorAll('.drawn').length).toBe(1));
});
