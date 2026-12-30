'use strict';

const path = require('node:path');
const Homey = require('homey');
const { HomeyAPIV3Local } = require('homey-api');

/** Where the dashboard is, on the own network. */
const PORT = 8790;

/** The flow cards, and what they make of the night of the wall tablets. */
const NIGHT_CARDS = { night_on: true, night_off: false };

const isRole = (value) => value === 'use' || value === 'edit';
const MODES = ['light', 'dark', 'auto'];
/** How long a message or a camera on a wall tablet stays, by the choice in the card. */
const MESSAGE_FOR = { 10: 10, 30: 30, 60: 60, 300: 300, ok: 'ok' };
const chosen = (choice) => (choice && typeof choice.id === 'string' ? choice.id : null);
/** What each card of the wall tablets has the tablet do; null when the card is not filled in. */
const WALL_CARDS = {
  wall_show: (args) => (chosen(args.board) === null ? null : { do: 'show', board: chosen(args.board) }),
  wall_wake: () => ({ do: 'wake' }),
  wall_message: (args) => (typeof args.text === 'string' && typeof args.for === 'string' && Object.hasOwn(MESSAGE_FOR, args.for)
    ? { do: 'message', text: args.text, for: MESSAGE_FOR[args.for] } : null),
  wall_camera: (args) => (chosen(args.camera) !== null && typeof args.for === 'string' && Object.hasOwn(MESSAGE_FOR, args.for)
    ? { do: 'camera', deviceId: chosen(args.camera), for: MESSAGE_FOR[args.for] } : null),
};

class ExpressiveHomeApp extends Homey.App {
  async onInit() {
    this.server = null;
    this.problem = null;
    for (const [id, night] of Object.entries(NIGHT_CARDS)) {
      this.homey.flow.getActionCard(id).registerRunListener(async () => {
        if (!this.server) throw new Error(this.homey.__('flow.notRunning'));
        this.server.setNight(night);
        return true;
      });
    }
    const theme = this.homey.flow.getActionCard('theme_set');
    theme.registerArgumentAutocompleteListener('theme', async (query) => (this.server ? this.server.themeChoices(query || '') : []));
    theme.registerRunListener(async (args) => {
      if (!this.server) throw new Error(this.homey.__('flow.notRunning'));
      const id = args && args.theme && args.theme.id;
      if (typeof id !== 'string' || !this.server.setHouseTheme(id)) throw new Error(this.homey.__('flow.themeGone'));
      return true;
    });
    for (const [id, action] of Object.entries(WALL_CARDS)) {
      const card = this.homey.flow.getActionCard(id);
      card.registerArgumentAutocompleteListener('tablet', async (query) => (this.server ? this.server.wallTablets(query || '') : []));
      if (id === 'wall_show') card.registerArgumentAutocompleteListener('board', async (query) => (this.server ? this.server.wallBoards(query || '') : []));
      if (id === 'wall_camera') card.registerArgumentAutocompleteListener('camera', async (query) => (this.server ? this.server.wallCameras(query || '') : []));
      card.registerRunListener(async (args) => {
        if (!this.server) throw new Error(this.homey.__('flow.notRunning'));
        const target = chosen(args && args.tablet);
        const what = args ? action(args) : null;
        if (target === null || what === null) throw new Error('not-possible');
        const result = await this.server.wallSend(target, what);
        if (!result.ok) throw new Error(this.homey.__(`flow.wall-${result.why}`));
        return true;
      });
    }
    this.homey.flow.getActionCard('mode_set').registerRunListener(async (args) => {
      if (!this.server) throw new Error(this.homey.__('flow.notRunning'));
      const mode = args && args.mode;
      if (!MODES.includes(mode)) throw new Error('not-possible');
      this.server.setHouseMode(mode);
      return true;
    });
    try {
      // the server is one bundled file (npm run homey-app)
      const { startHomeServer } = await import('./lib/server.mjs');
      this.server = await startHomeServer({
        homey: this.homey, HomeyAPIV3Local, folder: path.join(__dirname, 'public'), userdata: '/userdata', port: PORT, log: (message) => this.log(message),
      });
      this.log(`Serving the dashboard on port ${PORT}`);
    } catch (error) {
      this.problem = error.code === 'EADDRINUSE' ? 'port' : 'start';
      this.error('Could not start', error);
    }
  }

