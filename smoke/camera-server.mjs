// Standalone camera smoke server: runs the built Homey app server with synthetic camera devices and PNG snapshots.
// Kept separate from smoke/homey-server.mjs so the camper smoke test stays untouched.
import { createServer } from 'node:http';
import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { startHomeServer } from '../homey-app/lib/server.mjs';

const [port, controlPort] = process.argv.slice(2).map(Number);
const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const folder = mkdtempSync(join(tmpdir(), 'mh-cam-smoke-'));
cpSync(at('../homey-app/public'), folder, { recursive: true });

// Minimal pure-Node PNG encoder for realistic gradient camera snapshots (zero external deps).
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  crcTable[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const tag = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([tag, data])), 0);
  return Buffer.concat([len, tag, data, crc]);
}
function makeScenePng(width, height, topRgb, midRgb, groundRgb, accentRgb) {
  const rows = [];
  for (let y = 0; y < height; y += 1) {
    const row = Buffer.alloc(1 + width * 3);
    row[0] = 0;
    const t = y / Math.max(1, height - 1);
    for (let x = 0; x < width; x += 1) {
      const u = x / Math.max(1, width - 1);
      let rgb;
      if (t < 0.52) {
        const s = t / 0.52;
        rgb = [0, 1, 2].map((i) => Math.round(topRgb[i] * (1 - s) + midRgb[i] * s));
      } else {
        const s = (t - 0.52) / 0.48;
        rgb = [0, 1, 2].map((i) => Math.round(groundRgb[i] * (1 - s * 0.25)));
      }
      // Subtle architectural band / driveway strip for visual depth.
      if (t > 0.42 && t < 0.58 && u > 0.14 && u < 0.44) rgb = accentRgb;
      if (t > 0.58 && Math.abs(u - (0.5 + (t - 0.58) * 0.45)) < 0.015) rgb = [235, 232, 224];
      const off = 1 + x * 3;
      row[off] = rgb[0];
      row[off + 1] = rgb[1];
      row[off + 2] = rgb[2];
    }
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const compressed = deflateSync(Buffer.concat(rows));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', compressed),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const scenes = {
  driveway: makeScenePng(320, 180, [118, 158, 198], [202, 218, 232], [116, 122, 114], [78, 86, 94]),
  garden: makeScenePng(320, 180, [96, 142, 184], [186, 214, 196], [84, 118, 76], [108, 92, 74]),
  flood: makeScenePng(320, 180, [42, 58, 82], [78, 96, 118], [58, 72, 62], [228, 198, 128]),
  front: makeScenePng(320, 180, [132, 166, 196], [216, 220, 212], [128, 120, 110], [92, 74, 64]),
  package: makeScenePng(320, 180, [152, 144, 132], [176, 164, 148], [112, 102, 92], [192, 146, 98]),
};

const local = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  const name = url.pathname.split('/').pop();
  if (url.pathname.startsWith('/api/image/') && name && name in scenes) {
    const body = scenes[name];
    res.writeHead(200, { 'content-type': 'image/png', 'content-length': String(body.length) });
    res.end(body);
    return;
  }
  res.writeHead(404);
  res.end();
});
await new Promise((resolve) => local.listen(0, '127.0.0.1', resolve));

const nowIso = new Date(Date.now() - 12_000).toISOString();
const zones = {
  'zone-out': { id: 'zone-out', name: 'Buiten', parent: null, icon: 'home' },
  'zone-hall': { id: 'zone-hall', name: 'Hal', parent: 'zone-out', icon: 'door_front' },
};
const devices = {
  'cam-driveway': {
    id: 'cam-driveway', name: 'Oprit', zone: 'zone-out', class: 'camera', available: true,
    capabilities: ['alarm_motion', 'alarm_tamper'],
    capabilitiesObj: {
      alarm_motion: { id: 'alarm_motion', title: 'Beweging', type: 'boolean', getable: true, setable: false, value: false },
      alarm_tamper: { id: 'alarm_tamper', title: 'Sabotage', type: 'boolean', getable: true, setable: false, value: false },
    },
    images: [{ id: 'img-driveway', title: 'Oprit', type: 'camera', imageObj: { id: 'obj-driveway', url: '/api/image/driveway', lastUpdated: nowIso } }],
  },
  'cam-flood': {
    id: 'cam-flood', name: 'Achtertuin', zone: 'zone-out', class: 'camera', available: true,
    capabilities: ['alarm_motion', 'onoff'],
    capabilitiesObj: {
      alarm_motion: { id: 'alarm_motion', title: 'Beweging', type: 'boolean', getable: true, setable: false, value: true },
      onoff: { id: 'onoff', title: 'Schijnwerper', type: 'boolean', getable: true, setable: true, value: true },
    },
    images: [{ id: 'img-flood', title: 'Achtertuin', type: 'camera', imageObj: { id: 'obj-flood', url: '/api/image/flood', lastUpdated: nowIso } }],
  },
  'cam-garden': {
    id: 'cam-garden', name: 'Zijtuin', zone: 'zone-out', class: 'camera', available: true,
    capabilities: ['alarm_motion', 'measure_battery', 'alarm_battery'],
    capabilitiesObj: {
      alarm_motion: { id: 'alarm_motion', title: 'Beweging', type: 'boolean', getable: true, setable: false, value: false },
      measure_battery: { id: 'measure_battery', title: 'Batterij', type: 'number', getable: true, setable: false, value: 74, units: '%', min: 0, max: 100 },
      alarm_battery: { id: 'alarm_battery', title: 'Batterij bijna leeg', type: 'boolean', getable: true, setable: false, value: false },
    },
    images: [{ id: 'img-garden', title: 'Zijtuin', type: 'camera', imageObj: { id: 'obj-garden', url: '/api/image/garden', lastUpdated: nowIso } }],
  },
  'doorbell-front': {
    id: 'doorbell-front', name: 'Voordeur', zone: 'zone-hall', class: 'doorbell', available: true,
    capabilities: ['alarm_motion', 'measure_battery'],
    capabilitiesObj: {
      alarm_motion: { id: 'alarm_motion', title: 'Beweging', type: 'boolean', getable: true, setable: false, value: false },
      measure_battery: { id: 'measure_battery', title: 'Batterij', type: 'number', getable: true, setable: false, value: 88, units: '%', min: 0, max: 100 },
    },
    images: [
      { id: 'img-front', title: 'Voordeur', type: 'camera', imageObj: { id: 'obj-front', url: '/api/image/front', lastUpdated: nowIso } },
      { id: 'img-package', title: 'Pakket', type: 'camera', imageObj: { id: 'obj-package', url: '/api/image/package', lastUpdated: nowIso } },
    ],
  },
  'cam-empty': {
    id: 'cam-empty', name: 'Schuur', zone: 'zone-out', class: 'camera', available: true,
    capabilities: ['alarm_motion'],
    capabilitiesObj: {
      alarm_motion: { id: 'alarm_motion', title: 'Beweging', type: 'boolean', getable: true, setable: false, value: false },
    },
    images: [],
  },
  'lock-front': {
    id: 'lock-front', name: 'Slot voordeur', zone: 'zone-hall', class: 'lock', available: true,
    capabilities: ['locked'],
    capabilitiesObj: {
      locked: { id: 'locked', title: 'Vergrendeld', type: 'boolean', getable: true, setable: true, value: true },
    },
  },
};

