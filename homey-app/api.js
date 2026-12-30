'use strict';

// For the settings of the app: Homey lets only its own users in. A key goes in and never comes out; a code to pair with only
// comes out when it is asked for. One exception, `sync`: the door for a device away from home, open to anyone through the
// cloud, which keeps to its own pairing. It hands out the shared dashboards, what the widgets on them show and keep, lists
// among it, and the files of the house. A list can be written there too, only where that is on; files cannot.
module.exports = {
  async getState({ homey }) { return homey.app.getState(); },
  async getCode({ homey, body }) { return homey.app.getCode(body); },
  async setRole({ homey, params, body }) { return homey.app.setRole(params.id, body && body.role); },
  async renameDevice({ homey, params, body }) { return homey.app.renameDevice(params.id, body && body.name); },
  async setCameras({ homey, params, body }) { return homey.app.setCameras(params.id, body && body.cameras); },
  async removeDevice({ homey, params }) { return homey.app.removeDevice(params.id); },
  async setFlowKey({ homey, body }) { return homey.app.setFlowKey(body && body.key); },
  async removeFlowKey({ homey }) { return homey.app.removeFlowKey(); },
  // a calendar link goes in and never comes out: only its name, colour and how it is doing
  async addCalendar({ homey, body }) { return homey.app.addCalendar(body && body.link, body && body.name); },
  async removeCalendar({ homey, params }) { return homey.app.removeCalendar(params.id); },
  async resetLooks({ homey }) { return homey.app.resetLooks(); },
  async setRecording({ homey, body }) { return homey.app.setRecording(body && body.on); },
  async wipeRecording({ homey }) { return homey.app.wipeRecording(); },
  // for a test version only: what the app may read for the new widgets, as shapes and counts
  // Open to anyone, without a key: only the body goes on, never the rest of the request.
  async sync({ homey, body }) { return homey.app.sync(body); },
};