  async onUninit() {
    if (this.server) await this.server.close();
  }

  /** The door for a device away from home: the server answers, and never with an error it throws. */
  async sync(body) {
    if (!this.server) return { error: 'not-running' };
    try {
      return await this.server.door(body);
    } catch {
      return { error: 'bad' };
    }
  }

  /** What the settings show; asked every few seconds, so nothing here waits for anything. */
  async getState() {
    if (!this.server) return { running: false, problem: this.problem };
    const { server } = this;
    return { running: true, connected: server.connected(), devices: server.devices(), hasCameras: server.hasCameras ? server.hasCameras() : false, flowKey: server.flowKey(), codes: server.codes(), away: server.awayCodes ? server.awayCodes() : null, buttons: server.buttons(), recording: server.recording(), appLive: server.appLive(), calendars: server.calendars() };
  }

  /** The code that another device pairs with; a new one when none is open, or when that is asked for. */
  async getCode(body) {
    const { slot = 'scan', role = null, fresh = false } = body || {};
    if (!this.server || (slot !== 'scan' && slot !== 'here' && slot !== 'away') || (role !== null && !isRole(role))) throw new Error('not-possible');
    // a phone away from home: a code of eight digits of its own, made only on purpose
    if (slot === 'away') return this.server.awayCode(role);
    return this.server.code(slot, role, fresh === true);
  }

  setRole(id, role) {
    if (!this.server || !isRole(role)) throw new Error('not-possible');
    return this.server.setRole(id, role);
  }

  /** Another name for a paired device, as the flow cards show it. */
  async renameDevice(id, name) {
    if (!this.server || typeof name !== 'string') throw new Error('not-possible');
    return this.server.renameDevice(id, name);
  }

  setCameras(id, cameras) {
    if (!this.server || typeof cameras !== 'boolean') throw new Error('not-possible');
    return this.server.setCameras(id, cameras);
  }

  removeDevice(id) {
    return this.server ? this.server.removeDevice(id) : false;
  }

  /** Keeps the key for flows when the hub takes it; what comes back is only what became of it. */
  async setFlowKey(key) {
    if (!this.server) throw new Error('not-possible');
    return { result: await this.server.setFlowKey(key) };
  }

  removeFlowKey() {
    if (!this.server) throw new Error('not-possible');
    this.server.removeFlowKey();
    return true;
  }

  /** A calendar link with a name; what comes back is only whether it was taken and how its first reading went. */
  async addCalendar(link, name) {
    if (!this.server) throw new Error('not-possible');
    return this.server.addCalendar(link, name);
  }

  removeCalendar(id) {
    if (!this.server || typeof id !== 'string') throw new Error('not-possible');
    return { result: this.server.removeCalendar(id) };
  }

  /** "Zelf opnemen wat Homey niet bijhoudt", on or off. */
  setRecording(on) {
    if (!this.server || typeof on !== 'boolean') throw new Error('not-possible');
    this.server.setRecording(on);
    return true;
  }

  /** "Opname wissen": what the app recorded goes from Insights. */
  async wipeRecording() {
    if (!this.server) throw new Error('not-possible');
    await this.server.wipeRecording();
    return true;
  }

  /** "Alle apparaten weer in Rustig": the house and every dashboard; each device follows the house again. */
  resetLooks() {
    if (!this.server) throw new Error('not-possible');
    this.server.resetLooks();
    return true;
  }
}

module.exports = ExpressiveHomeApp;
