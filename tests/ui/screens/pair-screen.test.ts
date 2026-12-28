// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import { createTranslate } from '../../../src/i18n';
import '../../../src/ui/screens/pair-screen';
import type { MhPairScreen } from '../../../src/ui/screens/pair-screen';
import { deepText } from '../../helpers/deep';
import { mount, record, settle } from '../../helpers/mount';

afterEach(() => { document.body.replaceChildren(); });

const screen = (props: Record<string, unknown> = {}) => mount<MhPairScreen>('mh-pair-screen', { issue: 'none', busy: false, revoked: false, ...props });
const field = (host: MhPairScreen, label: string) => [...host.shadowRoot!.querySelectorAll('mh-text-field')].find((f) => f.getAttribute('label') === label) as HTMLElement & { value: string; state: string; help: string };
const type = async (host: MhPairScreen, label: string, value: string) => { field(host, label).dispatchEvent(new CustomEvent('input', { detail: { value }, bubbles: true, composed: true })); await settle(host); };
const labels = (host: MhPairScreen) => [...host.shadowRoot!.querySelectorAll('mh-text-field')].map((f) => f.getAttribute('label'));
const buttons = (host: MhPairScreen) => [...host.shadowRoot!.querySelectorAll('mh-button')].map((b) => b.textContent!.trim());
const press = async (host: MhPairScreen, text: string) => { [...host.shadowRoot!.querySelectorAll('mh-button')].find((b) => b.textContent!.trim() === text)!.click(); await settle(host); };
const button = (host: MhPairScreen) => host.shadowRoot!.querySelector('mh-button') as HTMLElement & { busy: boolean };

test('it asks for a name and a code, and reports both', async () => {
  const host = await screen();
  expect(deepText(host)).toContain('Koppel dit apparaat');
  const pairs = record<{ code: string; name: string }>(host, 'pair');
  await type(host, 'Naam van dit apparaat', ' Tablet ');
  await type(host, 'Code', '123 456');
  button(host).click();
  expect(pairs).toEqual([{ code: '123456', name: 'Tablet' }]);
  field(host, 'Code').dispatchEvent(new CustomEvent('submit', { bubbles: true, composed: true }));
  expect(pairs).toHaveLength(2);
});

test('a code that cannot be right is said at once, not sent', async () => {
  const host = await screen();
  const pairs = record(host, 'pair');
  for (const code of ['', '12345', 'abcdef', '1234567']) {
    await type(host, 'Code', code);
    button(host).click();
    await settle(host);
    expect([code, pairs.length, field(host, 'Code').state, field(host, 'Code').help]).toEqual([code, 0, 'error', 'Vul de zes cijfers in.']);
  }
  await type(host, 'Code', '123456');
  expect(field(host, 'Code').state).toBe('idle');
});

test('what went wrong stands at the code, until something is typed', async () => {
  const host = await screen({ issue: 'code' });
  expect([field(host, 'Code').state, field(host, 'Code').help]).toEqual(['error', 'Deze code klopt niet of is verlopen. Maak zo nodig een nieuwe in de Homey-app.']);
  await type(host, 'Code', '1');
  expect(field(host, 'Code').state).toBe('idle');
  for (const [issue, text] of [['locked', 'Te vaak een verkeerde code.'], ['full', 'Er zijn al te veel apparaten gekoppeld.'], ['unreachable', 'De Homey antwoordt niet.']] as const) {
    host.issue = issue;
    await settle(host);
    expect(field(host, 'Code').help).toContain(text);
  }
});

test('while pairing nothing is sent twice; a device that was taken away hears why it is here', async () => {
  const host = await screen({ busy: true, revoked: true });
  const pairs = record(host, 'pair');
  await type(host, 'Code', '123456');
  button(host).click();
  expect([pairs.length, button(host).busy]).toEqual([0, true]);
  expect(deepText(host)).toContain('Dit apparaat is losgekoppeld.');
});

test('the pair screen follows the language and says that the connection is not encrypted', async () => {
  const host = await screen({ t: createTranslate('en') });
  expect(deepText(host)).toContain('Pair this device');
  expect(deepText(host)).toContain('not encrypted');
});

test('a device without a name gets one in the language of the app', async () => {
  for (const [language, name] of [['nl', 'Apparaat'], ['en', 'Device']] as const) {
    const host = await screen({ t: createTranslate(language) });
    const pairs = record<{ code: string; name: string }>(host, 'pair');
    (host.shadowRoot!.querySelectorAll('mh-text-field')[1] as HTMLElement).dispatchEvent(new CustomEvent('input', { detail: { value: '123456' }, bubbles: true, composed: true }));
    button(host).click();
    expect(pairs).toEqual([{ code: '123456', name }]);
  }
});

