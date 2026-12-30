import { expect, test } from 'vitest';
import { ICON_NAMES, ICONS } from '../../src/ui/icons/icons';
import { ICON_LIBRARY } from '../../src/ui/icons/library';

/** The icons the app itself draws; the library adds those the owner can choose. */
const OWN = ['dashboard', 'palette', 'settings', 'home', 'cloud', 'cloud_off', 'progress_activity', 'warning', 'visibility', 'science', 'lightbulb',
  'power', 'toggle_on', 'thermostat', 'humidity_percentage', 'co2', 'air', 'water_drop', 'shield', 'person', 'sensors', 'door_front', 'detector_smoke',
  'water_damage', 'lock', 'mode_heat', 'mode_fan', 'touch_app', 'settings_remote', 'satellite_alt', 'electrical_services', 'bolt', 'battery_5_bar',
  'battery_alert', 'solar_power', 'trending_up', 'trending_down', 'play_arrow', 'play_circle', 'check_circle', 'error', 'cancel', 'link_off', 'more_vert',
  'close', 'check', 'chevron_right', 'colorize', 'light_mode', 'dark_mode', 'brightness_auto', 'view_agenda', 'density_small', 'logout', 'key', 'key_off',
  'tablet', 'bedtime', 'link', 'lan', 'wifi_off', 'devices_other', 'category', 'info', 'sync', 'radio_button_checked', 'radio_button_unchecked', 'live_tv',
  // a house
  'blinds', 'curtains', 'vertical_shades', 'roller_shades', 'remove', 'keyboard_arrow_up', 'keyboard_arrow_down', 'stop', 'skip_previous', 'pause', 'skip_next', 'volume_up', 'volume_off', 'shuffle', 'repeat', 'repeat_one',
  'garage_home', 'notifications_active', 'countertops', 'shield_lock', 'refresh', 'lock_open', 'ac_unit', 'tv', 'speaker', 'music_note', 'power_settings_new',
  // the edit mode
  'edit', 'add', 'add_circle', 'undo', 'search', 'delete', 'drag_indicator', 'drive_file_move', 'arrow_back', 'arrow_forward', 'arrow_upward', 'arrow_downward', 'download', 'upload', 'restart_alt', 'check_box', 'check_box_outline_blank',
  // themes
  'share', 'content_copy', 'history', 'contrast', 'verified_user', 'redo',
  // widgets
  'sticky_note_2', 'block', 'code', 'apps', 'speed', 'hourglass_top',
  // the theme gallery
  'open_in_new',
  // weather and energy
  'partly_cloudy_night', 'weather_snowy', 'thunderstorm', 'foggy',
  // fans, vacuum cleaners, white goods, charge points and cars
  'cleaning_services', 'dishwasher', 'electric_car', 'swap_horiz', 'home_pin',
  'oven_gen', 'skillet_cooktop', 'range_hood', 'humidity_low', 'humidity_high', 'door_open', 'calendar_add_on',
  // wider or narrower tiles on a phone
  'fit_width',
  // tiles and sections hidden by their conditions
  'visibility_off', 'show_chart',
  // digits on the page itself
  'backspace',
  // flexible dashboard layouts
  'grid_view',
  // cameras
  'videocam_off', 'eco', 'open_in_full', 'close_fullscreen',
  // pop-ups, texts with values in them and swiping
  'bottom_sheets', 'playlist_add', 'swipe', 'chevron_left',
  // files, photos and lists
  'folder', 'image', 'text_fields', 'interests', 'photo_library', 'wallpaper', 'add_photo_alternate', 'slideshow', 'checklist',
  // templates: the blocks and what is done with them
  'view_column', 'layers', 'space_bar', 'label', 'chat_bubble', 'pin', 'linear_scale', 'donut_large', 'sell', 'view_quilt', 'data_object', 'format_indent_increase', 'format_indent_decrease',
  // what a tile does when it is held or tapped twice, the screens it is shown on, and the sky
  'touch_long', 'touch_double', 'laptop_windows', 'wb_twilight',
  // a widget over the whole screen, and the workbench where one is made
  'ads_click', 'fullscreen', 'terminal', 'flag', 'handyman',
  // floor plans
  'zoom_in', 'zoom_out', 'fit_screen', 'arrow_selector_tool', 'crop_square', 'grid_on', 'add_location_alt', 'rotate_right', 'pentagon', 'window', 'flip'];

const EXPECTED = [...new Set([...OWN, ...ICON_LIBRARY.flatMap((g) => g.icons.map((icon) => icon.name))])];

test('the module has exactly the icons the app uses and the library offers', () => {
  expect([...ICON_NAMES].sort()).toEqual([...EXPECTED].sort());
  expect(Object.keys(ICONS).sort()).toEqual([...EXPECTED].sort());
});

test('every icon has an outlined and a filled drawing', () => {
  for (const [name, icon] of Object.entries(ICONS)) {
    expect([name, icon.outline.includes('<svg')]).toEqual([name, true]);
    expect([name, icon.fill.includes('<svg')]).toEqual([name, true]);
  }
});

