import { expect, test, type Page, type Route } from '@playwright/test';
import { SHARED_FORMAT } from '../src/sync/protocol';

// A phone paired with the app on its hub from outside, as on github.io: the widget of another app that stands on a dashboard
// at home shows its page straight from the cloud of the hub, asks its back end through the door of the app and hears its
// news; the calendar shows titles and times. The cloud of the hub, its door (as the tests of the app hold it to), the hub's
// own library and the page of the widget are made here. When the owner unpairs the phone, all of it stops.

const ID = '5f2a00000000000000000c81';
const CLOUD = `https://${ID}.connect.athom.com`;
const REF = 'app:com.example.relay/switches';
const APP = 'com.example.relay';
const TOKEN = 'a'.repeat(43);
/** The dashboard of the house a page opens with. */
const OVERVIEW = 'overview';

/** Athom's library, as far as the dashboard uses it: a hub with one lamp. */
const LIBRARY = `
window.HomeyAPIV3Local = function () {
  const none = async () => ({});
  const lamp = { id: 'd-1', name: 'Lamp', zone: 'z-1', class: 'light', capabilities: ['onoff'], available: true, ready: true,
    capabilitiesObj: { onoff: { id: 'onoff', type: 'boolean', value: true, setable: true, getable: true, title: 'Aan' } } };
  return {
    sessions: { getSessionMe: async () => ({ scopes: ['homey'] }) },
    devices: { getDevices: async () => ({ 'd-1': lamp }), connect: async () => {}, on: () => {}, setCapabilityValue: none },
    zones: { getZones: async () => ({ 'z-1': { id: 'z-1', name: 'Woonkamer', parent: null } }) }, system: { getInfo: async () => ({}) },
    flow: { getFlows: none, getAdvancedFlows: none, triggerFlow: none, triggerAdvancedFlow: none },
    insights: { getLogs: none, getLogEntries: async () => [] },
    // this key may not see the users, nor the moods
    users: { getUsers: async () => { throw Object.assign(new Error('Missing Scopes'), { statusCode: 403 }); } },
    moods: { getMoods: async () => { throw Object.assign(new Error('Missing Scopes'), { statusCode: 403 }); } },
    on: () => {}, destroy: () => {},
  };
};`;

/** The page of the widget, as its app would make it with Homey's script: it asks its back end, listens, and says what it got. */
const WIDGET = `<!doctype html><meta charset="utf-8"><body><p id="state">…</p><p id="news">—</p><script>
const encode = (message) => 'CF2_MESSAGE' + [...JSON.stringify(message)].map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('');
const decode = (raw) => { const hex = raw.slice(11); let json = ''; for (let i = 0; i < hex.length; i += 4) json += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16)); return JSON.parse(json); };
const waiting = new Map();
let next = 1;
const say = (event, data) => new Promise((done) => { const id = next++; waiting.set(id, done); parent.postMessage(encode({ type: 'tx', event, data, callbackId: id }), '*'); });
addEventListener('message', (event) => {
  if (typeof event.data !== 'string' || !event.data.startsWith('CF2_MESSAGE')) return;
  const message = decode(event.data);
  if (message.type === 'cb') { const done = waiting.get(message.callbackId); if (message.callbackId !== 3) waiting.delete(message.callbackId); done?.(message.args); }
});
(async () => {
  await say('getInitialData');
  const [error, body] = await say('api', { method: 'GET', path: '/state' });
  document.getElementById('state').textContent = error ? 'fout' : 'Schakelaar ' + (body.on ? 'aan' : 'uit');
  const id = next++;
  waiting.set(id, ([data]) => { document.getElementById('news').textContent = 'Nieuws: ' + (data.on ? 'aan' : 'uit'); });
  parent.postMessage(encode({ type: 'tx', event: 'registerRealtimeListener', data: 'state', callbackId: id }), '*');
  await say('ready', { height: 120 });
})();
</script>`;

