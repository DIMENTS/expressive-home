// What the door of the app on the hub and a page with a key agree on: the questions, the errors and the shape of the shared
// documents. Both are built from this file, so a page and an app of other versions can tell that they differ.

/** The shape of the shared documents. Goes up when a page of before could lose something of a page of now. */
export const SHARED_FORMAT = 6;

/** Every question the door answers; anything else is refused. */
export const DOOR_CALLS = ['pair', 'measure', 'session', 'layouts', 'put-layouts', 'looks', 'looks-ops', 'widgets', 'widgets-ops', 'unpair', 'app-widget', 'app-widget-api', 'app-news', 'calendar', 'people', 'files', 'file', 'stores', 'store-ops', 'templates', 'templates-ops'] as const;
export type DoorCall = (typeof DOOR_CALLS)[number];

/**
 * Why the door said no. Always in an answer with status 200: what the cloud does with other statuses is not known.
 * `no-key`: the hub has no key that may do everything; `refused`: the hub refuses that key; `none`: no such widget stands.
 */
export const DOOR_ERRORS = ['not-paired', 'role', 'at-home', 'conflict', 'too-big', 'bad', 'busy', 'not-running', 'format', 'code', 'locked', 'full', 'no-key', 'refused', 'none'] as const;
export type DoorError = (typeof DOOR_ERRORS)[number];

/**
 * The largest change the door takes, as JSON, as at home; and the largest answer of the back end of a widget it passes on.
 * `file`: the largest answer with something of a file, one piece as base64 with what is said of it; `storeOps`: the largest
 * change of what a widget keeps; `templates`: the largest change of the templates, and the largest answer with all of them.
 */
export const DOOR_LIMITS = {
  layouts: 4 * 1024 * 1024, looks: 512 * 1024, small: 4 * 1024, measure: 8 * 1024 * 1024, widgetApi: 512 * 1024, widgetAnswer: 1024 * 1024,
  file: 513 * 1024, storeOps: 16 * 1024, templates: 640 * 1024,
} as const;

/** What a door can do besides the shared documents; a door of before says nothing of it. */
export const DOOR_CAN = ['app-widgets', 'calendar', 'people', 'files', 'stores', 'templates', 'panel-full', 'pages'] as const;
export type DoorCan = (typeof DOOR_CAN)[number];

/** What the app on the hub can do for a page at home; an app of before says nothing of it. */
export const HOME_CAN = ['widgets-2', 'stores', 'templates', 'panel-full', 'faces', 'pages'] as const;
export type HomeCan = (typeof HOME_CAN)[number];

/** The most stores of widgets one question may name. Four full ones fit in an answer of the door (DOOR_LIMITS.file). */
export const STORES_ASKED = { home: 10, door: 4 } as const;