test('the icons of pop-ups, texts with values and swiping are drawn outlined and filled', () => {
  for (const name of ['bottom_sheets', 'playlist_add', 'swipe', 'chevron_left'] as const) {
    expect([name, ICONS[name]?.outline.includes('<path'), ICONS[name]?.fill.includes('<path')]).toEqual([name, true, true]);
    // the controls of the app, not a choice for a tile
    expect(ICON_LIBRARY.flatMap((group) => group.icons.map((icon) => icon.name))).not.toContain(name);
  }
  expect(ICONS.swipe.outline).not.toBe(ICONS.swipe.fill);
});

test('the icons of files, photos and lists are drawn outlined and filled', () => {
  for (const name of ['folder', 'image', 'text_fields', 'interests', 'photo_library', 'wallpaper', 'add_photo_alternate', 'slideshow', 'checklist'] as const) {
    expect([name, ICONS[name]?.outline.includes('<path'), ICONS[name]?.fill.includes('<path')]).toEqual([name, true, true]);
    // the controls of the app, not a choice for a tile
    expect(ICON_LIBRARY.flatMap((group) => group.icons.map((icon) => icon.name))).not.toContain(name);
  }
  expect(ICONS.folder?.outline).not.toBe(ICONS.folder?.fill);
});

test('the icons of the blocks of a template are drawn outlined and filled', () => {
  for (const name of ['view_column', 'layers', 'space_bar', 'label', 'chat_bubble', 'pin', 'linear_scale', 'donut_large', 'sell', 'view_quilt', 'data_object', 'format_indent_increase', 'format_indent_decrease'] as const) {
    expect([name, ICONS[name]?.outline.includes('<path'), ICONS[name]?.fill.includes('<path')]).toEqual([name, true, true]);
    // the controls of the app, not a choice for a tile
    expect(ICON_LIBRARY.flatMap((group) => group.icons.map((icon) => icon.name))).not.toContain(name);
  }
  // those that stand for something else already are used again
  for (const name of ['view_agenda', 'grid_view', 'category', 'text_fields', 'image', 'show_chart', 'radio_button_checked', 'tune', 'toggle_on', 'code', 'drag_indicator'] as const) expect(ICON_NAMES).toContain(name);
  expect(ICONS.sell.outline).not.toBe(ICONS.sell.fill);
});

test('the icons of gestures, of a laptop and of the sky are drawn outlined and filled', () => {
  for (const name of ['touch_long', 'touch_double', 'laptop_windows', 'wb_twilight'] as const) {
    expect([name, ICONS[name]?.outline.includes('<path'), ICONS[name]?.fill.includes('<path')]).toEqual([name, true, true]);
    expect(ICON_LIBRARY.flatMap((group) => group.icons.map((icon) => icon.name))).not.toContain(name);
  }
  // beside those that are there already
  for (const name of ['touch_app', 'mobile', 'tablet', 'devices', 'palette', 'lightbulb', 'lock', 'visibility_off', 'check'] as const) expect(ICON_NAMES).toContain(name);
});

test('the icons of a widget over the whole screen and of the workbench are drawn outlined and filled', () => {
  for (const name of ['ads_click', 'fullscreen', 'terminal', 'flag', 'handyman', 'format_indent_increase', 'format_indent_decrease'] as const) {
    expect([name, ICONS[name]?.outline.includes('<path'), ICONS[name]?.fill.includes('<path')]).toEqual([name, true, true]);
    // the controls of the app, not a choice for a tile
    expect(ICON_LIBRARY.flatMap((group) => group.icons.map((icon) => icon.name))).not.toContain(name);
  }
});

test('the icons of a floor plan are drawn outlined and filled', () => {
  for (const name of ['zoom_in', 'zoom_out', 'fit_screen', 'arrow_selector_tool', 'crop_square', 'grid_on', 'add_location_alt', 'rotate_right', 'pentagon', 'window', 'flip'] as const) {
    expect([name, ICONS[name]?.outline.includes('<path'), ICONS[name]?.fill.includes('<path')]).toEqual([name, true, true]);
    // the controls of the app, not a choice for a tile
    expect(ICON_LIBRARY.flatMap((group) => group.icons.map((icon) => icon.name))).not.toContain(name);
  }
  // beside those that are there already
  for (const name of ['map', 'view_agenda', 'text_fields', 'chair', 'door_front', 'stairs', 'link', 'delete', 'more_vert'] as const) expect(ICON_NAMES).toContain(name);
});

test('the two drawings of an icon differ', () => {
  expect(ICONS.lightbulb.outline).not.toBe(ICONS.lightbulb.fill);
});

test('no drawing carries a style attribute, which the content security policy would block', () => {
  for (const icon of Object.values(ICONS)) expect(`${icon.outline}${icon.fill}`).not.toMatch(/\sstyle=/);
});