/** The door of the app on the hub, as far as this page asks it. */
function house() {
  let paired = true;
  let cursor = 0;
  const waiting: { app: string; event: string; data: unknown }[] = [];
  const pages = new Map<string, string>();
  const asked: string[] = [];
  const tile = (id: string, widget: string) => ({ id, spec: { kind: 'widget', id, size: 'wide', widget, settings: {} }, size: 'wide', label: null, icon: null, source: 'device' });
  const layout = { dashboards: [{ id: OVERVIEW, name: null, icon: null, sections: [{ id: 'own:a', kind: 'own', column: 'left', name: 'Thuis', icon: null, tiles: [tile('w-1', REF), tile('cal', 'calendar'), tile('p-1', 'people'), tile('m-1', 'mood')], hero: null }] }], known: [], names: {} };
  const now = Date.now();
  function answer(body: Record<string, unknown>): unknown {
    if (!paired || body['token'] !== TOKEN) return { error: 'not-paired' };
    switch (body['call']) {
      case 'session': return { device: { name: 'Telefoon', role: 'use' }, format: SHARED_FORMAT, boot: 'b-1', revisions: { layouts: 1, looks: 0, rescue: 0, widgets: 0 }, can: ['app-widgets', 'calendar', 'people'] };
      case 'layouts': return { revision: 1, layouts: { [ID]: layout }, sectionSeeds: {} };
      case 'looks': return { revision: 0, house: { theme: 'rustig', seed: null, mode: 'auto' }, themes: [], boards: {}, rescue: 0 };
      case 'widgets': return { revision: 0, widgets: [] };
      case 'app-widget': return body['ref'] === REF ? { row: { ref: REF, app: APP, name: { en: 'Switches', nl: 'Schakelaars' } } } : { error: 'none' };
      case 'app-widget-api': return body['ref'] === REF && body['method'] === 'GET' && body['route'] === '/state' ? { status: 200, body: { on: true } } : { error: 'bad' };
      case 'app-news': {
        if (Array.isArray(body['wants'])) pages.set(String(body['page']), JSON.stringify(body['wants']));
        const news = waiting.splice(0);
        if (news.length > 0) cursor += 1;
        return { cursor: String(cursor), news, gaps: [] };
      }
      case 'calendar': return { calendar: { timeZone: 'Europe/Amsterdam', calendars: [{ id: 'c-abcd', colour: 2, updatedAt: now, problem: null }], events: [{ calendar: 'c-abcd', title: 'Tandarts', start: now + 3_600_000, end: now + 5_400_000 }] } };
      case 'people': return { people: [{ id: 'away:1', name: 'Sanne', state: 'home' }, { id: 'away:2', name: 'Joris', state: 'away' }] };
      default: return { error: 'bad' };
    }
  }
  return {
    asked,
    unpair: () => { paired = false; },
    news: (on: boolean) => { waiting.push({ app: APP, event: 'state', data: { on } }); },
    listening: () => [...pages.values()].filter((wants) => wants.includes(REF)).length,
    async answer(route: Route): Promise<void> {
      const body = JSON.parse(route.request().postData() ?? 'null') as Record<string, unknown>;
      asked.push(String(body['call']));
      await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(answer(body)) });
    },
  };
}

async function open(page: Page, home: ReturnType<typeof house>): Promise<{ violations: () => Promise<string[]> }> {
  const config = { version: 3, connection: { homeyId: ID, localAddress: null, apiKey: 'de-sleutel' } };
  await page.addInitScript(({ key, config, token, id }) => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem(key, JSON.stringify(config));
      localStorage.setItem('dashboard.away', JSON.stringify({ homeyId: id, token }));
      sessionStorage.setItem('seeded', '1');
    }
    const seen: string[] = [];
    (window as unknown as { violations: string[] }).violations = seen;
    document.addEventListener('securitypolicyviolation', (event) => seen.push(`${event.violatedDirective} ${event.blockedURI}`));
  }, { key: 'dashboard.config', config, token: TOKEN, id: ID });
  await page.route('**/vendor/homey-api.js', (route) => route.fulfill({ contentType: 'text/javascript', body: LIBRARY }));
  await page.route(`${CLOUD}/api/manager/system/ping`, (route) => route.fulfill({ status: 200, body: 'ok', headers: { 'access-control-allow-origin': '*' } }));
  await page.route(`${CLOUD}/api/app/app.expressive.home/sync`, (route) => home.answer(route));
  await page.route(`${CLOUD}/app/${APP}/widgets/switches/index.html*`, (route) => route.fulfill({ contentType: 'text/html', body: WIDGET }));
  await page.goto('/');
  return { violations: () => page.evaluate(() => (window as unknown as { violations: string[] }).violations) };
}

test('away from home the widget of an app and the calendar work through the door; unpaired, they stop', async ({ page }) => {
  test.setTimeout(90_000);
  const home = house();
  const { violations } = await open(page, home);

  // the widget: its page from the cloud of the hub, sandboxed, and what it asked its back end came back through the door
  const frame = page.locator('mh-app-widget iframe');
  await expect(frame).toHaveAttribute('src', `${CLOUD}/app/${APP}/widgets/switches/index.html?widgetInstanceId=w-1`);
  await expect(frame).toHaveAttribute('sandbox', 'allow-scripts');
  await expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer');
  const widget = page.frameLocator('mh-app-widget iframe');
  await expect(widget.getByText('Schakelaar aan')).toBeVisible({ timeout: 20_000 });

  // its news comes within a few seconds
  await expect.poll(() => home.listening(), { timeout: 15_000 }).toBe(1);
  home.news(false);
  await expect(widget.getByText('Nieuws: uit')).toBeVisible({ timeout: 15_000 });

  // the calendar
  await expect(page.locator('mh-widget-tile').filter({ hasText: 'Tandarts' })).toBeVisible({ timeout: 20_000 });
  expect(await violations()).toEqual([]);

  // the owner unpairs the phone: no more news is asked, and the widget is only shown at home again
  home.unpair();
  await expect(page.locator('mh-app-widget').getByText(/alleen thuis te zien/)).toBeVisible({ timeout: 40_000 });
  const asked = home.asked.length;
  await page.waitForTimeout(12_000);
  expect(home.asked.slice(asked).filter((call) => call === 'app-news')).toEqual([]);
});

test('away from home who is home comes through the door when the key may not see it; moods are only seen at home', async ({ page }) => {
  test.setTimeout(60_000);
  const home = house();
  const { violations } = await open(page, home);
  await expect(page.locator('mh-people-face .unseen')).toHaveText('Wie is thuis: Sanne thuis, Joris weg', { timeout: 20_000 });
  await expect(page.locator('mh-mood-face .say')).toHaveText('Alleen thuis te zien');
  expect(home.asked.filter((call) => call === 'people').length).toBeGreaterThan(0);
  expect(await violations()).toEqual([]);
});