test('the code is typed on a keyboard of digits; while pairing the focus stays where it is', async () => {
  const host = await screen({ busy: true });
  const input = field(host, 'Code').shadowRoot!.querySelector('input')!;
  expect([input.getAttribute('inputmode'), input.disabled]).toEqual(['numeric', false]);
  expect(field(host, 'Naam van dit apparaat').shadowRoot!.querySelector('input')!.hasAttribute('inputmode')).toBe(false);
});

test('that the device was taken away is read out at once', async () => {
  const host = await screen({ revoked: true });
  expect(host.shadowRoot!.querySelector('mh-note[tone="error"]')!.getAttribute('role')).toBe('alert');
});

test('a code that was scanned asks for one tap', async () => {
  const host = await screen({ scanned: '482913', kind: 'tablet' });
  const pairs = record<{ code: string; name: string }>(host, 'pair');
  expect(deepText(host)).toContain('De code is gescand');
  expect(deepText(host)).not.toContain('482913');
  expect([labels(host), field(host, 'Naam van dit apparaat').value, buttons(host)]).toEqual([['Naam van dit apparaat'], 'Tablet', ['Koppelen', 'Een andere code typen']]);
  await press(host, 'Koppelen');
  expect(pairs).toEqual([{ code: '482913', name: 'Tablet' }]);
  // while it is on its way nothing is sent twice
  host.busy = true;
  await settle(host);
  await press(host, 'Koppelen…');
  expect(pairs).toHaveLength(1);
});

test('the name that is filled in says what the device is, and can be another', async () => {
  for (const [kind, nl, en] of [['phone', 'Telefoon', 'Phone'], ['tablet', 'Tablet', 'Tablet'], ['laptop', 'Laptop', 'Laptop']] as const) {
    expect(field(await screen({ scanned: '482913', kind }), 'Naam van dit apparaat').value).toBe(nl);
    expect(field(await screen({ scanned: '482913', kind, t: createTranslate('en') }), 'Name of this device').value).toBe(en);
  }
  const host = await screen({ scanned: '482913', kind: 'tablet' });
  const pairs = record<{ code: string; name: string }>(host, 'pair');
  await type(host, 'Naam van dit apparaat', 'Tablet in de keuken');
  field(host, 'Naam van dit apparaat').dispatchEvent(new CustomEvent('submit', { bubbles: true, composed: true }));
  await type(host, 'Naam van dit apparaat', '');
  await press(host, 'Koppelen');
  expect(pairs).toEqual([{ code: '482913', name: 'Tablet in de keuken' }, { code: '482913', name: 'Apparaat' }]);
});

test('another code can be typed instead', async () => {
  const host = await screen({ scanned: '482913', kind: 'tablet' });
  const pairs = record<{ code: string; name: string }>(host, 'pair');
  await press(host, 'Een andere code typen');
  expect([labels(host), field(host, 'Naam van dit apparaat').value, field(host, 'Code').value]).toEqual([['Naam van dit apparaat', 'Code'], 'Tablet', '']);
  await type(host, 'Code', '111222');
  await press(host, 'Koppelen');
  expect(pairs).toEqual([{ code: '111222', name: 'Tablet' }]);
});

test('a scanned code that no longer works says so, and what to do', async () => {
  const host = await screen({ scanned: '482913', kind: 'phone' });
  host.issue = 'code';
  await settle(host);
  expect(deepText(host)).toContain('Deze code werkt niet meer');
  expect(deepText(host)).toContain('Een code werkt één keer en vervalt na tien minuten.');
  expect(deepText(host)).not.toContain('Nog één tik');
  expect([labels(host), buttons(host)]).toEqual([[], ['Code typen']]);
  // the button that had the focus is gone
  expect((host.shadowRoot!.activeElement as HTMLElement | null)?.textContent?.trim()).toBe('Code typen');
  await press(host, 'Code typen');
  expect([labels(host), field(host, 'Code').state]).toEqual([['Naam van dit apparaat', 'Code'], 'idle']);
  // and a new one that was scanned counts again
  host.issue = 'none';
  host.scanned = '555666';
  await settle(host);
  const pairs = record<{ code: string; name: string }>(host, 'pair');
  await press(host, 'Koppelen');
  expect(pairs).toEqual([{ code: '555666', name: 'Telefoon' }]);
});

