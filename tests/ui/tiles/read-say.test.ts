// @vitest-environment happy-dom
import { expect, test } from 'vitest';
import { render } from 'lit';
import { createTranslate } from '../../../src/i18n';
import { pickWaiting, readSay, sayFace } from '../../../src/ui/tiles/read-say';

// What a widget that reads the hub says when it has nothing to show: short on the tile, in full in its window and to a
// screen reader; on the page of the app on the hub, which has no key, that the app may not.

const t = createTranslate('nl');

test('without the right: short on the tile, in full for a screen reader and the window', () => {
  expect(readSay('no-right', 'moodWidget', t, false)).toEqual({ short: 'Geen recht op moods', long: 'Deze sleutel mag geen moods zien.' });
  expect(readSay('no-right', 'logicWidget', t, false)).toEqual({ short: 'Geen recht op Logic', long: 'Deze sleutel mag Logic niet zien.' });
  expect(readSay('no-right', 'peopleWidget', t, false)).toEqual({ short: 'Geen recht op gebruikers', long: 'Deze sleutel mag de gebruikers niet zien.' });
  expect(readSay('no-right', 'timelineWidget', t, false)).toEqual({ short: 'Geen recht op meldingen', long: 'Deze sleutel mag geen meldingen zien.' });
});

test('on the page of the app there is no key: the app may not', () => {
  for (const widget of ['moodWidget', 'logicWidget', 'peopleWidget', 'timelineWidget'] as const) {
    expect(readSay('no-right', widget, t, true)).toEqual({ short: 'Het appje mag dit niet', long: 'Het appje op je Homey mag dit niet lezen.' });
  }
  const en = createTranslate('en');
  expect(readSay('no-right', 'moodWidget', en, true)).toEqual({ short: 'The app may not do this', long: 'The app on your Homey may not read this.' });
  expect(readSay('no-right', 'moodWidget', en, false)).toEqual({ short: 'No right to moods', long: 'This key may not see moods.' });
});

test('the other reasons are the same everywhere; while reading there is none', () => {
  expect(readSay('update', 'moodWidget', t, true)).toEqual({ short: 'Werk het appje op je Homey bij', long: 'Werk het appje op je Homey bij' });
  expect(readSay('home-only', 'peopleWidget', t, false)).toEqual({ short: 'Alleen thuis te zien', long: 'Alleen thuis te zien' });
  expect(readSay('failed', 'logicWidget', t, false)).toEqual({ short: 'Geen verbinding', long: 'Geen verbinding' });
  expect(readSay(null, 'logicWidget', t, false)).toBeNull();
});

test('a hub that has none of them says so as when there are none yet, also at home', () => {
  for (const served of [false, true]) {
    expect(readSay('none', 'moodWidget', t, served)?.long).toBe('Nog geen moods. Maak ze in de Homey-app.');
    expect(readSay('none', 'logicWidget', t, served)?.long).toBe('Je Homey heeft nog geen variabelen.');
    expect(readSay('none', 'peopleWidget', t, served)?.long).toBe('Je Homey heeft nog geen gebruikers.');
    expect(readSay('none', 'timelineWidget', t, served)?.long).toBe('Nog geen meldingen');
  }
});

test('away, when the app on the hub may not read it, that is said, and nothing of a key', () => {
  expect(readSay('app-may-not', 'peopleWidget', t, false)).toEqual({ short: 'Het appje mag dit niet', long: 'Het appje op je Homey mag dit niet lezen.' });
});

test('on a tile the short text is seen and the full one heard', () => {
  const host = document.createElement('div');
  render(sayFace({ short: 'Geen recht op moods', long: 'Deze sleutel mag geen moods zien.' }), host);
  expect([...host.querySelectorAll('p')].map((p) => [p.className, p.getAttribute('aria-hidden'), p.textContent])).toEqual([
    ['say', 'true', 'Geen recht op moods'], ['unseen', null, 'Deze sleutel mag geen moods zien.'],
  ]);
  render(sayFace({ short: 'Geen verbinding', long: 'Geen verbinding' }), host);
  expect([...host.querySelectorAll('p')].map((p) => [p.className, p.getAttribute('aria-hidden'), p.textContent])).toEqual([['say', null, 'Geen verbinding']]);
});

test('the settings of such a widget, while its list is not read or cannot be: what they say instead of the list', () => {
  expect(pickWaiting({ value: null, at: null, error: null }, 'logicWidget', t, false)).toBe('De lijst wordt gelezen…');
  expect(pickWaiting(null, 'logicWidget', t, false)).toBe('De lijst wordt gelezen…');
  expect(pickWaiting({ value: null, at: null, error: 'no-right' }, 'logicWidget', t, false)).toBe('Deze sleutel mag Logic niet zien.');
  expect(pickWaiting({ value: null, at: null, error: 'failed' }, 'moodWidget', t, false)).toBe('Geen verbinding');
  // read: the list, also an empty one, and also when a later read failed
  expect(pickWaiting({ value: [], at: 1, error: null }, 'logicWidget', t, false)).toBeNull();
  expect(pickWaiting({ value: [1], at: 1, error: 'failed' }, 'logicWidget', t, false)).toBeNull();
});
