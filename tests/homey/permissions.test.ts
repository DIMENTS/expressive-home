import { expect, test } from 'vitest';
import { WIDGET_SCOPES, can, missingFeatures, missingWidgetRights, widgetRight } from '../../src/homey/permissions';

test('a broader scope covers a narrower one', () => {
  expect(can(['homey'], 'homey.device.control')).toBe(true);
  expect(can(['homey.device'], 'homey.device.readonly')).toBe(true);
  expect(can(['homey.device.readonly'], 'homey.device.control')).toBe(false);
  expect(can([], 'homey.zone.readonly')).toBe(false);
});
test('a prefix only counts at a dot boundary', () => {
  expect(can(['homey.dev'], 'homey.device.readonly')).toBe(false);
  expect(can(['homey.device.readonly'], 'homey.device.readonly')).toBe(true);
});
test('missing features follow from the scopes', () => {
  expect(missingFeatures(['homey'])).toEqual([]);
  expect(missingFeatures(['homey.device.readonly', 'homey.zone.readonly'])).toEqual(['controlDevices', 'readFlows', 'startFlows', 'readInsights', 'readSystem']);
});

const SEVEN = ['homey.system.readonly', 'homey.device.readonly', 'homey.device.control', 'homey.flow.readonly', 'homey.flow.start', 'homey.insights.readonly', 'homey.zone.readonly'];

test('the rights of the new widgets stand apart: a key with the seven may still do everything', () => {
  expect(WIDGET_SCOPES).toEqual({
    readMoods: 'homey.mood.readonly', setMood: 'homey.mood.set', readLogic: 'homey.logic.readonly', changeLogic: 'homey.logic',
    readUsers: 'homey.user.readonly', readNotifications: 'homey.notifications.readonly',
  });
  expect(missingFeatures(SEVEN)).toEqual([]);
  expect(missingWidgetRights(SEVEN)).toEqual(['readMoods', 'setMood', 'readLogic', 'changeLogic', 'readUsers', 'readNotifications']);
  expect(missingFeatures([...SEVEN, ...Object.values(WIDGET_SCOPES)])).toEqual([]);
  expect(missingWidgetRights(['homey'])).toEqual([]);
  // changing Logic covers reading it; reading moods does not cover setting one
  expect(missingWidgetRights(['homey.mood.readonly', 'homey.logic'])).toEqual(['setMood', 'readUsers', 'readNotifications']);
});

test('only moods, Logic, who is home and the timeline need a right beyond the seven to show', () => {
  expect(['mood', 'logic', 'people', 'timeline', 'care', 'chart', 'clock', 'app:com.example/x'].map(widgetRight))
    .toEqual(['readMoods', 'readLogic', 'readUsers', 'readNotifications', null, null, null, null]);
});
