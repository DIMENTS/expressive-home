import { eachMix, mixed, nearest, ofTokens } from './mixes';

// Stands in for what Chrome 107 to 110 does not know, where the app puts its styles and its tokens on the page. Nothing of
// the app knows of it, and a browser that knows it all never runs it.

/** What the styles ask of a whole theme: a mix of tokens, by the name it gets there. */
const NAME = '--old-mix-';
/** Only what a theme is put on has this. */
const THEMED = '--c-primary';

export function repair(page: { CSSStyleSheet: typeof CSSStyleSheet; CSSStyleDeclaration: typeof CSSStyleDeclaration }, knows: { mix: boolean; dvh: boolean; lh: boolean; subgrid: boolean }): void {
  const wanted = new Map<string, string>();
  /** The tokens as the app wrote them, for everything that has some with a mix. */
  const written = new WeakMap<CSSStyleDeclaration, Map<string, string>>();
  const themed: WeakRef<CSSStyleDeclaration>[] = [];
  const waiting = new Set<CSSStyleDeclaration>();
  const { setProperty, getPropertyValue, removeProperty } = page.CSSStyleDeclaration.prototype;
  const { replaceSync } = page.CSSStyleSheet.prototype;

  /** Units and grids that have a plain one that comes closest. */
  function plain(text: string): string {
    let out = text;
    if (!knows.dvh) out = out.replace(/([\d.])dvh\b/g, '$1vh');
    if (!knows.lh) out = out.replace(/([\d.])lh\b/g, (_, digit: string) => `${digit}em * 1.4`).replace(/([\d.]+)em \* 1\.4/g, (_, size: string) => `${Number(size) * 1.4}em`);
    if (!knows.subgrid) out = out.replace(/grid-template-columns:\s*subgrid/g, 'grid-template-columns: minmax(0, 1fr) minmax(0, 3fr) auto');
    return out;
  }

  function work(style: CSSStyleDeclaration): void {
    const own = written.get(style)!;
    const lookup = (name: string): string => own.get(name) ?? getPropertyValue.call(style, name);
    for (const [name, text] of own) setProperty.call(style, name, eachMix(text, (mix) => mixed(mix, lookup) ?? nearest(mix)));
    if (lookup(THEMED) !== '') for (const [mix, name] of wanted) {
      const colour = mixed(mix, lookup);
      if (colour) setProperty.call(style, name, colour);
    }
  }

  function later(style: CSSStyleDeclaration): void {
    // before the next picture, and once for a whole look
    if (waiting.size === 0) queueMicrotask(() => { const all = [...waiting]; waiting.clear(); all.forEach(work); });
    waiting.add(style);
  }

  page.CSSStyleDeclaration.prototype.setProperty = function (name: string, value: string | null, priority?: string): void {
    const text = plain(String(value ?? ''));
    setProperty.call(this, name, text, priority);
    if (knows.mix || !name.startsWith('--')) return;
    const mixes = text.includes('color-mix(');
    if (!written.has(this)) {
      if (!mixes && name !== THEMED) return;
      written.set(this, new Map());
    }
    if (name === THEMED && !themed.some((one) => one.deref() === this)) themed.push(new WeakRef(this));
    if (mixes) written.get(this)!.set(name, text);
    else written.get(this)!.delete(name);
    later(this);
  };
  page.CSSStyleDeclaration.prototype.removeProperty = function (name: string): string {
    if (written.get(this)?.delete(name)) later(this);
    return removeProperty.call(this, name);
  };

  page.CSSStyleSheet.prototype.replaceSync = function (css: string): void {
    const before = wanted.size;
    const text = knows.mix ? css : eachMix(css, (mix) => {
      if (!ofTokens(mix)) return nearest(mix);
      const name = wanted.get(mix) ?? `${NAME}${wanted.size}`;
      wanted.set(mix, name);
      return `var(${name}, ${nearest(mix)})`;
    });
    // a window that comes later asks for more of the look that is there
    if (wanted.size > before) for (const one of themed) { const style = one.deref(); if (style) later(style); }
    replaceSync.call(this, plain(text));
  };
}
