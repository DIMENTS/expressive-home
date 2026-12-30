import { vi } from 'vitest';
import { createFramePool, type FramePool } from '../../src/widgets/frame-pool';
import type { TemplateKind } from '../../src/templates/types';
import type { TileNews } from '../../src/widgets/tile-news';
import { parseWidgetFile, type WidgetFile } from '../../src/widgets/widget-file';

type Message = Record<string, unknown>;

/** A widget that draws these kinds of tile. */
export function drawsWidget(kinds: readonly TemplateKind[] = ['climate'], over: Record<string, unknown> = {}): WidgetFile {
  const file = parseWidgetFile({ format: 'expressive-home-widget', version: 2, id: 'ring', name: 'Ring', html: '<p>On lock</p>', css: '', js: '', permissions: [], draws: { kinds }, ...over }, { draws: true });
  if (!file.ok) throw new Error(`${file.reason} ${file.field ?? ''}`);
  return file.widget;
}

export const newsOf = (over: Partial<TileNews> = {}): TileNews => ({
  kind: 'climate', name: 'Kitchen', icon: 'thermostat', state: 'on', text: 'Heating', value: null, level: null, device: { name: 'Kitchen', class: 'thermostat', capabilities: {} },
  size: { cols: 1, rows: 1, width: 180, height: 90, wide: false }, taken: [], ...over,
});

/** A pool with the clock of the test, that writes down what is told. */
export function poolOf(max = 16): FramePool & { changes: () => number } {
  let changes = 0;
  const pool = createFramePool({ max: () => max, now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as number), changed: () => { changes += 1; } });
  return Object.assign(pool, { changes: () => changes });
}

/** A frame that stands on the page, with what it was sent and what it says. */
export function frameIn(frame: HTMLIFrameElement) {
  const sent: Message[] = [];
  const page = { postMessage: (message: Message) => { sent.push(structuredClone(message)); } };
  Object.defineProperty(frame, 'contentWindow', { configurable: true, value: page });
  const say = (message: Message): void => { window.dispatchEvent(new MessageEvent('message', { data: { eh: 'widget', ...message }, source: page as unknown as Window })); };
  return {
    frame, sent, say,
    /** So often it answers that it still runs. */
    lives: async (times: number): Promise<void> => {
      for (let time = 0; time < times; time += 1) {
        await vi.advanceTimersByTimeAsync(5_000);
        const ping = sent.filter((message) => message['type'] === 'ping').at(-1);
        if (ping) say({ type: 'pong', n: ping['n'] });
      }
    },
    of: (type: string): Message[] => sent.filter((message) => message['type'] === type),
    /** It gets its widget, and says that it is ready. */
    start: async (): Promise<Message> => {
      say({ type: 'hello' });
      frame.dispatchEvent(new Event('load'));
      await vi.advanceTimersByTimeAsync(0);
      say({ type: 'ready' });
      return sent.find((message) => message['type'] === 'load')!;
    },
  };
}

/** Every element that is looked at, with how to say whether it is in view; and the sizes that are watched. */
export function watching() {
  const sights = new Map<Element, Set<(seen: boolean) => void>>();
  const sizes = new Map<Element, Set<(width: number, height: number) => void>>();
  const watcher = <Told>(all: Map<Element, Set<Told>>, tell: (callback: (entries: unknown[], own: unknown) => void, own: unknown, target: Element) => Told) => class {
    private readonly own = new Map<Element, Told>();
    constructor(private readonly callback: (entries: unknown[], own: unknown) => void) {}
    observe(target: Element): void {
      const told = tell(this.callback, this, target);
      this.unobserve(target);
      this.own.set(target, told);
      if (!all.has(target)) all.set(target, new Set());
      all.get(target)!.add(told);
    }
    unobserve(target: Element): void {
      const told = this.own.get(target);
      if (told) all.get(target)?.delete(told);
      this.own.delete(target);
    }
    disconnect(): void { for (const target of [...this.own.keys()]) this.unobserve(target); }
  };
  vi.stubGlobal('IntersectionObserver', watcher(sights, (callback, own, target) => (seen: boolean) => callback([{ target, isIntersecting: seen, intersectionRatio: Number(seen) }], own)));
  vi.stubGlobal('ResizeObserver', watcher(sizes, (callback, own, target) => (width: number, height: number) => callback([{ target, contentRect: { width, height } }], own)));
  return {
    see: (target: Element, seen: boolean): void => { for (const told of [...sights.get(target) ?? []]) told(seen); },
    size: (target: Element, width: number, height: number): void => { for (const told of [...sizes.get(target) ?? []]) told(width, height); },
    left: (): number => [...sights.values()].reduce((sum, all) => sum + all.size, 0),
  };
}
