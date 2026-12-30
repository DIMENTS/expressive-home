import * as inside from 'happy-dom/lib/PropertySymbol.js';

// The page in these tests writes the whole style attribute anew for every single value that is set on an element, and a theme
// has hundreds of them: that took more time than all the rest of the app. Here a value that is there already is not written
// again, and a new one is written behind the others, where it comes anyway. The outcome is the same, in a fraction of the time;
// tests/helpers/quick-style.test.ts holds the two side by side.

/** What the page in these tests keeps of the values on an element. */
interface Values {
  properties: Record<string, { value: string; important: boolean } | undefined>;
  definedPropertyNames: Record<string, true | undefined>;
  set(name: string, value: string, important: boolean): unknown;
}
interface Inner {
  [inside.element]: Element | null;
  [inside.computed]: boolean;
  [inside.cache]: { attributeValue: string | null };
  [inside.getPropertyManager](): Values;
}

let style: object = document.createElement('div').style;
while (!Object.hasOwn(style, 'setProperty')) style = Object.getPrototypeOf(style) as object;
const { setProperty } = style as CSSStyleDeclaration;

const own = (name: string): boolean => name.startsWith('--');
/** The elements with nothing but values of our own, such as those of a theme: there a new one is always the last. */
const plain = new WeakSet<Values>();
function onlyOwn(values: Values): boolean {
  if (!plain.has(values) && Object.keys(values.properties).every(own)) plain.add(values);
  return plain.has(values);
}

(style as CSSStyleDeclaration).setProperty = function quick(name, value, priority): void {
  const inner = this as unknown as Inner;
  const element = inner[inside.element];
  if (!element || inner[inside.computed]) return setProperty.call(this, name, value, priority);
  const values = inner[inside.getPropertyManager]();
  if (!own(name)) {
    plain.delete(values);
    return setProperty.call(this, name, value, priority);
  }
  const text = String(value).trim();
  const there = values.properties[name];
  if (priority || text === '') return setProperty.call(this, name, value, priority);
  if (there) {
    if (there.value === text && !there.important) return;
    return setProperty.call(this, name, value, priority);
  }
  const cache = inner[inside.cache];
  // only behind what was written here before, and not behind a text that somebody else gave the element
  if (cache.attributeValue === null || cache.attributeValue !== element.getAttribute('style') || !onlyOwn(values)) return setProperty.call(this, name, value, priority);
  values.set(name, text, false);
  cache.attributeValue += ` ${name}: ${values.properties[name]!.value};`;
  element.setAttribute('style', cache.attributeValue);
};