test.each([['locked', 'Te vaak een verkeerde code.'], ['full', 'Er zijn al te veel apparaten gekoppeld.'], ['unreachable', 'De Homey antwoordt niet.']] as const)('a scanned code is kept to try again: %s', async (issue, text) => {
  const host = await screen({ scanned: '482913', kind: 'tablet', issue });
  const pairs = record<{ code: string; name: string }>(host, 'pair');
  expect(deepText(host)).toContain(text);
  expect(buttons(host)).toEqual(['Opnieuw proberen', 'Een andere code typen']);
  await press(host, 'Opnieuw proberen');
  expect(pairs).toEqual([{ code: '482913', name: 'Tablet' }]);
});

test('with a scanned code the focus is on the button, so no keyboard comes up', async () => {
  const host = await screen({ scanned: '482913', kind: 'tablet' });
  host.focus();
  expect((host.shadowRoot!.activeElement as HTMLElement).localName).toBe('mh-button');
});

test('a device that was taken away and scans a new code hears both', async () => {
  const host = await screen({ scanned: '482913', kind: 'tablet', revoked: true });
  expect(deepText(host)).toContain('Dit apparaat is losgekoppeld.');
  expect(deepText(host)).toContain('De code is gescand');
});

const pad = (host: MhPairScreen) => host.shadowRoot!.querySelector('mh-digit-pad');
const digit = async (host: MhPairScreen, ...digits: string[]) => { for (const one of digits) { pad(host)!.dispatchEvent(new CustomEvent('digit', { detail: { digit: one } })); await settle(host); } };
const erase = async (host: MhPairScreen) => { pad(host)!.dispatchEvent(new CustomEvent('erase')); await settle(host); };
/** A press on something as a browser reports it: first what pressed, then the click. */
const tap = async (host: MhPairScreen, target: Element, pointerType = 'touch') => {
  target.dispatchEvent(Object.assign(new Event('pointerdown', { bubbles: true, composed: true }), { pointerType }));
  await settle(host);
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
  await settle(host);
};
const inputmode = (host: MhPairScreen) => field(host, 'Code').shadowRoot!.querySelector('input')!.getAttribute('inputmode');

test('a finger on the code field brings digits in the place of the steps, for a screen without a keyboard', async () => {
  for (const kind of ['tablet', 'laptop'] as const) {
    const host = await screen({ kind });
    const pairs = record<{ code: string; name: string }>(host, 'pair');
    expect([pad(host), host.shadowRoot!.querySelectorAll('.steps li').length]).toEqual([null, 3]);
    await tap(host, field(host, 'Code'));
    expect([pad(host) !== null, host.shadowRoot!.querySelectorAll('.steps li').length]).toEqual([true, 0]);
    expect(deepText(host)).toContain('Typ hier de zes cijfers uit de Homey-app.');
    await digit(host, '4', '8', '2', '9', '1');
    await erase(host);
    await digit(host, '7', '3');
    expect(field(host, 'Code').value).toBe('482973');
    // a seventh does nothing
    await digit(host, '5');
    expect(field(host, 'Code').value).toBe('482973');
    await press(host, 'Koppelen');
    expect(pairs).toEqual([{ code: '482973', name: 'Apparaat' }]);
    host.remove();
  }
});

test('the keyboard of the device stays away while there are digits on the page', async () => {
  const host = await screen({ kind: 'tablet' });
  expect(inputmode(host)).toBe('numeric');
  // already before the field gets the focus, or the keyboard would come up first
  field(host, 'Code').dispatchEvent(Object.assign(new Event('pointerdown', { bubbles: true, composed: true }), { pointerType: 'touch' }));
  await settle(host);
  expect([inputmode(host), pad(host)]).toEqual(['none', null]);
});

/** The screen of the device, as large as said, for one test. */
const onScreen = (width: number, height: number) => { vi.stubGlobal('screen', { width, height }); };
afterEach(() => { vi.unstubAllGlobals(); });

test('a mouse, a finger on another field and a phone keep the screen as it is', async () => {
  const desk = await screen({ kind: 'laptop' });
  await tap(desk, field(desk, 'Code'), 'mouse');
  expect([pad(desk), inputmode(desk)]).toEqual([null, 'numeric']);
  const tablet = await screen({ kind: 'tablet' });
  await tap(tablet, field(tablet, 'Naam van dit apparaat'));
  expect([pad(tablet), inputmode(tablet)]).toEqual([null, 'numeric']);
  onScreen(844, 390);
  const phone = await screen({ kind: 'phone' });
  await tap(phone, field(phone, 'Code'));
  expect([pad(phone), inputmode(phone)]).toEqual([null, 'numeric']);
});

