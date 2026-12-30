import type { Page } from '@playwright/test';

/** Texts outside the padding of their block; what an ancestor cuts off does not stick out. */
export const sticksOut = (page: Page) => page.evaluate(() => {
  const found = new Set<string>();
  const walk = (root: ParentNode): void => {
    for (const element of root.querySelectorAll<HTMLElement>('*')) {
      if (element.shadowRoot) walk(element.shadowRoot);
      if (![...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== '')) continue;
      const block = element.closest<HTMLElement>('.stat, .cell, .tile, .main');
      if (!block || element.offsetWidth === 0 || getComputedStyle(element).visibility === 'hidden') continue;
      const box = block.getBoundingClientRect();
      const style = getComputedStyle(block);
      const [left, right] = [box.left + parseFloat(style.paddingLeft), box.right - parseFloat(style.paddingRight)];
      const range = document.createRange();
      range.selectNodeContents(element);
      for (const rect of range.getClientRects()) {
        let [from, to] = [rect.left, rect.right];
        for (let up: HTMLElement | null = element; up && up !== block; up = up.parentElement) {
          if (getComputedStyle(up).overflowX === 'visible') continue;
          const cut = up.getBoundingClientRect();
          [from, to] = [Math.max(from, cut.left), Math.min(to, cut.right)];
        }
        if (to > right + 1 || from < left - 1) found.add(`${block.className}: ${element.textContent!.trim().slice(0, 30)} by ${Math.round(Math.max(to - right, left - from))}px`);
      }
    }
  };
  walk(document);
  return [...found];
});

/** Adds a section of widgets at the top of the open dashboard, as a laptop would: single, and the weather with its days wide. */
export const addWidgets = (page: Page) => page.evaluate(() => {
  const app = document.querySelector('mh-app') as unknown as { controller: { edit(change: unknown): void }; state: { boardId: string } };
  const widgets: [string, Record<string, unknown>, 'single' | 'wide'][] = [
    ['clock', {}, 'single'], ['note', { title: 'Boodschappen', text: 'Melk, brood, kaas en een heel lange regel die niet in één keer past', accent: false }, 'single'],
    ['weather', {}, 'single'], ['weather', { days: true }, 'wide'], ['energy', {}, 'single'], ['calendar', {}, 'single'], ['countdown', { title: 'Vakantie', date: '2027-07-01' }, 'single'],
  ];
  const tiles = widgets.map(([widget, settings, size], index) => {
    const id = `w-${index}`;
    return { id, spec: { kind: 'widget', id, size, widget, settings }, size, label: null, icon: null, source: 'device' };
  });
  app.controller.edit({ type: 'add-section', dashboardId: app.state.boardId, section: { id: 'own:widgets', kind: 'own', column: 'left', name: 'Widgets', icon: null, tiles, hero: null }, index: 0 });
});

/**
 * Makes every tile on the open dashboard wide on a phone, as a tap in "Tegels breder of smaller" would, and gives the
 * kinds of tile there are.
 */
export const everyTileWide = (page: Page) => page.evaluate(() => {
  type Tile = HTMLElement & { spec: { id: string; kind: string } };
  const app = document.querySelector('mh-app') as unknown as { controller: { edit(change: unknown): void }; state: { boardId: string } };
  const tiles: Tile[] = [];
  const walk = (root: ParentNode): void => {
    for (const element of root.querySelectorAll<HTMLElement>('*')) {
      if (element.dataset['tileId'] && 'spec' in element) tiles.push(element as Tile);
      if (element.shadowRoot) walk(element.shadowRoot);
    }
  };
  walk(document);
  for (const tile of tiles) app.controller.edit({ type: 'set-phone-size', dashboardId: app.state.boardId, tileId: tile.spec.id, size: 'wide' });
  return [...new Set(tiles.map((tile) => tile.spec.kind))].sort();
});

