// A browser says null when it is asked what has the focus in a shadow tree the focus is not in; happy-dom throws when the
// focus is in another shadow tree. A window over the page takes the focus while tiles beside it still ask. Import this for it.

const found = Object.getOwnPropertyDescriptor(ShadowRoot.prototype, 'activeElement');
if (!found?.get) throw new Error('a shadow tree cannot say what has the focus');
const activeIn = found.get;

Object.defineProperty(ShadowRoot.prototype, 'activeElement', {
  configurable: true,
  get(this: ShadowRoot): Element | null {
    try {
      return activeIn.call(this) as Element | null;
    } catch {
      return null;
    }
  },
});

export {};