test('the steps come back, and the digits again with the next tap', async () => {
  const host = await screen({ kind: 'tablet' });
  await tap(host, field(host, 'Code'));
  await digit(host, '4', '8');
  pad(host)!.dispatchEvent(new CustomEvent('close'));
  await settle(host);
  expect([pad(host), host.shadowRoot!.querySelectorAll('.steps li').length, field(host, 'Code').value]).toEqual([null, 3, '48']);
  await tap(host, field(host, 'Code'));
  await digit(host, '2');
  expect(field(host, 'Code').value).toBe('482');
});

test('after a code that was wrong the first digit begins a new one', async () => {
  const host = await screen({ kind: 'tablet' });
  await tap(host, field(host, 'Code'));
  await digit(host, '4', '8', '2', '9', '1', '3');
  host.issue = 'code';
  await settle(host);
  expect(field(host, 'Code').state).toBe('error');
  await digit(host, '5');
  expect([field(host, 'Code').value, field(host, 'Code').state]).toEqual(['5', 'idle']);
});

test('what was too short is said until the next digit, which goes on with it', async () => {
  const host = await screen({ kind: 'tablet' });
  await tap(host, field(host, 'Code'));
  await digit(host, '4', '8');
  await press(host, 'Koppelen');
  expect(field(host, 'Code').help).toBe('Vul de zes cijfers in.');
  await digit(host, '2');
  expect([field(host, 'Code').value, field(host, 'Code').state]).toEqual(['482', 'idle']);
});

test('that the digits came is read out, and then how many there are; never which', async () => {
  const host = await screen({ kind: 'tablet' });
  // there before it says something: what comes with its text is not read out
  const said = host.shadowRoot!.querySelector('.unseen[role="status"]')!;
  expect(said.textContent!.trim()).toBe('');
  await tap(host, field(host, 'Code'));
  expect([host.shadowRoot!.querySelector('.unseen[role="status"]') === said, said.textContent!.trim()]).toEqual([true, 'Typ hier de zes cijfers uit de Homey-app.']);
  await digit(host, '4', '8');
  expect(said.textContent!.trim()).toBe('2 van de zes cijfers');
  await erase(host);
  expect(said.textContent!.trim()).toBe('1 van de zes cijfers');
  pad(host)!.dispatchEvent(new CustomEvent('close'));
  await settle(host);
  expect(said.textContent!.trim()).toBe('');
});

test('a small display that is taken for a phone by its size has the digits too', async () => {
  onScreen(960, 480);
  const host = await screen({ kind: 'phone' });
  await tap(host, field(host, 'Code'));
  expect(pad(host)).not.toBeNull();
});

test('closed from the keys themselves the focus goes to the code, and the digits do not call the keyboard', async () => {
  const host = await screen({ kind: 'tablet' });
  await tap(host, field(host, 'Code'));
  pad(host)!.shadowRoot!.querySelector<HTMLElement>('.side')!.focus();
  pad(host)!.dispatchEvent(new CustomEvent('close'));
  await settle(host);
  await Promise.resolve();
  expect(host.shadowRoot!.activeElement).toBe(field(host, 'Code'));
  expect(inputmode(host)).toBe('none');
});

test('digits that come above the window are brought into sight', async () => {
  const host = await screen({ kind: 'tablet' });
  const seen: string[] = [];
  vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(function (this: HTMLElement) { seen.push(this.localName); });
  await tap(host, field(host, 'Code'));
  await settle(host);
  expect(seen).toEqual(['mh-digit-pad']);
  vi.restoreAllMocks();
});

test('typing another code than the scanned one brings the digits at once when a finger asked for it', async () => {
  const host = await screen({ scanned: '482913', kind: 'tablet' });
  const other = [...host.shadowRoot!.querySelectorAll('mh-button')].find((b) => b.textContent!.trim() === 'Een andere code typen')!;
  await tap(host, other);
  await settle(host);
  expect(pad(host)).not.toBeNull();
  // and a new code that is scanned takes their place
  host.scanned = '555666';
  await settle(host);
  expect([pad(host), deepText(host).includes('De code is gescand')]).toEqual([null, true]);
});

test('a code typed or pasted with spaces before, between or after its digits fits and is sent whole', async () => {
  for (const written of [' 123 456', '12 34 56', '123  456 ', '123-456']) {
    const host = await screen();
    const pairs = record<{ code: string }>(host, 'pair');
    const input = field(host, 'Code').shadowRoot!.querySelector('input')!;
    // as a browser does it: nothing past the limit it is given
    input.value = input.maxLength > 0 ? written.slice(0, input.maxLength) : written;
    input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    await settle(host);
    button(host).click();
    expect([written, pairs.map((pair) => pair.code)]).toEqual([written, ['123456']]);
    host.remove();
  }
});