/** Tiles on a phone that are not as wide as their row, flows aside, which are always single; and what sticks out of a tile. */
export const notWide = (page: Page) => page.evaluate(() => {
  type Tile = HTMLElement & { spec: { id: string; kind: string } };
  const found: string[] = [];
  const walk = (root: ParentNode): void => {
    for (const element of root.querySelectorAll<HTMLElement>('*')) {
      if (element.dataset['tileId'] && 'spec' in element && element.offsetWidth > 0) {
        const { kind, id } = (element as Tile).spec;
        const box = element.getBoundingClientRect();
        const row = element.parentElement!;
        const style = getComputedStyle(row);
        const room = row.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        if (kind !== 'flow' && box.width < room - 2) found.push(`narrow: ${kind} ${id}`);
        for (const inner of element.shadowRoot!.querySelectorAll<HTMLElement>('*')) {
          const part = inner.getBoundingClientRect();
          if (part.width > 0 && (part.right > box.right + 1 || part.left < box.left - 1)) { found.push(`out: ${kind} ${id} ${inner.className || inner.localName}`); break; }
        }
      }
      if (element.shadowRoot) walk(element.shadowRoot);
    }
  };
  walk(document);
  return found;
});

/**
 * Texts with values in every place there is one, on the overview: a long greeting, titles, a hero of its own and a note.
 * They name a sensor and a battery of the hub that is open.
 */
export const addTexts = (page: Page, names: readonly [string, string]) => page.evaluate((called) => {
  const { controller, store } = document.querySelector('mh-app') as unknown as { controller: { edit(change: unknown): void }; store: { getDevices(): { id: string; name: string }[] } };
  const [out, accu] = called.map((name) => store.getDevices().find((device) => device.name === name)!.id);
  const dashboardId = 'overview';
  const slots = { buiten: { deviceId: out }, accu: { deviceId: accu, capabilityId: 'measure_battery' } };
  controller.edit({ type: 'add-section', dashboardId, index: 0, section: { id: 'own:note', kind: 'own', column: 'left', name: 'Briefje', icon: null, hero: null, title: { text: 'Buiten {buiten}, en {if hour >= 18}het licht mag aan om {time}{else}het is nog licht{end}', slots },
    tiles: [{ id: 'w-note', spec: { kind: 'widget', id: 'w-note', size: 'wide', widget: 'note', settings: { title: 'Boodschappen', text: 'Melk en brood' }, values: { text: 'Buiten is het {buiten}, {date} om {time}.\nDe accu is op {accu} en over is {net}', slots } }, size: 'wide', label: null, icon: null, source: 'device' }] } });
  controller.edit({ type: 'set-section', dashboardId, sectionId: 'type:lights', name: null, icon: null, title: { text: 'Licht: {on} van {count} aan' }, counter: false });
  controller.edit({ type: 'set-hero', dashboardId, hero: { main: { deviceId: accu, capabilityId: 'measure_battery' }, line: { deviceId: out, capabilityId: 'measure_temperature' }, stats: [], name: 'De accu', nameText: { text: 'De accu van het hele huis om {time}: {value}', slots }, lineText: { text: 'Buiten {line}, en over is op dit moment {net}', slots } } });
  controller.edit({ type: 'set-greeting', dashboardId, greeting: { text: '{greeting}. Het is {time} op {date}, buiten {buiten:number}°, de accu staat op {accu}{if hour >= 18}, en het licht mag aan in huis{else} en het is dag{end}', slots } });
}, names);

/** The names `addTexts` takes in the example house and in the camper. */
export const IN_HOUSE = ['Buitensensor', 'Thuisaccu'] as const;
export const IN_CAMPER = ['Klimaatsensor', 'Accu'] as const;

