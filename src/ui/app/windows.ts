// The windows that come later: the script of each is fetched when somebody opens it, or quietly beforehand once the dashboard
// stands still, and nothing of it is on the page until it is asked for. So opening the dashboard costs the same, however many
// windows there are.
//
// To add one:
//   1. a line here, in the order in which they are fetched beforehand: what is used most stands first;
//   2. in the app draw it with `this.window('mh-…', open, close, (shown, close) => html`…`)`: `open` is whether it should be
//      open, `close` what its own close does, and `shown` goes to its `open`. That it opens, comes in, has the focus and can
//      be left while its script is on its way is done there (open-windows.ts); it also belongs in `overlaid` or `overlays`;
//   3. import its file nowhere else for more than a type. What a tile, a screen or the app needs of it as well goes to
//      `ui/model` or `ui/parts`.
// tests/tools/start-script.test.ts says so when a window gets into what opens the page, and what brought it there.

export const WINDOWS = {
  'mh-settings-panel': () => import('../panels/settings-panel'),
  'mh-theme-panel': () => import('../panels/theme-panel'),
  'mh-list-panel': () => import('../panels/list-panel'),
  'mh-number-dialog': () => import('../panels/number-dialog'),
  'mh-chart-panel': () => import('../panels/chart-panel'),
  'mh-calendar-panel': () => import('../panels/calendar-panel'),
  'mh-care-panel': () => import('../panels/care-panel'),
  'mh-mood-panel': () => import('../panels/mood-panel'),
  'mh-logic-panel': () => import('../panels/logic-panel'),
  'mh-people-panel': () => import('../panels/people-panel'),
  'mh-timeline-panel': () => import('../panels/timeline-panel'),
  'mh-tile-panel': () => import('../panels/tile-panel'),
  'mh-add-panel': () => import('../panels/add-panel'),
  'mh-widget-panel': () => import('../panels/widget-panel'),
  'mh-hero-panel': () => import('../panels/hero-panel'),
  'mh-show-panel': () => import('../panels/show-panel'),
  'mh-news-panel': () => import('../panels/news-panel'),
  'mh-board-layout-panel': () => import('../panels/board-layout-panel'),
  'mh-board-look-panel': () => import('../panels/board-look-panel'),
  'mh-backdrop-panel': () => import('../panels/backdrop-panel'),
  'mh-name-icon-dialog': () => import('../panels/name-icon-dialog'),
  'mh-greeting-dialog': () => import('../panels/greeting-dialog'),
  'mh-plan-editor': () => import('../panels/plan-editor'),
  'mh-template-editor': () => import('../panels/template-editor'),
  'mh-files-panel': () => import('../panels/files-panel'),
  'mh-panel-ask': () => import('../panels/panel-ask'),
  'mh-wall-panel': () => import('../panels/wall-panel'),
  'mh-take-lists': () => import('../panels/take-lists'),
  'mh-workbench-host': () => import('../panels/workbench-host'),
  'mh-onboarding': () => import('../onboarding/onboarding'),
} as const satisfies Readonly<Record<string, () => Promise<unknown>>>;

export type WindowTag = keyof typeof WINDOWS;
export const WINDOW_TAGS = Object.keys(WINDOWS) as WindowTag[];

/**
 * The windows that the start does have, though each is on the page only once it is asked for, as the others. A lock, a door or an
 * alarm is told what to do there, and what has to do with safety never waits for a file that still has to come.
 */
export const AT_ONCE = ['mh-device-panel'] as const;
export type AnyWindow = WindowTag | (typeof AT_ONCE)[number];

/** Where the scripts of the windows come from. */
export interface WindowScripts {
  /** Whether a window can be drawn now. */
  isThere(tag: AnyWindow): boolean;
  /** Fetches the script of a window and runs it; rejects when it cannot be had, and then the next time tries again. */
  load(tag: AnyWindow): Promise<void>;
}

export function windowScripts(): WindowScripts {
  const coming = new Map<WindowTag, Promise<void>>();
  const isThere = (tag: AnyWindow): boolean => customElements.get(tag) !== undefined;
  return {
    isThere,
    load(tag) {
      if (isThere(tag) || !(tag in WINDOWS)) return Promise.resolve();
      const late = tag as WindowTag;
      const known = coming.get(late);
      if (known) return known;
      const loading = WINDOWS[late]().then(() => {});
      coming.set(late, loading);
      loading.catch(() => { coming.delete(late); });
      return loading;
    },
  };
}
