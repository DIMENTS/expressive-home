// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest';
import '../../../src/ui/parts/icon';
import type { MhIcon } from '../../../src/ui/parts/icon';
import { iconSetState, useIconSet } from '../../../src/ui/icons/active';
import { ICONS } from '../../../src/ui/icons/icons';
import type { IconSet } from '../../../src/ui/icons/sets/types';
import { DRAWINGS as LUCIDE } from '../../../src/ui/icons/sets/lucide';
import { DRAWINGS as PHOSPHOR } from '../../../src/ui/icons/sets/phosphor';
import { DRAWINGS as TABLER } from '../../../src/ui/icons/sets/tabler';
import { FakeImage } from '../../helpers/fake-image';

afterEach(() => { document.body.replaceChildren(); useIconSet(null); vi.unstubAllGlobals(); });

async function mount(name: string): Promise<MhIcon> {
  const icon = document.createElement('mh-icon') as MhIcon;
  icon.setAttribute('name', name);
  document.body.append(icon);
  await icon.updateComplete;
  return icon;
}

test('mh-icon shows the outline by default and the fill when asked', async () => {
  const icon = await mount('lightbulb');
  expect(icon.shadowRoot!.querySelectorAll('svg')).toHaveLength(2);
  expect(icon.hasAttribute('filled')).toBe(false);
  icon.filled = true;
  await icon.updateComplete;
  expect(icon.hasAttribute('filled')).toBe(true);
  expect(icon.getAttribute('aria-hidden')).toBe('true');
});

test('mh-icon is hidden from screen readers', async () => {
  const icon = await mount('home');
  expect(icon.getAttribute('aria-hidden')).toBe('true');
});

test('mh-icon follows a change of name', async () => {
  const icon = await mount('home');
  const before = icon.shadowRoot!.innerHTML;
  icon.name = 'cloud';
  await icon.updateComplete;
  expect(icon.shadowRoot!.innerHTML).not.toBe(before);
});

test('an unknown name shows the neutral icon instead of failing', async () => {
  const icon = await mount('no_such_icon');
  expect(icon.shadowRoot!.querySelectorAll('svg')).toHaveLength(2);
});

/** What is drawn in something, without the marks of the library that draws it. */
const inside = (from: Element | ShadowRoot | null): string => from!.innerHTML.replace(/<!--.*?-->/g, '');
const drawn = (icon: MhIcon): string => inside(icon.shadowRoot);
/** The same as the browser writes it. */
const written = (markup: string): string => {
  const box = document.createElement('div');
  box.innerHTML = markup;
  return box.innerHTML;
};
/** The same of what stands inside a drawing: only there is a shape a shape. */
const shapes = (markup: string): string => written(`<svg>${markup}</svg>`).replace(/^<svg>|<\/svg>$/g, '');
const span = (icon: MhIcon, name: string): Element | null => icon.shadowRoot!.querySelector(`span.${name}`);
async function whenIn(...sets: IconSet[]): Promise<void> {
  await vi.waitFor(() => { expect(sets.map(iconSetState)).toEqual(sets.map(() => 'ready')); });
}

test('as long as nobody chose anything, an icon is the two drawings of Material on top of each other and nothing else', async () => {
  for (const name of ['lightbulb', 'add', 'lock_open'] as const) {
    const icon = await mount(name);
    const { outline, fill } = ICONS[name];
    expect(drawn(icon)).toBe(written(`<span class="outline">${outline}</span><span class="fill">${fill}</span>`));
    expect(icon.getAttributeNames().sort()).toEqual(['aria-hidden', 'name']);
    expect(icon.shadowRoot!.adoptedStyleSheets.length).toBe((icon.constructor as typeof MhIcon).elementStyles.length);
  }
});

