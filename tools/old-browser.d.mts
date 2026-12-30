import type { Plugin } from 'vite';
export const OLD_BROWSER_FILE: string;
export const OLD_BROWSER_STYLE: string;
export function oldBrowserScript(): Promise<string>;
export function oldBrowser(): Plugin;