const settings = new Map([['sharedLayouts', { revision: 1, layouts: {}, sectionSeeds: {} }]]);
const imageListeners = new Map();
class FakeApi {
  constructor() {
    this.sessions = { getSessionMe: async () => ({ scopes: ['homey.device', 'homey.zone.readonly', 'homey.flow.readonly', 'homey.insights.readonly', 'homey.system.readonly'] }) };
    this.devices = {
      connect: async () => {},
      on: () => {},
      getDevices: async () => Object.fromEntries(Object.entries(devices).map(([id, d]) => [id, { ...structuredClone(d), makeCapabilityInstance: () => {} }])),
      setCapabilityValue: async ({ deviceId, capabilityId, value }) => { devices[deviceId].capabilitiesObj[capabilityId].value = value; },
    };
    this.images = {
      connect: async () => {},
      on: (event, listener) => { imageListeners.set(event, listener); },
      getImages: async () => ({}),
    };
    this.zones = { getZones: async () => zones };
    this.system = { getInfo: async () => ({}) };
    // the rest screen of a wall tablet asks for the weather of the hub
    this.weather = { getWeather: async () => ({ when: new Date().toISOString(), iconId: 'partly-cloudy-day', state: 'Half bewolkt', temperature: 7, temperatureCelsius: 7, temperatureMax: 9, temperatureMin: 3, temperatureUnits: '°C', humidity: 0.8, pressure: 1.01 }) };
    this.flow = { getFlows: async () => ({}), getAdvancedFlows: async () => ({}) };
    this.insights = { getLogs: async () => ({}), getLogEntries: async () => null };
  }
  on() {}
  destroy() {}
}

const app = await startHomeServer({
  homey: {
    version: '13.5.5',
    settings: { get: (k) => settings.get(k), set: (k, v) => settings.set(k, structuredClone(v)), unset: (k) => settings.delete(k) },
    api: { getOwnerApiToken: async () => 'smoke-token', getLocalUrl: async () => `http://127.0.0.1:${local.address().port}` },
    cloud: { getHomeyId: async () => '5f2a00000000000000000c99', getLocalAddress: async () => '127.0.0.1:80' },
    flow: { getTriggerCard: () => ({ getArgumentValues: async () => [], on: () => {}, registerRunListener: () => {}, trigger: async () => {} }) },
    insights: { createLog: async () => ({}), getLog: async () => { throw Object.assign(new Error('not found'), { statusCode: 404 }); }, deleteLog: async () => {} },
  },
  HomeyAPIV3Local: FakeApi,
  folder,
  port,
  log: () => {},
  addressTimeout: 300,
});

const actions = {
  '/code': ({ role = 'edit' }) => app.newCode(role),
  '/devices': () => app.devices(),
  '/cameras': ({ name, cameras }) => app.setCameras(app.devices().find((d) => d.name === name)?.id ?? '', cameras),
  // a card of the wall tablets as a flow runs it: to a device by its name, or to all wall tablets
  '/wall': ({ name, action }) => app.wallSend(name === 'all' ? 'all' : app.devices().find((d) => d.name === name)?.id ?? 'none', action),
  '/wall-cameras': ({ query = '' }) => app.wallCameras(query),
};

createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const act = actions[req.url];
  res.writeHead(act ? 200 : 404, { 'content-type': 'application/json' });
  res.end(JSON.stringify(act ? await act(body ? JSON.parse(body) : {}) : null));
}).listen(controlPort, '127.0.0.1');
