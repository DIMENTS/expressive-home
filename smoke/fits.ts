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
