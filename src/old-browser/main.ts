import { OLD_BROWSER } from '../i18n/old-browser';
import { canShow, kindIn, versionIn } from './can';
import { repair } from './repair';

// Runs before the app, as a script of its own: a browser that cannot show the app says so instead of staying empty, and one
// that lacks a little gets that. Elsewhere it does nothing. It has to be readable for a browser that is far too old.

const supports = (condition: string): boolean => {
  try { return CSS.supports(condition); } catch { return false; }
};
const can = canShow({
  supports,
  media: (query) => typeof matchMedia === 'function' && matchMedia(query).matches,
  sheets: 'adoptedStyleSheets' in document && typeof CSSStyleSheet === 'function' && 'replaceSync' in CSSStyleSheet.prototype,
});

function tell(): void {
  const { userAgent, language } = navigator;
  const spoken = /^nl/i.test(language) ? 'nl' : 'en';
  const texts = OLD_BROWSER[spoken];
  const found = versionIn(userAgent);
  const main = document.createElement('main');
  main.className = 'old-browser';
  main.setAttribute('role', 'alert');
  const say = (tag: string, text: string): void => {
    const line = document.createElement(tag);
    line.textContent = text;
    main.appendChild(line);
  };
  say('h1', texts.title);
  say('p', found === null ? texts.text : `${texts.text} ${texts.found.replace('{found}', found)}`);
  say('p', texts[kindIn(userAgent)]);
  document.documentElement.lang = spoken;
  document.title = texts.title;
  document.body.textContent = '';
  document.body.appendChild(main);
}

if (!can) {
  // the app would start halfway, and fail without a word
  if (typeof customElements === 'object') customElements.define = () => {};
  const look = document.createElement('link');
  look.rel = 'stylesheet';
  look.href = './old-browser.css';
  document.head.appendChild(look);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tell);
  else tell();
} else {
  const knows = { mix: supports('(color: color-mix(in srgb, red, blue))'), dvh: supports('(height: 1dvh)'), lh: supports('(height: 1lh)'), subgrid: supports('(grid-template-columns: subgrid)') };
  if (!knows.mix || !knows.dvh || !knows.lh || !knows.subgrid) repair(window, knows);
}