describe('with a set of icons', () => {
  test('all icons on the page change by themselves once the set is in, and back at once', async () => {
    const icons = [await mount('lightbulb'), await mount('lock')];
    const before = icons.map(drawn);
    useIconSet('tabler');
    await whenIn('tabler');
    await Promise.all(icons.map((icon) => icon.updateComplete));
    for (const [nth, name] of (['lightbulb', 'lock'] as const).entries()) {
      const [line, fill] = TABLER.icons[name]!;
      expect(inside(span(icons[nth]!, 'outline'))).toContain(shapes(line));
      expect(inside(span(icons[nth]!, 'fill'))).toContain(shapes(fill!));
      // only the first is drawn with a pen
      expect([...icons[nth]!.shadowRoot!.querySelectorAll('.line')]).toEqual([span(icons[nth]!, 'outline')]);
    }
    useIconSet(null);
    await Promise.all(icons.map((icon) => icon.updateComplete));
    expect(icons.map(drawn)).toEqual(before);
  });

  test('a set of solid shapes has none that is drawn with a pen', async () => {
    useIconSet('phosphor');
    const icon = await mount('lightbulb');
    await whenIn('phosphor');
    await icon.updateComplete;
    expect(inside(span(icon, 'outline'))).toContain(shapes(PHOSPHOR.icons.lightbulb![0]));
    expect(inside(span(icon, 'fill'))).toContain(shapes(PHOSPHOR.icons.lightbulb![1]!));
    expect(span(icon, 'line')).toBeNull();
  });

  test('an icon without a solid drawing stays the same one when it is on, and does not fade into itself', async () => {
    useIconSet('lucide');
    const icon = await mount('lightbulb');
    await whenIn('lucide');
    await icon.updateComplete;
    const off = drawn(icon);
    expect(icon.shadowRoot!.querySelectorAll('svg')).toHaveLength(1);
    expect(inside(span(icon, 'line'))).toContain(shapes(LUCIDE.icons.lightbulb![0]));
    expect([span(icon, 'outline'), span(icon, 'fill')]).toEqual([null, null]);
    icon.filled = true;
    await icon.updateComplete;
    expect(drawn(icon)).toBe(off);
    expect(icon.hasAttribute('filled')).toBe(true);
  });

  test('one icon can be of another set than the page, or stay the one of Material', async () => {
    useIconSet('lucide');
    const [plain, other] = [await mount('lock'), await mount('lock')];
    plain.set = 'material';
    other.setAttribute('set', 'tabler');
    await whenIn('lucide');
    await Promise.all([plain.updateComplete, other.updateComplete]);
    await whenIn('tabler');
    await other.updateComplete;
    expect(inside(span(plain, 'outline'))).toBe(written(ICONS.lock.outline));
    expect(inside(span(other, 'outline'))).toContain(shapes(TABLER.icons.lock![0]));
    useIconSet(null);
    await Promise.all([plain.updateComplete, other.updateComplete]);
    expect(inside(span(other, 'outline'))).toContain(shapes(TABLER.icons.lock![0]));
    other.set = null;
    await other.updateComplete;
    expect(drawn(other)).toBe(drawn(plain));
  });

  test('an icon that left the page does not listen any more, and is right again when it comes back', async () => {
    useIconSet('tabler');
    await whenIn('tabler');
    const icon = await mount('home');
    const before = drawn(icon);
    const asked = vi.spyOn(icon, 'requestUpdate');
    icon.remove();
    useIconSet(null);
    await icon.updateComplete;
    expect(asked).not.toHaveBeenCalled();
    expect(drawn(icon)).toBe(before);
    document.body.append(icon);
    await icon.updateComplete;
    expect(inside(span(icon, 'outline'))).toBe(written(ICONS.home.outline));
  });

  test('an icon draws again only when it became another one', async () => {
    useIconSet('tabler');
    await whenIn('tabler');
    const missing = await mount('curtains');
    expect(TABLER.icons.curtains).toBeUndefined();
    const asked = vi.spyOn(missing, 'requestUpdate');
    useIconSet(null);
    useIconSet('tabler');
    expect(asked).not.toHaveBeenCalled();
  });
});

