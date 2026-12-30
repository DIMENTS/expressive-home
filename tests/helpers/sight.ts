import { vi } from 'vitest';

/** What a browser says of what is in sight, told by the test; put in the place of IntersectionObserver by `fakeSight()`. */
class FakeObserver {
  static readonly all = new Set<FakeObserver>();
  readonly targets = new Set<Element>();
  constructor(readonly callback: IntersectionObserverCallback, readonly options: IntersectionObserverInit = {}) { FakeObserver.all.add(this); }
  observe(target: Element): void { this.targets.add(target); }
  unobserve(target: Element): void { this.targets.delete(target); }
  disconnect(): void { this.targets.clear(); FakeObserver.all.delete(this); }
}

/** `root` is what the elements are looked at in; `of` those that are looked at; `tell` says how much of one is seen. */
export function fakeSight() {
  FakeObserver.all.clear();
  vi.stubGlobal('IntersectionObserver', FakeObserver);
  const of = (root: Element): FakeObserver[] => [...FakeObserver.all].filter((one) => one.options.root === root);
  return {
    watched: (root: Element): Element[] => of(root).flatMap((one) => [...one.targets]),
    tell: (root: Element, target: Element, part: number): void => {
      for (const one of of(root)) if (one.targets.has(target)) one.callback([{ target, intersectionRatio: part, isIntersecting: part > 0 } as unknown as IntersectionObserverEntry], one as unknown as IntersectionObserver);
    },
    threshold: (root: Element) => of(root).map((one) => one.options.threshold),
  };
}
