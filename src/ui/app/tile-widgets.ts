import { createFramePool, POOL_LIMITS, type FramePool } from '../../widgets/frame-pool';
import type { WidgetLibrary } from '../../widgets/library-source';
import { widgetText } from '../../widgets/widget-file';
import type { SetFace } from '../panels/template-kinds';
import type { SnackbarMessage } from '../parts/snackbar';
import { FACE_MARK, starting } from '../tiles/starting';
import type { UiContext } from './context';

// What the app does for widgets that draw tiles: it is fetched once the house has one.

interface Deps {
  library: WidgetLibrary;
  /** What the tiles get now. */
  ctx(): UiContext;
  /** Without an app on the hub the widgets are in this browser. */
  inBrowser: boolean;
  notify(message: SnackbarMessage): void;
  /** Every tile and window has to look again. */
  renew(): void;
  /** The page goes. */
  signal: AbortSignal;
}

export interface TileWidgets {
  pool: FramePool;
  /** Whether a window, and whether the picture of rest lies over the dashboard now. */
  follow(open: boolean, resting: boolean): void;
  /** Has a widget draw every tile of a kind in the house, or none, and tells it with a way back. */
  set(face: SetFace): Promise<void>;
}

/** What says that somebody moves the page; scrolling inside a part that is closed off is only heard by the wheel and the finger. */
const MOVING = ['scroll', 'wheel', 'touchmove'] as const;

export function createTileWidgets({ library, ctx, inBrowser, notify, renew, signal }: Deps): TileWidgets {
  const small = (): boolean => { const { screen } = ctx(); return screen?.wall === true || screen?.phone === true; };
  const frames = createFramePool({
    max: () => (small() ? POOL_LIMITS.small : POOL_LIMITS.laptop), now: () => performance.now(),
    setTimeout: (fn, ms) => window.setTimeout(fn, ms), clearTimeout: (handle) => window.clearTimeout(handle as number), changed: renew,
  });
  const pool: FramePool = {
    ...frames,
    join(id, seat) {
      // tiles that come on the page come with a dashboard that opens: that is drawn first, and to begin a frame takes long
      frames.busy();
      return frames.join(id, seat);
    },
    again(id) {
      // what it did to the page before counts no more: every tile that comes back asks for that
      if (starting.left(`${FACE_MARK}${id}`)) starting.remove(`${FACE_MARK}${id}`);
      frames.again(id);
    },
  };
  const busy = (): void => pool.busy();
  for (const type of MOVING) window.addEventListener(type, busy, { capture: true, passive: true, signal });

  const files = (): Map<string, string> => new Map(library.list().map((widget) => [widget.id, JSON.stringify(widget)]));
  let known = files();
  const stop = library.subscribe(() => {
    const now = files();
    // another version is another try
    for (const [id, file] of now) if (known.has(id) && known.get(id) !== file) pool.again(id);
    known = now;
  });
  signal.addEventListener('abort', () => { stop(); pool.end(); });

  // a page that hung could tell nobody: the one after it does, and the widget is off there
  for (const { id, name } of library.list()) {
    if (!starting.left(`${FACE_MARK}${id}`)) continue;
    const seat = pool.join(id, { start: () => {}, stop: () => {} });
    while (!pool.off(id)) seat.failed();
    seat.drop();
    const { t } = ctx();
    notify({ text: t('tileWidget.hung', { name: widgetText(name, t.language) }), icon: 'error', action: { label: t('widget.again'), run: () => pool.again(id) } });
  }

  let was = { open: false, resting: false, small: small() };
  return {
    pool,
    follow(open, resting) {
      const before = was;
      was = { open, resting, small: small() };
      if (resting !== before.resting) pool.rest(resting);
      if ((open && !before.open) || was.small !== before.small) pool.busy();
    },
    async set({ kind, widget, told }) {
      const chosen = (): string | null => library.faces()[kind] ?? null;
      const before = chosen();
      const change = async (to: string | null): Promise<boolean> => {
        const answer = await library.change([{ face: { kind, widget: to } }]);
        // a window drops what it waits for once it hears of anything new
        renew();
        if (answer !== 'ok') notify({ text: ctx().t(answer === 'unreachable' ? 'ownWidgets.unreachable' : inBrowser ? 'stores.failedHere' : 'ownWidgets.refused'), icon: 'error' });
        return answer === 'ok';
      };
      // the widget can have gone on another device meanwhile, and then nothing was chosen
      if (!await change(widget) || told || before === widget || chosen() !== widget) return;
      const { t } = ctx();
      const of = library.list().find(({ id }) => id === widget);
      const names = { kind: t(`css.kind.${kind}`) };
      notify({
        text: of ? t('tileWidget.on', { name: widgetText(of.name, t.language), ...names }) : t('tileWidget.offAgain', names), icon: of ? 'widgets' : 'palette',
        // what was chosen after it, here or on another device, stays
        action: { label: t('edit.undo'), run: () => { if (chosen() === widget) void change(before); } },
      });
    },
  };
}
