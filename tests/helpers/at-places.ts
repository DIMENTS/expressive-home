/** Left, top, width and height. */
export type Place = readonly [number, number, number, number];
interface Extra {
  /** It has a shadow, in which the pieces put in it go. */
  shadow?: true;
  part?: string;
  /** A tap goes through it. */
  under?: true;
}

export interface Drawn {
  /** A piece at a place, last in another one, or in the page. */
  box(within: Element | null, tag: string, at: Place, extra?: Extra): HTMLElement;
  place(element: Element, at: Place): void;
  stop(): void;
}

/** A page where every piece is given its place, as nothing is laid out here: what lies there can be asked for, as of a browser. */
export function atPlaces(): Drawn {
  const places = new Map<Element, Place>();
  const through = new WeakSet<Element>();
  const measure = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function getBoundingClientRect(this: Element): DOMRect {
    const at = places.get(this);
    return at ? new DOMRect(...at) : measure.call(this);
  };

  /** Everything that is drawn, what lies under something else before it. */
  function* drawn(node: ParentNode | Element): Generator<Element> {
    for (const child of [...node.children]) {
      if (child instanceof HTMLElement && child.hidden) continue;
      yield child;
      if (child instanceof HTMLSlotElement) for (const one of child.assignedElements()) { yield one; yield* drawn(one); }
      yield* drawn(child.shadowRoot ?? child);
    }
  }
  /** An element as somebody in this root sees it: itself, or what it stands in there. */
  const seenFrom = (root: Node, element: Element): Element => {
    const roots: Node[] = [];
    for (let one: Node = root; ; one = (one as ShadowRoot).host.getRootNode()) { roots.push(one); if (!(one instanceof ShadowRoot)) break; }
    let seen = element;
    while (!roots.includes(seen.getRootNode())) seen = (seen.getRootNode() as ShadowRoot).host;
    return seen;
  };
  function lying(this: Document | ShadowRoot, x: number, y: number): Element[] {
    const hit = [...drawn(document.body)].filter((element) => {
      const [left, top, width, height] = places.get(element) ?? [0, 0, 0, 0];
      return !through.has(element) && x >= left && x < left + width && y >= top && y < top + height;
    });
    return [...new Set(hit.reverse().map((element) => seenFrom(this, element)))];
  }
  Object.assign(Document.prototype, { elementsFromPoint: lying });
  Object.assign(ShadowRoot.prototype, { elementsFromPoint: lying });

  return {
    box(within, tag, at, { shadow, part, under } = {}) {
      const element = document.createElement(tag);
      if (shadow) element.attachShadow({ mode: 'open' });
      if (part) element.setAttribute('part', part);
      if (under) through.add(element);
      places.set(element, at);
      (within?.shadowRoot ?? within ?? document.body).append(element);
      return element;
    },
    place(element, at) { places.set(element, at); },
    stop() {
      Element.prototype.getBoundingClientRect = measure;
      for (const { prototype } of [Document, ShadowRoot]) delete (prototype as Partial<Document>).elementsFromPoint;
    },
  };
}
