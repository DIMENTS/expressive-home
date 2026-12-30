// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest';
import { createTranslate } from '../../../src/i18n';
import { readTemplate } from '../../../src/templates/check';
import { fixedTexts, type MhTemplateReview } from '../../../src/ui/panels/template-review';
import '../../../src/ui/panels/template-review';
import { deepAll, renderedText } from '../../helpers/deep';
import { mount, record } from '../../helpers/mount';
import { inFace, ROUND_DIMMER } from '../../helpers/template-texts';

// What is in a template of somebody else, to be seen before anybody says yes to it.

afterEach(() => { document.body.replaceChildren(); });

const says = (element: Node): string => renderedText(element).replace(/\s+/g, ' ').trim();
const OTHER = inFace('<stack><text>{if active}Open{elif dim > 50}Half{else}Op slot{end}</text><chip icon="air">Rustig {outside}</chip><text>Op slot</text></stack>', {
  for: 'light',
  before: '<slot name="outside" label="Buitensensor" for="sensor multi" optional="true"/><slot name="lamp" label="De lamp" for="any"/><css>::part(block-text) { color: #ffffff; padding: 4px; }</css>',
});

async function review(props: Partial<MhTemplateReview> = {}) {
  const element = await mount<MhTemplateReview>('mh-template-review', { text: OTHER, ...props });
  const button = (label: string) => deepAll(element, 'mh-button').find((one) => says(one).includes(label));
  const tick = () => deepAll(element, '[role="checkbox"]')[0];
  return { element, button, tick, yes: record<{ css: boolean }>(element, 'template-yes'), css: record<{ on: boolean }>(element, 'template-css'), open: record(element, 'template-open') };
}

describe('the fixed texts of a template', () => {
  test('are what it writes itself, in every branch, each of them once, and nothing of a value', () => {
    expect(fixedTexts(readTemplate(OTHER))).toEqual(['Open', 'Half', 'Op slot', 'Rustig']);
    expect(fixedTexts(readTemplate(ROUND_DIMMER))).toEqual(['Uit', 'Aan', 'was']);
  });

  test('a text that cannot be read is there as it is written', () => {
    expect(fixedTexts(readTemplate(inFace('<text>{if active}Dicht</text>')))).toEqual(['{if active}Dicht']);
    expect(fixedTexts(readTemplate('<template'))).toEqual([]);
  });
});

