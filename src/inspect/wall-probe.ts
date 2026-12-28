// Measures what a wall tablet with Fully Kiosk gives the dashboard before it switches the screen off or listens for
// motion: which calls the main window has, and whether a frame as the widget of an app or an own widget gets the object
// too (a frame that has it could run code in the dashboard). Only yes and no leave this file.

/** The calls of Fully the dashboard uses, or would use for the screen and motion. */
export const FULLY_CALLS = ['getScreenBrightness', 'setScreenBrightness', 'turnScreenOff', 'turnScreenOn', 'getScreenOn', 'bind',
  'startMotionDetection', 'stopMotionDetection', 'isMotionDetectionRunning', 'triggerMotion'] as const;

/** The two frames: a plain sandboxed frame, as the widget of an app stands in, and the frame of an own widget. */
export type WallPage = 'plain' | 'widget';

/** Where each frame's page is: made by the build next to the dashboard. */
export const WALL_PAGES: Readonly<Record<WallPage, string>> = { plain: 'fully-frame.html', widget: 'widget-frame.html' };

/** A frame on the inspection page: its messages, its load, and what it is told. */
export interface WallFrame {
  onMessage(fn: (data: unknown) => void): void;
  onLoad(fn: () => void): void;
  post(message: unknown): void;
  remove(): void;
}

/** The code an own widget is given: it starts a "flow" whose name is the kind of the two names, which is all that comes back. */
export const PROBE_WIDGET = { html: '', css: '', js: "Homey.flows.start(typeof fully + ' ' + typeof FullyKiosk);" } as const;

/** How long a frame has to answer. */
const ANSWER_MS = 10_000;
const KINDS: ReadonlySet<string> = new Set(['undefined', 'object', 'function', 'boolean', 'number', 'string', 'symbol', 'bigint']);

/** Whether a frame has the object: yes, no, or null when what it said is not a kind of value. */
function has(fully: unknown, kiosk: unknown): boolean | null {
  if (typeof fully !== 'string' || typeof kiosk !== 'string' || !KINDS.has(fully) || !KINDS.has(kiosk)) return null;
  return fully !== 'undefined' || kiosk !== 'undefined';
}

/** What the plain frame says. */
function plainAnswer(data: unknown): boolean | null {
  if (typeof data !== 'object' || data === null) return null;
  const { eh, fully, kiosk } = data as Record<string, unknown>;
  return eh === 'fully-probe' ? has(fully, kiosk) : null;
}

/** What the own widget says, as the one flow it starts. */
function widgetAnswer(data: unknown): boolean | null {
  if (typeof data !== 'object' || data === null) return null;
  const { eh, type, method, args } = data as Record<string, unknown>;
  if (eh !== 'widget' || type !== 'call' || method !== 'startFlow' || !Array.isArray(args) || typeof args[0] !== 'string') return null;
  const [fully, kiosk, ...rest] = args[0].split(' ');
  return rest.length === 0 ? has(fully, kiosk) : null;
}

/** Fully's object in the main window, if it can be read. */
function fullyOf(top: unknown): Record<string, unknown> | null {
  try {
    const fully = (top as { fully?: unknown }).fully;
    return typeof fully === 'object' && fully !== null ? fully as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

const yesNo = (value: boolean): string => (value ? 'ja' : 'nee');

export async function probeWall(deps: {
  top: unknown;
  frame(page: WallPage): WallFrame;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}): Promise<string> {
  /** One frame: its first answer that means something, or null in time; it goes away either way. */
  const ask = (page: WallPage): Promise<boolean | null> => new Promise((done) => {
    const frame = deps.frame(page);
    const end = (answer: boolean | null): void => { deps.clearTimeout(timer); frame.remove(); done(answer); };
    const timer = deps.setTimeout(() => end(null), ANSWER_MS);
    frame.onMessage((data) => {
      const answer = page === 'plain' ? plainAnswer(data) : widgetAnswer(data);
      if (answer !== null) end(answer);
    });
    if (page === 'widget') frame.onLoad(() => frame.post({ eh: 'widget', type: 'load', widget: PROBE_WIDGET, settings: {}, devices: {}, instance: 'probe', language: 'nl' }));
  });
  const fully = fullyOf(deps.top);
  const lines = [`wandtablet: fully in het hoofdvenster: ${yesNo(fully !== null)}`];
  if (fully) {
    const can = (name: string): boolean => { try { return typeof fully[name] === 'function'; } catch { return false; } };
    lines.push(`wandtablet: handelingen van fully: ${FULLY_CALLS.map((name) => `${name} ${yesNo(can(name))}`).join(', ')}`);
  }
  const [plain, widget] = await Promise.all([ask('plain'), ask('widget')]);
  const said = (answer: boolean | null): string => (answer === null ? 'geen antwoord' : yesNo(answer));
  lines.push(`wandtablet: fully in een frame zoals een widget van een app: ${said(plain)}`);
  lines.push(`wandtablet: fully in het frame van een eigen widget: ${said(widget)}`);
  return lines.join('\n');
}
