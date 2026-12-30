import { beforeEach, expect, test, vi } from 'vitest';

// English comes when it is asked for. Each test begins with the module as a browser first has it.
beforeEach(() => vi.resetModules());

test('begins with Dutch alone, and has English once it was fetched', async () => {
  const { createTranslate, fetchLanguage, hasLanguage } = await import('../../src/i18n/index');
  expect([hasLanguage('nl'), hasLanguage('en')]).toEqual([true, false]);
  const t = createTranslate('en');
  await fetchLanguage('en');
  expect(hasLanguage('en')).toBe(true);
  expect(t('settings.language')).toBe('Language');
});

test('a text whose language is not there yet is in Dutch, never a bare key', async () => {
  const { createTranslate } = await import('../../src/i18n/index');
  expect(createTranslate('en')('settings.language')).toBe('Taal');
});
