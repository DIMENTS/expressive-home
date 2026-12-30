import { expect, type Locator, type Page } from '@playwright/test';

const WINDOWS = { settings: 'mh-settings-panel', theme: 'mh-theme-panel', wall: 'mh-wall-panel' } as const;

/**
 * A window that was opened and closed again, so that it is on the page: for a test that has it report something without going
 * through all of it. A window that nobody opened yet is not on the page at all.
 */
export async function seenWindow(page: Page, which: keyof typeof WINDOWS): Promise<Locator> {
  const window = page.locator(WINDOWS[which]);
  const open = window.locator('mh-sheet[open]');
  await page.evaluate((to) => {
    const app = document.querySelector('mh-app') as unknown as { openWall(): void; navigate(to: string): void };
    if (to === 'wall') app.openWall();
    else app.navigate(to);
  }, which);
  await expect(open).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(open).toHaveCount(0);
  return window;
}