describe('with a file of the house', () => {
  let nth = 0;
  /** An address of its own for each test: what came in once stays on the page. */
  const address = (): string => `http://192.0.2.1:8790/api/file/${(nth += 1)}`;
  const pictures = (): void => { FakeImage.made = []; vi.stubGlobal('Image', FakeImage); };
  const ownSheets = (icon: MhIcon): CSSStyleSheet[] => icon.shadowRoot!.adoptedStyleSheets.slice((icon.constructor as typeof MhIcon).elementStyles.length);

  test('it is cut out of the colour of the text with a sheet that all icons of that file share, and is the ordinary icon until it is there', async () => {
    pictures();
    const icons = [await mount('lightbulb'), await mount('lamp')];
    const [before, at] = [drawn(icons[0]!), address()];
    for (const icon of icons) icon.file = { address: at, colours: false };
    await Promise.all(icons.map((icon) => icon.updateComplete));
    expect(drawn(icons[0]!)).toBe(before);
    expect(FakeImage.asked()).toEqual([at]);
    FakeImage.made[0]!.onload!();
    await Promise.all(icons.map((icon) => icon.updateComplete));
    for (const icon of icons) {
      expect(drawn(icon)).toBe('<span class="mask"></span>');
      expect(ownSheets(icon)).toHaveLength(1);
      expect(ownSheets(icon)[0]!.cssRules[0]!.cssText).toContain(at);
      expect(icon.getAttribute('aria-hidden')).toBe('true');
    }
    expect(ownSheets(icons[0]!)[0]).toBe(ownSheets(icons[1]!)[0]);
    // on or off, it is the same file
    icons[0]!.filled = true;
    await icons[0]!.updateComplete;
    expect(drawn(icons[0]!)).toBe('<span class="mask"></span>');
    icons[0]!.file = null;
    await icons[0]!.updateComplete;
    expect([drawn(icons[0]!), ownSheets(icons[0]!)]).toEqual([before, []]);
  });

  test('another file takes the place of the one before, and leaves none of its sheets', async () => {
    pictures();
    const icon = await mount('lightbulb');
    const [sun, moon] = [address(), address()];
    for (const at of [sun, moon]) {
      icon.file = { address: at, colours: false };
      await icon.updateComplete;
      FakeImage.made.at(-1)!.onload!();
      await icon.updateComplete;
      expect(ownSheets(icon).map((sheet) => sheet.cssRules[0]!.cssText.includes(at))).toEqual([true]);
    }
  });

  test('with its own colours it is a picture that is not named', async () => {
    pictures();
    const icon = await mount('lightbulb');
    const at = address();
    icon.file = { address: at, colours: true };
    await icon.updateComplete;
    FakeImage.made[0]!.onload!();
    await icon.updateComplete;
    const [img, ...more] = icon.shadowRoot!.children;
    expect([img!.localName, img!.getAttribute('src'), img!.getAttribute('alt'), more]).toEqual(['img', at, '', []]);
    // asked for as it was fetched, or a browser fetches it once more; and it does not come along with a drag of its tile
    expect([img!.getAttribute('crossorigin'), img!.getAttribute('draggable')]).toEqual(['anonymous', 'false']);
    expect(ownSheets(icon)).toEqual([]);
  });

  test('without an address, or when it does not load, it is the ordinary icon', async () => {
    pictures();
    const icon = await mount('lightbulb');
    const before = drawn(icon);
    for (const colours of [false, true]) {
      icon.file = { address: null, colours };
      await icon.updateComplete;
      expect([drawn(icon), FakeImage.made]).toEqual([before, []]);
    }
    for (const colours of [false, true]) {
      icon.file = { address: address(), colours };
      await icon.updateComplete;
      FakeImage.made.at(-1)!.onerror!();
      await icon.updateComplete;
      expect(drawn(icon)).toBe(before);
    }
    useIconSet('tabler');
    await whenIn('tabler');
    await icon.updateComplete;
    expect(inside(span(icon, 'outline'))).toContain(shapes(TABLER.icons.lightbulb![0]));
  });

  test('it goes before the set of the page, and what is written in it never becomes a part of the page', async () => {
    pictures();
    useIconSet('tabler');
    await whenIn('tabler');
    const icon = await mount('lightbulb');
    const at = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script></svg>';
    for (const colours of [false, true]) {
      icon.file = { address: at, colours };
      await icon.updateComplete;
      FakeImage.made.at(-1)!.onload!();
      await icon.updateComplete;
      expect(icon.shadowRoot!.querySelectorAll('svg, script')).toHaveLength(0);
      expect(icon.shadowRoot!.querySelectorAll('[style], [onload]')).toHaveLength(0);
    }
  });
});