describe('looking a template over', () => {
  test('shows every fixed text, every device it asks for and the whole text', async () => {
    const { element } = await review();
    const heads = deepAll(element, 'h3').map(says);
    expect(heads).toEqual(['Vaste teksten erin', 'Apparaten waar het om vraagt', 'De hele tekst']);
    expect(deepAll(element, '.texts li').map(says)).toEqual(['Open', 'Half', 'Op slot', 'Rustig']);
    expect(deepAll(element, '.slots li').map(says)).toEqual(['Buitensensor Sensor en Meer waarden · Mag leeg blijven', 'De lamp']);
    expect(deepAll(element, 'pre')[0]!.textContent).toBe(OTHER);
    expect(says(element)).toContain('Kijk wat erin staat, en zeg alleen ja als je weet van wie het is.');
  });

  test('warns once for all words that are also one of a state or an alarm, and only for those', async () => {
    const { element } = await review();
    const warned = (): string[] => deepAll(element, 'mh-note.warn').map(says);
    expect(warned()).toEqual([expect.stringContaining('schrijft zelf ‘Open’ en ‘Op slot’.')]);
    expect(warned()[0]).toContain('zet het dashboard daar altijd leesbaar de echte stand bij');
    for (const stand of ['away', 'look'] as const) {
      Object.assign(element, { stand });
      await element.updateComplete;
      expect(warned(), stand).toHaveLength(1);
    }
    Object.assign(element, { text: inFace('<text>Rustig</text>') });
    await element.updateComplete;
    expect(warned()).toEqual([]);
    // only a light has it, and that has no state the dashboard says itself
    Object.assign(element, { text: inFace('<text>Uit</text>', { for: 'light' }) });
    await element.updateComplete;
    expect(warned()).toEqual([]);
  });

  test('leaves out what is not in it, and never makes anything of its text', async () => {
    const text = inFace('<name/>').replace('Proef', '&lt;b&gt;Proef');
    const { element, tick } = await review({ text });
    expect(deepAll(element, 'h3').map(says)).toEqual(['De hele tekst']);
    expect(deepAll(element, 'pre')[0]!.textContent).toBe(text);
    expect(tick()).toBeUndefined();
  });

  test('a yes says whether its CSS may do everything here, which it may not until somebody ticks that', async () => {
    const { button, tick, yes, element } = await review();
    expect([tick()!.getAttribute('aria-checked'), says(tick()!)]).toEqual(['false', expect.stringContaining('De eigen CSS van dit sjabloon op dit apparaat toestaan')]);
    button('Ja, gebruiken')!.click();
    tick()!.click();
    await element.updateComplete;
    expect(tick()!.getAttribute('aria-checked')).toBe('true');
    button('Ja, gebruiken')!.click();
    expect(yes).toEqual([{ css: false }, { css: true }]);
  });

  test('another text begins without the tick, and says that it is another one', async () => {
    const { element, tick, button, yes } = await review();
    tick()!.click();
    Object.assign(element, { text: OTHER.replace('Half', 'Dicht'), changed: true });
    await element.updateComplete;
    expect(deepAll(element, '[role="alert"]').map(says)).toEqual(['De tekst is intussen veranderd. Kijk nog een keer.']);
    expect(tick()!.getAttribute('aria-checked')).toBe('false');
    expect(deepAll(element, '.texts li').map(says)).toContain('Dicht');
    button('Ja, gebruiken')!.click();
    expect(yes).toEqual([{ css: false }]);
  });

  test('away from home there is no yes, and on the device that kept it what it does there', async () => {
    const { element, button, tick } = await review({ stand: 'away', here: true });
    expect([button('Ja, gebruiken'), tick()]).toEqual([undefined, undefined]);
    expect(says(element)).toContain('Ja zeggen kan alleen thuis.');
    expect(says(element)).toContain('Werkt op dit apparaat; op de andere schermen na een ja thuis.');
    const elsewhere = await review({ stand: 'away' });
    expect(says(elsewhere.element)).not.toContain('Werkt op dit apparaat');
  });

  test('only looking asks nothing; what its CSS may do here can be changed when that is known', async () => {
    const { element, button, tick } = await review({ stand: 'look' });
    expect([button('Ja, gebruiken'), tick()]).toEqual([undefined, undefined]);
    expect(says(element)).not.toContain('zeg alleen ja');
    const known = await review({ stand: 'look', allowed: true });
    expect(known.tick()!.getAttribute('aria-checked')).toBe('true');
    known.tick()!.click();
    expect([known.css, known.yes]).toEqual([[{ on: false }], []]);
    known.element.allowed = false;
    await known.element.updateComplete;
    expect(known.tick()!.getAttribute('aria-checked')).toBe('false');
  });

  test('one with an error says so, and the way to the editor is only there where there is an editor', async () => {
    const without = await review({ text: inFace('<nam/>') });
    expect(says(without.element)).toContain('Heeft een fout: de tegels tonen de gewone tegel.');
    expect(without.button('Openen in de editor')).toBeUndefined();
    const { button, open } = await review({ editor: true });
    button('Openen in de editor')!.click();
    expect(open).toHaveLength(1);
  });

  test('in English', async () => {
    const { element } = await review({ t: createTranslate('en') });
    expect(says(element)).not.toMatch(/sjabloon|apparaat|teksten/i);
    expect(deepAll(element, '.slots li').map(says)[0]).toMatch(/ and /);
  });
});
