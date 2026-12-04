// Measures whether a widget page of another app on the hub can stand in a sandboxed frame of a page elsewhere, straight
// from the cloud of Athom, as a page paired with the app on its hub would show it away from home. The widgets come from
// the dashboards of the house, read through the door of the app with the pairing of this browser. What is told: per app,
// how far its page came (nothing, Homey's script, the widget's own code, ready); never the hub, the pairing or a tile.
// Only for measuring, on the inspection page.
import { cloudUrl, isHomeyId } from '../homey/routes';
import { appInitialData } from '../widgets/app-widget-link';
import { createAppWidgetBridge, decodeCrossframe } from '../widgets/crossframe';
import { isWidgetRef } from '../widgets/widget-ref';
import type { DoorFetch } from './app-door-probe';

/** A frame of a widget page: what it says to this page, a message to it, and away with it. */
export interface ProbeFrame {
  onMessage(fn: (data: unknown) => void): void;
  post(text: string): void;
  remove(): void;
}

export interface AppWidgetProbeDeps {
  homeyId: string | null;
  /** The pairing of this browser with the app on its hub; null when there is none. */
  token: string | null;
  fetch: DoorFetch;
  /** A sandboxed frame of this address on the page. */
  frame(url: string): ProbeFrame;
  language: string;
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const PATH = '/api/app/app.expressive.home/sync';
const LABEL = 'widget van een app via de cloud';
/** As long as a tile waits before it says a widget does not answer. */
export const PROBE_WAIT_MS = 20_000;
/** More would only take longer: one widget that works says enough. */
const MOST = 3;
const WORD = /^[a-z-]{1,40}$/;
/** What a widget's own code says, as Homey's script passes it on. */
const OWN = new Set(['api', 'setHeight', 'registerRealtimeListener', 'unregisterRealtimeListener', 'popup', 'hapticFeedback']);

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

interface Placed { app: string; widget: string; tile: string; settings: Record<string, unknown> }

/** The widgets of apps on the dashboards of the house, each once, in the order they stand. */
function placedOf(doc: unknown): Placed[] {
  const found = new Map<string, Placed>();
  const layouts = isRecord(doc) && isRecord(doc['layouts']) ? Object.values(doc['layouts']) : [];
  for (const layout of layouts) {
    const boards = isRecord(layout) && Array.isArray(layout['dashboards']) ? layout['dashboards'] : [];
    for (const board of boards) {
      const sections = isRecord(board) && Array.isArray(board['sections']) ? board['sections'] : [];
      for (const section of sections) {
        const tiles = isRecord(section) && Array.isArray(section['tiles']) ? section['tiles'] : [];
        for (const tile of tiles) {
          const spec = isRecord(tile) && isRecord(tile['spec']) ? tile['spec'] : null;
          if (!spec || spec['kind'] !== 'widget' || !isWidgetRef(spec['widget']) || !spec['widget'].startsWith('app:')) continue;
          const [app = '', widget = ''] = spec['widget'].slice(4).split('/');
          if (found.has(spec['widget']) || typeof spec['id'] !== 'string' || !/^[\w:-]{1,100}$/.test(spec['id'])) continue;
          found.set(spec['widget'], { app, widget, tile: spec['id'], settings: isRecord(spec['settings']) ? spec['settings'] : {} });
        }
      }
    }
  }
  return [...found.values()];
}

/** How far the page of one widget came within the wait. */
function measure(deps: AppWidgetProbeDeps, base: string, placed: Placed): Promise<string> {
  const url = `${base}/app/${placed.app}/widgets/${placed.widget}/index.html?widgetInstanceId=${encodeURIComponent(placed.tile)}`;
  const start = deps.now();
  return new Promise((done) => {
    let homey = false;
    const own: string[] = [];
    let timer: unknown = null;
    const frame = deps.frame(url);
    const finish = (text: string): void => {
      deps.clearTimeout(timer);
      frame.remove();
      done(`${LABEL}, ${placed.app}: ${text}`);
    };
    const bridge = createAppWidgetBridge({
      post: (text) => frame.post(text),
      initial: () => appInitialData(undefined, placed.settings, deps.language, false),
      // the door of an app of before this measurement has no way to a widget's back end yet
      api: async () => null,
      onReady: () => finish(`ja, de widget is klaar in ${Math.round(deps.now() - start)} ms`),
      onHeight: () => {},
    });
    frame.onMessage((data) => {
      const message = decodeCrossframe(data);
      if (message?.type === 'tx') {
        if (message.event === 'getInitialData') homey = true;
        else if (OWN.has(message.event) && !own.includes(message.event)) own.push(message.event);
      }
      void bridge.receive(data);
    });
    timer = deps.setTimeout(() => {
      const wait = `${PROBE_WAIT_MS / 1000} s`;
      if (own.length > 0) finish(`deels: de widget draait (${own.join(', ')}), maar zei niet klaar binnen ${wait}`);
      else if (homey) finish(`deels: Homey's script draait, maar de widget zelf zei niets binnen ${wait}`);
      else finish(`nee: niets uit het vak binnen ${wait} (de Homey weigert het vak, of de pagina laadt niet)`);
    }, PROBE_WAIT_MS);
  });
}

/** Puts the widgets of apps of the house one after the other in a frame from the cloud, and says how far each came. */
export async function probeAppWidgets(deps: AppWidgetProbeDeps): Promise<string> {
  if (deps.homeyId === null || !isHomeyId(deps.homeyId)) return `${LABEL}: geen Homey-ID bekend`;
  if (deps.token === null) return `${LABEL}: niet gekoppeld; koppel het dashboard in deze browser eerst met Gelijk met je Homey`;
  const base = cloudUrl(deps.homeyId);
  let doc: unknown;
  try {
    const response = await deps.fetch(`${base}${PATH}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ call: 'layouts', token: deps.token }), credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
    });
    doc = JSON.parse(await response.text());
  } catch {
    return `${LABEL}: de deur is niet bereikbaar`;
  }
  if (isRecord(doc) && typeof doc['error'] === 'string') return `${LABEL}: de deur zegt ${WORD.test(doc['error']) ? doc['error'] : 'iets anders'}`;
  const placed = placedOf(doc);
  if (placed.length === 0) return `${LABEL}: geen widgets van apps op de dashboards`;
  const lines: string[] = [];
  for (const one of placed.slice(0, MOST)) lines.push(await measure(deps, base, one));
  if (placed.length > MOST) lines.push(`${LABEL}: nog ${placed.length - MOST} andere niet gemeten`);
  return lines.join('\n');
}
