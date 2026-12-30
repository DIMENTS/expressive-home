// The script that runs before the app and tells an old browser what it needs (src/old-browser), in every build. It is a
// file by itself, readable for a browser from 2016, and the policy of the page stays as strict as it is.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

export const OLD_BROWSER_FILE = 'old-browser.js';
export const OLD_BROWSER_STYLE = 'old-browser.css';
const from = (name) => fileURLToPath(new URL(`../src/old-browser/${name}`, import.meta.url));

/** @returns {Promise<string>} */
export async function oldBrowserScript() {
  const made = await build({
    configFile: false, logLevel: 'error', publicDir: false,
    build: { write: false, target: 'es2015', lib: { entry: from('main.ts'), formats: ['iife'], name: 'oldBrowser' } },
  });
  const [{ output }] = [made].flat();
  return output[0].code;
}

/** @returns {import('vite').Plugin} */
export function oldBrowser() {
  return {
    name: 'old-browser',
    apply: 'build',
    async generateBundle() {
      this.emitFile({ type: 'asset', fileName: OLD_BROWSER_FILE, source: await oldBrowserScript() });
      this.emitFile({ type: 'asset', fileName: OLD_BROWSER_STYLE, source: readFileSync(from('old-browser.css'), 'utf8') });
    },
    transformIndexHtml: {
      order: 'post',
      // before the app, whose own script waits for the page
      handler: (_html, { path }) => (path.endsWith('/index.html') ? [{ tag: 'script', attrs: { src: `./${OLD_BROWSER_FILE}` }, injectTo: 'head' }] : undefined),
    },
  };
}
