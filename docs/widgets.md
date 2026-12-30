# Making a widget

A widget is a small web page of your own on a tile of the dashboard: HTML, CSS and JavaScript in one file, with a few settings. It runs in a sandboxed frame, gets the values of the theme so it looks at home, and gets from the house what it asked for beforehand and what somebody chose for it when it was placed: devices, a whole room, history, the weather, energy, a photo, and storage of its own.

The easiest way to make one is in the dashboard itself, in [the workbench](#the-workbench). You can also write the file with any other program.

To use a widget file: Edit → Add a tile → Widgets → Add a widget, then paste the file's text (or its share code) or choose the file. The dashboard says what the widget wants before it is added. It is placed only when you tap its plus.

Eight examples are next to this file. They are under the [MIT licence](widgets/LICENSE), so you can begin with one and do with it what you like:

| | |
|---|---|
| `widgets/empty.widget.json` | A title and a line of text, to begin with; it wants nothing |
| `widgets/one-device.widget.json` | How a device is, with a button to switch it on and off |
| `widgets/room-card.widget.json` | One room: its values, the last day, the weather and a photo, in every size from one place to a whole panel |
| `widgets/list.widget.json` | A list to tick off that is the same on every device |
| `widgets/full-panel.widget.json` | The time and up to four rooms, for a whole panel; it keeps clear of what the dashboard draws over a whole screen |
| `widgets/thermostat-ring.widget.json` | Draws the climate tiles of the dashboard as a ring, in every size; see [A widget that draws a tile](#a-widget-that-draws-a-tile) |
| `widgets/gauge.widget.json` | A value on a dial, in the older version 1 |
| `widgets/big-switch.widget.json` | One large on/off button, in version 1 |

## The workbench

Edit → Add a tile → Widgets → **Make a new widget** opens the workbench: the code on one side, a trial of the widget on the other. It needs a screen with some room, such as a laptop or a tablet; on a phone you can only read code there.

You begin with one of five widgets. They are the same as these files above:

- **Empty**: `empty`
- **One device**: `one-device`
- **A room**: `room-card`
- **List with storage**: `list`
- **Whole dashboard**: `full-panel`

You can also open a file there, or go on with one of the own widgets of the house.

- **Trial** starts the widget again after every change. The example house is made up and everything in it may be switched; in **My house** you see your own devices, and the widget controls nothing. Try every size it says it has, light and dark, and for a whole screen also **With an alarm**. Under **Chosen for the trial** you fill in its settings.
- **Problems** says what is wrong and on which line; **Go to line** takes you there. When you use something that is not in `permissions`, **Add the permission** puts it in. A mistake in the script itself is only found when the browser reads it: until that is right, the trial goes on with the code of before.
- **Point at it** and then a tap on a piece of the trial shows where that piece is in your HTML, CSS and JavaScript. The arrow keys choose another piece, Enter goes to the line, Escape stops.
- **Log** has what the widget asked and what came of it.
- While you write `Homey.` or `var(--` you get a list of what there is. Enter takes one over. Tab goes to the next button; indent with Ctrl+] and Ctrl+[.
- A picture that you paste in the code becomes a small `data:` address, without what a photo says of where it was taken.
- **Settings** is a form for the name, the sizes, the permissions and the settings; **File** is the whole file as text.

**Your work is only on this device**, in this browser, until you install it or save it as a file. Emptying the browser throws it away, and Safari can do that after a week without a visit. Save what you want to keep with **File**.

**Install in this house** puts it with the own widgets, as made in this house; that works at home. It is then placed with its plus, like any other. Install it once more after a change and it is another version everywhere it is placed. What came from somebody else first shows what it wants, also when you changed it here.

## The file

This is a whole widget: it counts the lights that are on in a room.

```json
{
  "format": "expressive-home-widget",
  "version": 2,
  "id": "lights-on",
  "name": { "en": "Lights on", "nl": "Lampen aan" },
  "description": { "en": "How many lights are on in a room", "nl": "Hoeveel lampen er in een kamer aan zijn" },
  "icon": "lightbulb",
  "widgetVersion": "1.0.0",
  "permissions": ["devices"],
  "sizes": { "cols": [1, 2], "rows": [1, 2] },
  "settings": [
    { "id": "room", "type": "zone", "title": { "en": "Room", "nl": "Kamer" } }
  ],
  "html": "<div class=\"card\"><span class=\"count\"></span><span class=\"name\"></span></div>",
  "css": "body { margin: 0; } .card { box-sizing: border-box; height: 100vh; padding: var(--tile-pad); display: grid; align-content: center; } .count { font-size: 28px; line-height: 1; font-weight: var(--weight-strong); } .name { color: var(--tile-state-fg); }",
  "js": "function onHomeyReady(Homey) {\n  function show() {\n    const lights = Homey.getDeviceIds('room').map((id) => Homey.devices.get(id)).filter((device) => device.class === 'light');\n    const on = lights.filter((device) => device.capabilities.onoff && device.capabilities.onoff.value === true).length;\n    document.querySelector('.count').textContent = String(on);\n  }\n  document.querySelector('.name').textContent = Homey.__('on');\n  Homey.on('device', show);\n  Homey.on('devices', show);\n  show();\n  Homey.ready();\n}",
  "texts": { "en": { "on": "lights on" }, "nl": { "on": "lampen aan" } }
}
```

Its `js`, easier to read:

```js
function onHomeyReady(Homey) {
  function show() {
    const lights = Homey.getDeviceIds('room').map((id) => Homey.devices.get(id)).filter((device) => device.class === 'light');
    const on = lights.filter((device) => device.capabilities.onoff && device.capabilities.onoff.value === true).length;
    document.querySelector('.count').textContent = String(on);
  }
  document.querySelector('.name').textContent = Homey.__('on');
  Homey.on('device', show);
  Homey.on('devices', show);
  show();
  Homey.ready();
}
```

- `id`: lower-case letters, digits and `-`, at most 40. A widget with the same id is another version of the one the house has.
- `name`, `description`, `title`: a string, or `{ "en": …, "nl": … }`; a name or title at most 60 characters, a description 200.
- `icon`: the name of one of the dashboard's Material Symbols; otherwise the widget icon is used.
- `widgetVersion`: your own number for it, at most 20 characters. Somebody who updates sees both numbers.
- `permissions`: what the widget wants, see below. Say `[]` when it wants nothing.
- `sizes`: the least and the most columns (1 to 4) and rows (1 to 3), as `"cols": [1, 4], "rows": [1, 3]`; what you leave out can be anything. `"panel": true` when it can also fill a whole panel, and `"full": true` when it can also fill the whole screen, see [Full screen](#full-screen). It is placed in its smallest size.
- `settings`: at most 12 settings, see below. They are filled in under "Set up widget" and kept per placed widget.
- `html` is markup only: `<script>` in it never runs and `onclick="…"` attributes are blocked. Put all code in `js`.
- `draws`: only in a widget that draws the tiles of the dashboard itself, see [A widget that draws a tile](#a-widget-that-draws-a-tile).
- `texts`: your own texts per language, at most 200, for `Homey.__(key)`.
- The whole file is at most 100 kB. A file that is not right is refused as a whole.

## What a widget wants

A widget gets nothing it did not ask for in `permissions`, and the dashboard says all of it in plain words before the widget is added. So ask for what you use and nothing else.

| Permission | What it gives |
|---|---|
| `devices` | Reading the devices that somebody chooses in its settings |
| `control` | Controlling those devices too; only together with `devices` |
| `flows` | Starting the flows that are chosen |
| `zones` | The names of all rooms, and which is inside which |
| `history` | The history of the devices it may read; only together with `devices` |
| `weather` | The weather, as the Weather widget has it |
| `energy` | The energy of the house, as the Energy widget has it |
| `boards` | Opening the dashboards that are chosen |
| `assets` | The photo, icon or font that is chosen from the files of the house |
| `storage` | Storage of its own, the same on every device |
| `storage-away` | That storage may also be changed on a phone away from home, once somebody switches that on for it: it begins switched off. Only together with `storage`, and never with `control` or `flows`: what somebody writes from outside must not be able to switch anything at home |

A file with a permission that the dashboard does not know is "for a newer version of Expressive Home". A setting for something the widget did not ask for, such as a room without `devices`, makes the file wrong.

## Settings

Every setting has an `id` (a letter first; letters, digits, `_` and `-`), a `type` and a `title`. `Homey.getSettings()` gives what was chosen, by id.

| Type | What somebody chooses | Fields of its own | What the widget gets |
|---|---|---|---|
| `text`, `textarea` | A text | `default` | The text |
| `number` | A number | `min`, `max`, `default` | The number |
| `checkbox` | Yes or no | `default` | `true` or `false` |
| `dropdown` | One of a list | `values: [{ "id", "title" }]` (at most 30), `default` | The id |
| `device` | One device | | Its id, or `null` |
| `devices` | A few devices | `max`: at most 12 devices, which is also what you get without it; `kind`: only this kind | Their ids |
| `zone` | A room, with or without the rooms inside it | | With `zones` its id, or `null`; otherwise only whether there is one |
| `class` | A kind of devices, such as all lights | `kind`: this kind, so that nobody has to choose it; `zone`: the id of a `zone` setting before it, so that it can keep to that room | The kind, or `null` |
| `capability` | A value of a device | `device`: the id of a `device` setting before it | Its id, or `null` |
| `flow` | A flow | | Its id, or `null` |
| `board` | A dashboard | | Its id, or `null` |
| `asset` | A file of the house | `file`: `image` (also without it), `icon` or `font` | Whether there is one |
| `store` | Where the widget keeps its things. A widget has one at most, and its id is always `store` | | Whether there is one |

- The kinds are `lights`, `switches`, `climate`, `covers`, `media`, `household`, `vehicles`, `water`, `cameras` and `security`: the groups the dashboard itself makes.
- A text, number, checkbox or dropdown that nobody filled in has its `default`; without a default it is not there at all.
- `Homey.getDeviceIds('room')` gives the devices that belong to the setting `room`, whatever its type is. A room or a kind is alive: a device that comes into it later belongs to it at once, and one that leaves it is gone.
- A widget has at most 200 devices of all its settings together.
- When somebody changes a setting, the widget starts again.

## The `Homey` object

Define `function onHomeyReady(Homey) { … }` in `js`; it is called once the page is ready. The names follow Homey's own widgets where they overlap.

### Always there

| | |
|---|---|
| `Homey.ready({ height })` | Shows the widget. Until then the tile shows nothing; after 10 seconds without it, the widget is stopped. |
| `Homey.setHeight(px)` | Asks for a height, between one and four tile heights. Where somebody chose more rows, or a panel, that is the height. |
| `Homey.size()` | How large it is, see below. |
| `Homey.on('size', fn)` | It has another size; `fn` gets what `size()` gives. |
| `Homey.insets()` | The room to leave when the widget is the whole screen: `{ top, right, bottom, left }` in pixels, where the dashboard draws over its sides, and `corner: { at, size }`, the square in the corner `br`, `bl`, `tr` or `tl` where the button of the dashboard is. Everywhere else the sides are 0 and there is no `corner`. |
| `Homey.on('insets', fn)` | That room is another, as when an alarm begins; `fn` gets what `insets()` gives. |
| `Homey.tile.get()` | The tile of the dashboard that this widget draws: `{ kind, name, icon, state, text, value, level, device, size, taken }`; `null` for a widget on a tile of its own. |
| `Homey.on('tile', fn)` | Something about that tile is another; `fn` gets what `tile.get()` gives. |
| `Homey.on('visibility', fn)` | `fn` gets `{ visible }`, see below. |
| `Homey.getSettings()` | The settings of this placed widget. |
| `Homey.on('settings.set', fn)` | There for widgets made for Homey's own dashboard. Here a widget starts again when its settings change. |
| `Homey.getWidgetInstanceId()` | The id of this placed widget. |
| `Homey.__(key)` | A text from `texts`, in the language of the dashboard. |
| `Homey.language()` | `en` or `nl`. |
| `Homey.theme()` | `{ tokens, mode, density }`. |
| `Homey.on('theme', fn)` | The theme changed. |

### Devices, flows and dashboards

| | |
|---|---|
| `Homey.getDeviceIds(setting)` | The devices of one setting; without a name all devices it has. |
| `Homey.devices.get(id)` | `{ id, name, class, available, capabilities: { onoff: { id, value, title, type, units, min, max, step, decimals, setable, getable } } }` of a device it has, with `zoneId` if it asked for `zones`; `null` for any other. |
| `Homey.on('device', fn)` | One of its devices changed; `fn` gets the device. |
| `Homey.on('devices', fn)` | Devices came or went; `fn` gets the ids of all it has now. |
| `Homey.devices.setCapabilityValue(id, capabilityId, value)` | Controls a device; needs `control`. |
| `Homey.openDevice(id)` | Opens the window of a device in the dashboard, while the widget has the focus. |
| `Homey.flows.start(id)` | Starts a chosen flow; needs `flows`. |
| `Homey.openBoard(id)` | Opens a chosen dashboard; needs `boards`, and works only right after somebody tapped or typed in the widget. |

A chosen device that the house does not have at the start is `null` in `getSettings()`; when it comes, you hear it with `devices`.

`setCapabilityValue`, `openDevice`, `flows.start` and `openBoard` resolve to one word: `done`, `declined` (the question of the dashboard was answered no), `refused` (not chosen, not settable, wrong type, too often, or nobody is using the widget) or `not-allowed` (you did not ask for the permission).

### What there is to read

| | |
|---|---|
| `Homey.zones.list()`, `Homey.zones.get(id)` | All rooms in the order of the house, or one of them; needs `zones`. |
| `Homey.history.get(deviceId, capabilityId, period)` | The points of a value; needs `history`. |
| `Homey.weather.get()` | The weather now; needs `weather`. |
| `Homey.on('weather', fn)` | The weather, now and each time it is read again. |
| `Homey.energy.get(period)` | The energy of a `day` (also without a period), `week` or `month`; needs `energy`. |
| `Homey.on('energy', fn)` | The energy of today and of every other period you asked for, each time it is read again. |
| `Homey.assets.get(setting)` | The file that was chosen in a setting; needs `assets`. |
| `Homey.store.get(key)`, `Homey.store.keys(prefix)`, `Homey.store.set(key, value)`, `Homey.store.remove(key)`, `Homey.store.batch(changes)`, `Homey.store.update(key, revision, value)` | What the widget keeps; needs `storage`. See "Keeping things". |
| `Homey.on('store', fn)` | Something of what it keeps changed. |

These never throw. They resolve to `{ ok: true, value }` or to `{ ok: false, reason }`, and so does what `fn` gets for `weather` and `energy`:

| `reason` | |
|---|---|
| `not-allowed` | You did not ask for the permission, the device is not one of yours, or this device may not change what you keep |
| `none` | There is nothing: no such room, no history of this value, no weather in this Homey, no file chosen |
| `unavailable` | It cannot be read now; try again later |
| `too-often` | More than the dashboard allows, see "What a widget can and cannot do" |
| `too-big` | A file that is too large to show away from home, or a value or key that is too large to keep |
| `bad` | The question itself is wrong, such as a period that does not exist |
| `conflict` | Somebody else changed this key meanwhile |
| `full` | There is no room to keep more |
| `gone` | What you kept is no longer there |

## Rooms, history, weather and energy

All times are in milliseconds since 1970. A value that the Homey does not know is `null`.

**A room**: `{ id, name, parentId, icon }`; `parentId` is the room it is inside of.

**History**: the periods are `lastHour`, `last24Hours`, `last7Days` and `last31Days`. The value is `{ unit, start, end, step, points: [{ at, value }] }`, the oldest point first. A point whose `value` is `null` is a moment without a measurement: leave a gap there instead of a line. Only numbers have history here, and only those that the Homey or the app on it records.

**Weather**: `{ at, icon, known, state, temperature, min, max, unit, humidity, daylight, hours, days }`.

- `at` is when the Homey had it. Whether it is too old to show is up to you; the dashboard stops after six hours.
- `icon` is `sunny`, `clear_night`, `partly_cloudy_day`, `partly_cloudy_night`, `cloud`, `rainy`, `weather_snowy`, `thunderstorm` or `foggy`. When `known` is `false` the Homey said something else, and `cloud` is only there to show something.
- `state` is what the Homey calls it, in the language of the Homey.
- `hours` begins with this hour and `days` with tomorrow: `{ time, icon, known, temperature, min, max }`.

**Energy**: `{ totals, slots, devices }`, all in kWh.

- `totals` is `{ consumed, generated, imported, exported, batteryCharged, batteryDischarged }`.
- `slots` has the hours of a day, or the days of a week or month: `{ key, time, consumed, generated }`.
- `devices` has `{ id, consumed }`, only of devices that were chosen for the widget.
- What `Homey.on('energy', fn)` gives also has the `period`.

## Files of the house

```js
const reply = await Homey.assets.get('photo');
if (reply.ok) document.querySelector('img').src = reply.value;
```

- You name the setting, and get only that one file. You never see what it is called.
- An `image` or `icon` is an address that works inside this frame, for `src` or for `url()` in CSS.
- A `font` is loaded when you get it, and is called after its setting: with a setting `letters` you write `font-family: letters`.
- A phone can get a smaller version of a photo.
- When somebody puts another file in its place, the widget starts again.
- A small picture of your own can also be in your file, as a `data:` address.

## Size and visibility

`Homey.size()` gives `{ cols, rows, panel, full, width, height }`. Go by `width` and `height`: that is how large the frame really is, in pixels. `cols` and `rows` are what was chosen for the tile, so they do not count the rows a widget got by asking for height itself, and on a phone there are never more than two columns. `full` is `true` while it fills the whole screen; `panel` is `true` then too. The frame is as large as its tile, so `@media (min-width: …)` and `100vh` in your CSS go by the tile as well.

A tile can be low: on a phone or in the compact density one row is 56 or 60 pixels.

`visible` is `false` while the widget is out of sight, in a tab that is not in front, or under the rest screen of a wall tablet. **Do not go on calculating then**: stop your timers and ask for nothing until it is `true` again. On an old tablet that makes the difference.

```js
let timer = 0;
const work = ({ visible }) => { clearInterval(timer); if (visible) timer = setInterval(showTime, 1000); };
Homey.on('visibility', work);
Homey.on('size', ({ width }) => document.body.classList.toggle('narrow', width < 300));
work({ visible: true });
```

## Full screen

With `"full": true` in `sizes` a widget can be the whole dashboard. Somebody places it on a dashboard with the layout **Panel** and switches on **Full screen**: the sidebar and the header go, and on a phone the bar at the bottom.

What stays is of the dashboard, and is drawn over your widget:

- **A round button in a corner**, that leads to the other dashboards, the rooms and the settings. Whoever places the widget chooses the corner.
- **A bar at the top** during an alarm, or when there is no connection.

Leave room for those. `Homey.insets()` says how much, and `Homey.on('insets', fn)` when that changes:

```js
function leaveRoom({ top, right, bottom, left, corner }) {
  document.body.style.padding = `${top}px ${right}px ${bottom}px ${left}px`;
  document.body.dataset.corner = corner ? corner.at : '';   // no button or text of your own in that corner
}
Homey.on('insets', leaveRoom);
leaveRoom(Homey.insets());
```

- The background may run on below it all; what somebody has to read or press may not.
- `corner.size` is the side of the square that has to stay free, counted from the corner of your widget.
- On an ordinary tile or panel all of it is 0 and there is no `corner`, so the same code is right everywhere.
- **Escape belongs to the dashboard**: it takes the focus out of the widget, and over a whole screen your widget does not even hear it. Use another key, or a button.
- **Swiping to another dashboard does not begin on your widget.** On a phone one can swipe to such a dashboard, and leaves it with the button in the corner.
- While somebody edits the dashboard, and with `#safe`, it is an ordinary panel. So it also has to look right with the sidebar beside it: put `"panel": true` in as well.
- On a wall tablet with Fully Kiosk it does not work yet: there it is an ordinary panel too.

## Keeping things

With `storage` and a setting `store` a widget can keep things. They are the same on every device, and stay when the page closes.

```js
const reply = await Homey.store.set('item:milk', { text: 'Milk', done: false });
```

| | Resolves to `value` |
|---|---|
| `get(key)` | `{ value, revision }`; for a key that is not there `null` and `0` |
| `keys(prefix)` | The keys that begin with it, in order; without a prefix all of them |
| `set(key, value)`, `remove(key)` | `{ waiting }` |
| `batch([{ set: key, value }, { remove: key }])` | `{ waiting }`; however many changes it has, it counts as one |
| `update(key, revision, value)` | `{ revision, waiting }`, only if nobody changed the key since you read that `revision`; `0` is for a key that is not there yet. If somebody did, you get `{ ok: false, reason: 'conflict', value, revision }` with what is there now |

- **Use a key for every line** of a list, such as `item:` with something of its own after it. Two people who add something at the same moment then never lose what the other added. One key with the whole list in it does lose things: the last one to arrive wins.
- A value is anything that JSON can hold: no dates, no functions.
- `waiting: true` means that the change is not on the Homey yet: it is kept on this device and goes there when it can. You do not hear when it arrived. If it is refused later on, you do hear that, with a `reason`.
- Your widget itself comes from the Homey too: a page that opens while the Homey cannot be reached shows it once there is a connection again. A change that still waited on that device is not lost, and goes to the Homey then.
- With a slow connection the answer to a change can take a few seconds, but what you read has the change in it straight away. So show it at once and use the answer for what went wrong, and do not let somebody add the same thing twice in the meantime.
- The `revision` of a key also goes up when an earlier change of this device arrives on the Homey. So look at the `value` that comes with a `conflict`: if that is what you knew, do it once more with the new `revision`.
- `if` does not belong in a `batch` (that gives `bad`); `update` is there for that.
- `Homey.on('store', fn)` gives `{ keys, by, reason }`. `by` is `here` for what this widget on this tile did, and `elsewhere` for everybody else: another device, but also a second tile with the same storage. Read those keys again. There is a `reason` only when something went wrong.
- The first question waits at most 4 seconds for the storage, and then says `unavailable`. So listen to `Homey.on('store', fn)` before you ask anything: once there is something to read you hear it, with all keys, and can read again.
- There is no question for all values at once, and every `get` is a message: read a long list in parts.

One widget can keep at most 64 kB, 500 keys, 8 kB per value and 64 characters per key. It can change things 60 times per minute, and at most 20 times shortly after each other. A change that is `too-often` or `full` was not made.

What a widget keeps belongs to that widget: no other widget can read it. It never goes along in a share code, a widget file or a dashboard that is saved as a file. While the widget is on a dashboard, it does go to every device that is paired with the Homey, also to a phone away from home, through the Homey cloud. Removing the widget does not remove it; that is done in Settings, under Storage of widgets.

## What a widget can and cannot do

- It sees only the devices, flows, dashboards and files chosen in its settings.
- A lock, a garage door or an alarm is never switched directly: the dashboard asks its own question, naming the widget, at most once per 30 seconds.
- At most 20 commands per 10 seconds (opening a device or a dashboard counts too), 10 questions for history per minute and 24 files per minute; what is more is refused.
- At most 200 messages per second, and every question is one; a widget that sends more is stopped.
- The dashboard keeps the internet out; never share anything secret through a widget. The dashboard blocks the internet: `fetch`, WebSockets, and images or fonts from elsewhere do not work. A determined maker may find a way around that, so never put anything secret in a widget, and never let one ask for it.
- No cookies and no storage of the browser, no pop-ups, no alerts; it cannot reach the page around it. A `<form>` is not sent and gives no `submit` either: listen to the button and to the Enter key.
- A widget that leaves its page or loads it again is stopped for good. `document.open()` and `document.write()` stop it as well: the page then no longer hears the dashboard.
- The dashboard asks for a sign of life every 5 seconds; a widget that stays silent for 10 seconds is stopped with "not responding". The dashboard carries on.
- Escape always gives the focus back to the dashboard.
- Just after a tap in a widget, somebody may start to type beside it or open a window of the dashboard. A widget that takes the focus from a field of the dashboard or from that window does not keep it, and one that goes on taking it is stopped, with a button to try again. From a field in another widget it can take it, as the dashboard hears nothing of that; what somebody types there then goes to your widget. So give a field of your own the focus after a tap in the widget, not on a timer.
- Opening the dashboard with `#safe` (or `#veilig`) after its address turns all own widgets off for that visit.
- On a wall tablet with Fully Kiosk a widget from somebody else may not start; it says so on its tile.

## A new version

Give your widget the same `id` and a higher `widgetVersion`. Whoever adds it sees that it replaces the one the house has, and what it wants that the earlier one did not.

- It is in use at once, on every tile and every device. What was chosen for a setting stays, as long as the setting keeps its `id` and its `type`; a new setting begins with its default, so make your widget work without it.
- When there is storage of the earlier version, whoever adds the new one chooses whether that may go on with it or begins with new storage. The old storage stays until somebody removes it.
- A version without `storage-away` can no longer be changed away from home, also not when a later one asks for it again: that is switched on again by hand.
- Read what you kept in an earlier version with care: a value can still have its old shape.

## Looking at home

The theme's values are CSS variables on `:root`, with the same names as in `docs/design/tokens.css`: `var(--c-primary)`, `var(--tile-fg)`, `var(--tile-state-fg)`, `var(--tile-on-bg)`, `var(--font-family)`, `var(--type-label-l-size)`, `var(--tile-pad)`, `var(--motion-spatial)` and so on. `data-mode` (`light`/`dark`) and `data-density` are on the root element. The tile draws its own background and shape; the frame is transparent.

A widget that draws tiles of the dashboard writes on two grounds. On a tile that is on (`Homey.tile.get().state` is `'on'`) use `var(--tile-on-fg)` for what you write and `var(--tile-on-bg)` for the ground; on any other `var(--tile-fg)` and `var(--tile-bg)`. In many themes `--tile-fg` cannot be read on a tile that is on.

Please: targets of at least 48 by 48 pixels, a label for every control (`aria-label`), and no movement with `@media (prefers-reduced-motion: reduce)`.

## A widget that draws a tile

A widget can also draw the tiles of the dashboard itself: one widget for all lamps, or for everything that heats and cools. The dashboard keeps the tile and lends you its inside, one frame for each tile.

This is a whole one. It draws a lamp as a tile that lights up, as bright as the lamp is:

```json
{
  "format": "expressive-home-widget",
  "version": 2,
  "id": "lamp-glow",
  "name": { "en": "Lamp glow", "nl": "Lampgloed" },
  "description": { "en": "Draws a lamp as a tile that lights up", "nl": "Tekent een lamp als een tegel die oplicht" },
  "icon": "lightbulb",
  "widgetVersion": "1.0.0",
  "permissions": [],
  "draws": { "kinds": ["light"] },
  "sizes": { "cols": [1, 4], "rows": [1, 3] },
  "html": "<div class=\"card\"><div class=\"light\"></div><div class=\"words\"><span class=\"name\"></span><span class=\"state\"></span></div></div>",
  "css": "body { margin: 0; } .card { position: relative; height: 100vh; overflow: hidden; color: #f4f2ec; background: #23211c; } .light { position: absolute; inset: 0; background: radial-gradient(circle at 50% 120%, #ffb52e, transparent 75%); transition: opacity .4s; } .words { position: relative; box-sizing: border-box; padding: 8px 14px; display: flex; flex-direction: column; justify-content: end; } .name { font-weight: var(--weight-strong); } .name, .state { flex: none; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } @media (prefers-reduced-motion: reduce) { .light { transition: none; } }",
  "js": "function onHomeyReady(Homey) {\n  const find = (name) => document.querySelector('.' + name);\n  function show() {\n    const tile = Homey.tile.get();\n    if (!tile) return;\n    find('card').dataset.state = tile.state;\n    find('name').textContent = tile.name;\n    find('state').textContent = tile.text;\n    find('light').style.opacity = tile.state === 'on' ? (tile.level ?? 100) / 100 : 0;\n    // keep the words clear of a slider: it lies below them, or beside them on a low tile\n    let { width, height } = tile.size;\n    for (const { x, y } of tile.taken) {\n      // the button in the upper corner: the words are at the bottom\n      if (y < 8 && tile.size.height > 88) continue;\n      if (x > tile.size.width / 3) width = Math.min(width, x);\n      else height = Math.min(height, y);\n    }\n    find('words').style.width = width + 'px';\n    find('words').style.height = height + 'px';\n  }\n  Homey.on('tile', show);\n  show();\n  Homey.ready();\n}"
}
```

Its `js`, easier to read:

```js
function onHomeyReady(Homey) {
  const find = (name) => document.querySelector('.' + name);
  function show() {
    const tile = Homey.tile.get();
    if (!tile) return;
    find('card').dataset.state = tile.state;
    find('name').textContent = tile.name;
    find('state').textContent = tile.text;
    find('light').style.opacity = tile.state === 'on' ? (tile.level ?? 100) / 100 : 0;
    // keep the words clear of a slider: it lies below them, or beside them on a low tile
    let { width, height } = tile.size;
    for (const { x, y } of tile.taken) {
      // the button in the upper corner: the words are at the bottom
      if (y < 8 && tile.size.height > 88) continue;
      if (x > tile.size.width / 3) width = Math.min(width, x);
      else height = Math.min(height, y);
    }
    find('words').style.width = width + 'px';
    find('words').style.height = height + 'px';
  }
  Homey.on('tile', show);
  show();
  Homey.ready();
}
```

`widgets/thermostat-ring.widget.json` is a larger example, with a drawing of its own for every size.

### In the file

- `"draws": { "kinds": […] }` says which tiles it draws, one kind or more:

| Kind | The tile of |
|---|---|
| `light`, `switch`, `button` | A lamp that can be dimmed; something that goes on and off; a button |
| `sensor`, `multi`, `tank`, `generic` | One value; several values; a tank; any other device |
| `climate`, `humidity`, `fan` | What heats or cools; what makes air dry or moist; a fan |
| `cover`, `media`, `guard` | A blind; music and TV; a lock, a garage door or an alarm |
| `vacuum`, `mower`, `appliance`, `fridge`, `cooking` | A robot vacuum; a robot mower; a washing machine and the like; a fridge; an oven or hob |
| `charger`, `car` | A charger; a car |
| `flow` | A button that starts a flow |

- `permissions` is `[]`, and there are no `settings`: such a widget gets the device of its own tile and nothing else. With either of them filled in the file is refused.
- `sizes` says which tiles it can draw. A tile of another size looks like the theme, so make it for as many as you can: `"cols": [1, 4], "rows": [1, 3]` is every tile. `"panel": true` when it can also fill a whole panel; `"full"` is not for such a widget.
- It cannot be placed with a plus. Whoever added it chooses it in **Theme**, under **Templates**, for all tiles of a kind, or in **Tile settings** for one. That belongs to the house and stays with every theme; it never goes along when a theme is shared. Nothing is ever chosen by itself, not for a new kind in a new version either.

### What you hear

`Homey.tile.get()` gives the tile as the dashboard shows it, and `Homey.on('tile', fn)` gives the same each time something of it changes. Draw everything from it again: only what changed is sent, at most a few times per second, but what you get is always the whole tile.

| | |
|---|---|
| `kind` | One of the kinds above |
| `name` | The name on the tile |
| `icon` | The name of its Material Symbol |
| `state` | `on`, `off`, or `neutral` when there is nothing to say of that |
| `text` | The line with the state, in the language of the dashboard, such as “On · 60%”; it can be empty |
| `value` | The large value of a sensor or a tank: `{ text, unit, number }`; otherwise `null` |
| `level` | How far a slider or a tank is, 0 to 100; otherwise `null` |
| `device` | `{ name, class, capabilities }`; `null` for a button that starts a flow. `capabilities` has for each id `{ title, type, value, text, unit }`, and `min`, `max` and `step` where it has those. `text` is the value as the dashboard writes it, `value` as the Homey gives it |
| `size` | `{ cols, rows, width, height, wide }`; `width` and `height` are the pixels of your frame |
| `taken` | What the dashboard needs for itself: `[{ x, y, width, height }]`, in pixels from the upper left corner of your frame |

- **Go by `width` and `height`**, not by `cols` and `rows`: on a phone one row is 60 pixels and there are two columns.
- **Draw your background under all of it, and keep what somebody has to read clear of `taken`**: the slider or the plus and minus lies there on a ground of its own, or the bar of the dashboard along the bottom, which you cannot see through; such a bar is one rectangle as wide as your frame. It can come and go while your widget runs. The button with the three dots in the upper corner counts as well; with a mouse it is only seen when somebody points at the tile.
- A value can be `null`: a thermostat without a target, a sensor that has not measured yet. Draw that too.
- `Homey.theme()`, `Homey.on('theme', fn)`, `Homey.on('visibility', fn)`, `Homey.language()` and `Homey.__(key)` work as in any widget.

### What stays with the dashboard

- **The place, the size, the outline of the tile, the ring around what has the focus, and every tap.** Your frame cannot be touched, not with a key either: a tap opens or switches what it always does, and holding does too. There is no use for a button in it.
- **What it can be set with**, such as a slider, over your drawing.
- **The words for a screen reader.** Yours are not read aloud, so say nothing that the tile does not say itself.
- **Alarms.** During an alarm the dashboard draws its own alarm tile, and also when the device does not answer. You hear only `visible: false` then, and never that there is an alarm: such a value is not in `capabilities` either. When it is over you are seen again, and get the tile as it is then. So keep your drawing: do not empty it.
- **The real state of a lock, a garage door, an alarm or a sensor that guards something.** The dashboard writes it in a bar of its own along the bottom of the tile, from edge to edge: an icon, the name of the device and the state in words, in one block with the button to hold where there is one. The same bar says that a device is stuck, that its battery is almost empty or that a value is past a limit, and it has the name of the flow on a button that starts one. It covers what you draw there, so do not repeat it: draw above it. The tile gets higher for it where needed; where there is still no room, as on a compact tile, the dashboard draws that tile itself.
- **What an alarm looks like.** What a widget draws comes from its maker, and the dashboard does not check what it says: a drawing on a harmless tile can look like an alarm. A real alarm always shows in the dashboard’s own red tile and message. So never draw anything that looks like one.
- **The edge of a value that asks attention**, with a limit that somebody set.

A widget that draws a tile controls nothing, keeps nothing and has no other devices. The dashboard says so before it is added: “No storage, no other devices, no key, nothing outside its own tile. The dashboard blocks the internet; never share anything secret through a widget.”

### Light on an old tablet

Every tile is a frame, and frames cost memory. So there are limits:

- At most 16 tiles are drawn at once on a laptop, and 8 on a wall tablet or a phone. The others look like the theme. Whoever comes into view first goes first.
- Two start at a time, when their tile is in view and nobody is scrolling. Until you call `Homey.ready()`, the tile looks like the theme.
- A tile that is out of view for 30 seconds loses its frame. It starts again when it comes back, so keep nothing in a variable that you cannot draw from `Homey.tile.get()`.
- A widget that does not start, or stops answering, twice on a screen draws nothing there any more, until somebody asks for it again in **Tile settings** or opens the page again.
- Let nothing move that need not move, and stop when `visible` is `false`.

It draws nothing in high contrast, with `#safe`, and for now on a wall tablet with Fully Kiosk.

## Sending it in

There is a [gallery on the internet](https://diments.github.io/expressive-home-themes/?type=widgets) with widgets that others made. To put yours in it: open it in the workbench, or in the list of own widgets, and tap **Submit**. That copies the code and opens a form on GitHub, for which you need an account there. It asks three things:

- **Share code**: the text that begins with `EW`, at most 60,000 characters. Pictures inside your file count, so keep them small, or let people choose one from the files of their own house.
- **Short sentence**: what it shows or does, at most 200 characters.
- **License**: that you made it yourself and share it under the MIT licence, so that everybody may use and change it.

Then a check reads it, and answers in the form:

- It has to be a good widget file with an `id` that nobody else has. An `id` belongs to your account on GitHub, also when you change its name. A new version of yours has the same `id` and a higher `widgetVersion`.
- It looks for **red flags**: asking something from the internet (`fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, a call between browsers), an address of a website, loading or making up code (`import()`, `eval`, `Function`, `.constructor()`), another frame, going to another page, reaching for Fully Kiosk, a field for a password, characters that cannot be seen, a very long line, or a long piece that nobody can read. A flag refuses nothing, but it stands on the card for everybody. So write your code to be read, and do not shrink it.
- It takes out of your pictures where they were made.
- It runs the widget once for ten seconds on an example house, without a network, and makes three pictures: light, dark and on a phone. Of a widget that draws tiles four of its first kind are shown, and two on a phone. A widget that does not call `Homey.ready()` in that time is refused.

After that a person looks at it: a widget is in the gallery only when the owner of the gallery says yes, and that goes for every new version as well. Nobody gets a new version by itself. People copy the code from the gallery and paste it in their own dashboard, which shows them what it wants.

## Version 1

A file of version 1 goes on working as it is, and stays as it is: nothing is ever added to it.

```json
{
  "format": "expressive-home-widget",
  "version": 1,
  "id": "gauge",
  "name": { "en": "Gauge", "nl": "Meter" },
  "description": { "en": "One value of a device on a dial" },
  "icon": "speed",
  "widgetVersion": "1.0.0",
  "sizes": ["single", "wide"],
  "settings": [
    { "id": "device", "type": "device", "title": { "en": "Device", "nl": "Apparaat" } },
    { "id": "capability", "type": "capability", "device": "device", "title": "Value" },
    { "id": "min", "type": "number", "title": "Lowest", "default": 0 }
  ],
  "html": "<div class=\"gauge\">…</div>",
  "css": ".gauge { color: var(--tile-fg); }",
  "js": "function onHomeyReady(Homey) { …; Homey.ready(); }",
  "texts": { "en": { "none": "No value" }, "nl": { "none": "Geen waarde" } }
}
```

- `sizes`: `single` (one place) and/or `wide` (two places); the first is used when it is placed.
- It has no `permissions`: its settings say it all. The devices it asks for it can read and control, and the flows it can start.
- Its settings are `text`, `textarea`, `number`, `checkbox`, `dropdown`, `device`, `capability` and `flow`.
- Of the questions above that need a permission it can only control devices and start flows. It hears nothing of `devices`, but it does have `size` and `visibility`.

## Widgets of other apps

With a key with full access on the app's settings page, the dashboard can also show the widgets that other apps on the Homey bring along. They run in the same kind of sandboxed frame and look as their app made them. What such a widget asks of its own app goes through the app on the Homey, with the key, which never leaves the Homey.

Live news: when an app sends its widget news (`this.homey.api.realtime(name, data)`), the widget hears it with `Homey.on(name, fn)`, as on Homey's own dashboard. The app on the Homey listens only to apps of widgets that stand on a dashboard and that the Homey lists, passes on only the names a widget listens to, and holds every app to 20 messages and 64 KB a second (the newest of each name comes when it may). The settings page says whether it works.

Good to know:

- Every paired device can get the live news of an app whose widget stands on a dashboard, as it can already ask such a widget's own app for its data. Never let a widget carry anything secret.
- Homey's own script in a widget page does not check who a message comes from, so in some browsers widgets of different apps could send each other false news. The dashboard cannot change that script.
- The way the dashboard talks with these widget pages is Homey's own and not documented; an update of the Homey can change it.