/** What is wider than the window, the texts with values that leave the block they are in, and the labels under a greeting that lies over them. */
export const textsOutside = (page: Page) => page.evaluate(() => {
  const found: string[] = [];
  const { scrollWidth, clientWidth } = document.documentElement;
  // a phone makes a page that is too wide smaller, so that its window is wider than its screen
  if (scrollWidth > clientWidth || window.innerWidth > window.screen.width) found.push('the page');
  const root = document.querySelector('mh-app')!.shadowRoot!.querySelector('mh-dashboard')!.shadowRoot!;
  const texts: [Element, Element][] = [];
  const head = root.querySelector('mh-header')!.shadowRoot!;
  texts.push([head.querySelector('h1')!, head.querySelector('h1')!.parentElement!]);
  for (const section of root.querySelectorAll('mh-section, mh-hero')) for (const text of section.shadowRoot!.querySelectorAll('h2 .title, .line')) texts.push([text, section]);
  for (const tile of [...root.querySelectorAll('mh-section')].flatMap((section) => [...section.shadowRoot!.querySelectorAll('mh-widget-tile')])) texts.push([tile.shadowRoot!.querySelector('.text')!, tile]);
  for (const [text, block] of texts) {
    const range = document.createRange();
    range.selectNodeContents(text);
    const room = block.getBoundingClientRect();
    for (const { left, right } of range.getClientRects()) if (left < room.left - 0.5 || right > room.right + 0.5) { found.push(`${block.localName}: ${text.textContent}`); break; }
  }
  const below = head.querySelector('.chips')?.getBoundingClientRect();
  if (below && below.top < head.querySelector('h1')!.getBoundingClientRect().bottom - 0.5) found.push('the labels');
  return { found, texts: texts.length };
});

/**
 * What is wrong in the tiles that always have their button for a menu: a text or a control that lies under it, and a name of
 * which less is left than some letters. And how many such tiles there are of each kind and size.
 */
export const besideMore = (page: Page) => page.evaluate(() => {
  type Tile = HTMLElement & { spec: { id: string; kind: string }; wide: boolean };
  /** A tile of three values shows those whole first. */
  const letters = (kind: string): number => (kind === 'multi' ? 16 : 40);
  const found: string[] = [];
  const tiles: Record<string, number> = {};
  const check = (tile: Tile): void => {
    const shadow = tile.shadowRoot!;
    const more = shadow.querySelector('button.more')!;
    const [button, name] = [more.getBoundingClientRect(), shadow.querySelector<HTMLElement>('.tile .name')!];
    const what = `${tile.spec.kind}${tile.wide ? ' wide' : ''}`;
    tiles[what] = (tiles[what] ?? 0) + 1;
    const cutTo = (element: Element, rect: DOMRect): DOMRect => {
      let [from, to] = [rect.left, rect.right];
      for (let up: Element | null = element; up && up !== tile; up = up.parentElement ?? (up.getRootNode() as ShadowRoot).host ?? null) {
        if (getComputedStyle(up).overflowX === 'visible') continue;
        const cut = up.getBoundingClientRect();
        [from, to] = [Math.max(from, cut.left), Math.min(to, cut.right)];
      }
      return new DOMRect(from, rect.top, Math.max(0, to - from), rect.height);
    };
    const under = (rect: DOMRect, label: string): void => {
      const [across, down] = [Math.min(rect.right, button.right) - Math.max(rect.left, button.left), Math.min(rect.bottom, button.bottom) - Math.max(rect.top, button.top)];
      if (rect.width > 1 && across > 1 && down > 1) found.push(`${what} ${tile.spec.id}: ${label} lies ${Math.round(across)}px under the button`);
    };
    const walk = (root: ParentNode): void => {
      for (const element of root.querySelectorAll<HTMLElement>('*')) {
        if (element.shadowRoot) walk(element.shadowRoot);
        if (more.contains(element) || element.offsetWidth === 0 || getComputedStyle(element).visibility === 'hidden') continue;
        if (element.matches('button, mh-slider')) under(cutTo(element, element.getBoundingClientRect()), element.getAttribute('aria-label') ?? element.localName);
        for (const node of element.childNodes) {
          if (node.nodeType !== Node.TEXT_NODE || node.textContent!.trim() === '') continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          under(cutTo(element, range.getBoundingClientRect()), node.textContent!.trim());
        }
      }
    };
    walk(shadow);
    if (name.clientWidth < Math.min(name.scrollWidth, letters(tile.spec.kind))) found.push(`${what} ${tile.spec.id}: ${name.clientWidth}px of the ${name.scrollWidth} of its name is left`);
  };
  const walk = (root: ParentNode): void => {
    for (const element of root.querySelectorAll<HTMLElement>('*')) {
      if (element.dataset['tileId'] && element.hasAttribute('gestures') && element.offsetWidth > 0) check(element as Tile);
      if (element.shadowRoot) walk(element.shadowRoot);
    }
  };
  walk(document);
  return { found, tiles };
});
