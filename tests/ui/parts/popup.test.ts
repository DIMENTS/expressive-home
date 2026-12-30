// @vitest-environment happy-dom
import { LitElement, html } from 'lit';
import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import { createTranslate } from '../../../src/i18n';
import '../../../src/ui/parts/popup';
import '../../../src/ui/parts/button';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import { SCROLL_QUIET_MS } from '../../../src/ui/parts/hold-dim';
import type { MhPopup } from '../../../src/ui/parts/popup';
import { heldAfterScroll } from '../../helpers/held-after-scroll';
import { inside, key, mount, record, settle } from '../../helpers/mount';

afterEach(() => { document.body.replaceChildren(); });

const TILES = '<button id="lamp">Leeslamp</button><button id="lock">Voordeur</button>';

async function openPopup(props: Partial<MhPopup> = {}, inner = TILES): Promise<MhPopup> {
  const popup = await mount<MhPopup>('mh-popup', { heading: 'Verlichting', icon: 'lightbulb', sub: 'Overzicht · 4 aan', ...props }, inner);
  popup.open = true;
  await settle(popup);
  return popup;
}

const panel = (popup: MhPopup): HTMLElement => inside(popup, '[role="dialog"]');
/** A button of the head by its name, or null. */
const headButton = (popup: MhPopup, label: string): HTMLElement | null => popup.shadowRoot!.querySelector<HTMLElement>(`mh-button[label="${label}"]`);
const nativeButton = (button: Element | null): HTMLButtonElement => button!.shadowRoot!.querySelector('button')!;
const css = (): string => {
  const flat = (styles: unknown): string => (Array.isArray(styles) ? styles.map(flat).join('\n') : String((styles as { cssText?: string }).cssText ?? ''));
  return flat((customElements.get('mh-popup') as unknown as { styles: unknown }).styles).replace(/\/\*[\s\S]*?\*\//g, '');
};
/** What the rules with exactly this selector say. */
const rule = (selector: string): string => [...css().matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1]!.trim() === selector).map((m) => m[2]!).join('\n');

/** The page swept with one finger from the top of the window: down so far, and lifted. */
function sweep(popup: MhPopup, down: number, target: Element = inside(popup, '.top')): void {
  const point = (type: string, y: number) => target.dispatchEvent(new PointerEvent(type, { clientY: y, pointerId: 1, isPrimary: true, button: 0, bubbles: true, composed: true }));
  point('pointerdown', 0);
  point('pointermove', down / 2);
  point('pointermove', down);
  point('pointerup', down);
}

/** What had the focus is taken away: the focus falls back to the page. */
function loseFocus(): void {
  const gone = document.createElement('button');
  document.body.append(gone);
  gone.focus();
  gone.remove();
  expect(document.activeElement === null || document.activeElement === document.body).toBe(true);
}

test('an open pop-up is a modal window by name, with its count read after it', async () => {
  const popup = await openPopup();
  const dialog = panel(popup);
  expect([dialog.getAttribute('aria-modal'), dialog.getAttribute('aria-label'), dialog.hasAttribute('inert')]).toEqual(['true', 'Verlichting, venster', false]);
  expect(inside(popup, 'h2').textContent).toBe('Verlichting');
  const count = inside(popup, `#${dialog.getAttribute('aria-describedby')}`);
  expect(count.textContent).toBe('Overzicht · 4 aan');
  popup.sub = 'Overzicht · 3 aan';
  await settle(popup);
  expect(count.textContent).toBe('Overzicht · 3 aan');
  popup.sub = '';
  await settle(popup);
  expect([dialog.hasAttribute('aria-describedby'), popup.shadowRoot!.querySelector('.sub')]).toEqual([false, null]);
});

test('it speaks the language of the app', async () => {
  const popup = await openPopup({ t: createTranslate('en'), heading: 'Lights', canBack: true });
  expect(panel(popup).getAttribute('aria-label')).toBe('Lights, window');
  expect([headButton(popup, 'Close'), headButton(popup, 'Back')].map(Boolean)).toEqual([true, true]);
});

test('a closed pop-up cannot be reached and does nothing with keys', async () => {
  const popup = await mount<MhPopup>('mh-popup', { heading: 'Verlichting' }, TILES);
  const closes = record(popup, 'close');
  expect(panel(popup).hasAttribute('inert')).toBe(true);
  key(panel(popup), 'Escape');
  expect(closes).toHaveLength(0);
  expect(key(document.body, 'Tab').defaultPrevented).toBe(false);
});

test('its buttons have a name and a touch target as large as any; back is only there in a pop-up in a pop-up', async () => {
  const popup = await openPopup();
  expect([headButton(popup, 'Sluiten'), headButton(popup, 'Terug')].map(Boolean)).toEqual([true, false]);
  popup.canBack = true;
  await settle(popup);
  const buttons = [...popup.shadowRoot!.querySelectorAll('.head mh-button')];
  expect(buttons.map((button) => nativeButton(button).getAttribute('aria-label'))).toEqual(['Terug', 'Sluiten']);
  // the button itself has the size, whatever a theme makes of the others
  expect(rule('.head')).toContain('--icon-button-size: var(--target-min)');
});

test('the icon stands in the shape of a cookie; without one there is no empty shape', async () => {
  const popup = await openPopup();
  const icon = inside(popup, '.icon-box mh-icon');
  expect([icon.getAttribute('name'), icon.hasAttribute('filled')]).toEqual(['lightbulb', true]);
  expect(rule('.icon-box')).toMatch(/background: var\(--c-primary\); color: var\(--c-on-primary\); clip-path: var\(--shape-cookie\)/);
  popup.icon = '';
  await settle(popup);
  expect(popup.shadowRoot!.querySelector('.icon-box')).toBeNull();
});

test('own CSS reaches nothing of the head: no element of it has a part name', async () => {
  const popup = await openPopup({ phone: true, canBack: true });
  expect(popup.shadowRoot!.querySelectorAll('[part], [exportparts]')).toHaveLength(0);
});

test('Escape, the close button and what lies dimmed around it each ask to close once; back asks to go back', async () => {
  const popup = await openPopup({ canBack: true });
  const [closes, backs] = [record(popup, 'close'), record(popup, 'back')];
  expect(key(panel(popup), 'Escape').defaultPrevented).toBe(true);
  expect(closes).toHaveLength(1);
  nativeButton(headButton(popup, 'Sluiten')).click();
  expect(closes).toHaveLength(2);
  inside(popup, '.scrim').click();
  expect([closes.length, backs.length]).toEqual([3, 0]);
  nativeButton(headButton(popup, 'Terug')).click();
  expect([closes.length, backs.length]).toEqual([3, 1]);
  // it closes nothing itself: that is for who opened it
  expect(popup.open).toBe(true);
});

test('Escape from what is in it closes it, unless a menu or a question there used it', async () => {
  const popup = await openPopup();
  const closes = record(popup, 'close');
  const lamp = popup.querySelector<HTMLElement>('#lamp')!;
  lamp.addEventListener('keydown', (event) => { if (event.key === 'Escape') event.preventDefault(); }, { once: true });
  key(lamp, 'Escape');
  expect(closes).toHaveLength(0);
  key(lamp, 'Escape');
  expect(closes).toHaveLength(1);
  key(lamp, 'Enter');
  expect(closes).toHaveLength(1);
});

test('on a phone it closes when it is swept down by its top; in a larger window, by its content or a little it does not', async () => {
  const popup = await openPopup({ phone: true });
  const closes = record(popup, 'close');
  sweep(popup, 10);
  sweep(popup, 200, popup.querySelector('#lamp')!);
  expect(closes).toHaveLength(0);
  sweep(popup, 200);
  expect(closes).toHaveLength(1);
  popup.phone = false;
  await settle(popup);
  sweep(popup, 200);
  expect(closes).toHaveLength(1);
});

test('taken off the page and put back it can still be swept away, once', async () => {
  const popup = await openPopup({ phone: true });
  const closes = record(popup, 'close');
  popup.remove();
  document.body.append(popup);
  await settle(popup);
  sweep(popup, 200);
  expect(closes).toHaveLength(1);
});

test('the grip is only for the finger: it is not read and never gets the focus', async () => {
  const grab = inside(await openPopup({ phone: true }), '.grab');
  expect([grab.getAttribute('aria-hidden'), grab.tabIndex]).toEqual(['true', -1]);
});

test('opening moves the focus into the window, and closing gives it back to what opened it', async () => {
  const tile = document.createElement('button');
  document.body.append(tile);
  tile.focus();
  const popup = await openPopup();
  expect(popup.shadowRoot!.activeElement).toBe(panel(popup));
  popup.querySelector<HTMLElement>('#lock')!.focus();
  popup.open = false;
  await settle(popup);
  expect(document.activeElement).toBe(tile);
});

/** A page as the app draws it: what lies under the pop-up cannot be used while it is open. */
class PopupTestPage extends LitElement {
  static override properties = { open: { type: Boolean } };
  declare open: boolean;
  constructor() { super(); this.open = false; }
  override render() {
    return html`<div class="page" ?inert=${this.open}><button class="tile">Verlichting</button></div><mh-popup heading="Verlichting" ?open=${this.open}></mh-popup>`;
  }
}
customElements.define('popup-test-page', PopupTestPage);

test('the focus goes back once the page under it can be used again', async () => {
  const page = await mount<PopupTestPage>('popup-test-page');
  const [under, tile, popup] = [inside(page, '.page'), inside(page, '.tile'), inside<MhPopup>(page, 'mh-popup')];
  tile.focus();
  page.open = true;
  await settle(page);
  await settle(popup);
  expect([under.hasAttribute('inert'), popup.shadowRoot!.activeElement]).toEqual([true, panel(popup)]);
  const usable: boolean[] = [];
  const focus = tile.focus.bind(tile);
  tile.focus = (options) => { usable.push(!under.hasAttribute('inert')); focus(options); };
  page.open = false;
  await settle(page);
  await settle(popup);
  expect([usable, page.shadowRoot!.activeElement]).toEqual([[true], tile]);
});

test('Tab goes round in the window: back, close and what is in it', async () => {
  const popup = await openPopup({ canBack: true });
  const [back, close] = [nativeButton(headButton(popup, 'Terug')), nativeButton(headButton(popup, 'Sluiten'))];
  const lock = popup.querySelector<HTMLElement>('#lock')!;
  lock.focus();
  expect(key(lock, 'Tab').defaultPrevented).toBe(true);
  expect(deepActiveElement()).toBe(back);
  key(back, 'Tab', { shiftKey: true });
  expect(deepActiveElement()).toBe(lock);
  // in between the browser moves it
  for (const one of [back, close]) {
    one.focus();
    expect(key(one, 'Tab').defaultPrevented).toBe(false);
  }
});

test('when what had the focus is taken away, Escape still closes it', async () => {
  const popup = await openPopup();
  const closes = record(popup, 'close');
  loseFocus();
  key(document.body, 'Escape');
  expect(closes).toHaveLength(1);
});

test('taken away while it is open, it gives the focus back and takes no more keys', async () => {
  const tile = document.createElement('button');
  document.body.append(tile);
  tile.focus();
  const popup = await openPopup();
  popup.remove();
  expect(document.activeElement).toBe(tile);
  loseFocus();
  expect(key(document.body, 'Tab').defaultPrevented).toBe(false);
});

test('opened, closed and opened again in one go it leaves nothing behind once it is closed', async () => {
  const popup = await openPopup();
  popup.open = false;
  popup.open = true;
  await settle(popup);
  popup.open = false;
  await settle(popup);
  loseFocus();
  expect(key(document.body, 'Tab').defaultPrevented).toBe(false);
});

test('a phone turned to a wide window keeps the focus where it was, and makes nothing anew', async () => {
  const popup = await openPopup({ phone: true });
  const lock = popup.querySelector<HTMLElement>('#lock')!;
  lock.focus();
  const before = [...popup.shadowRoot!.querySelectorAll('*')];
  const focused: Event[] = [];
  popup.addEventListener('focusin', (event) => focused.push(event));
  for (const phone of [false, true]) {
    popup.phone = phone;
    await settle(popup);
    expect([document.activeElement === lock, popup.hasAttribute('phone')]).toEqual([true, phone]);
    expect([...popup.shadowRoot!.querySelectorAll('*')]).toEqual(before);
  }
  expect(focused).toHaveLength(0);
});

test('when something else comes in it, the focus and what is seen begin at the top', async () => {
  const popup = await openPopup();
  popup.querySelector<HTMLElement>('#lock')!.focus();
  inside(popup, '.body').scrollTop = 240;
  popup.focusStart();
  expect([popup.shadowRoot!.activeElement === panel(popup), inside(popup, '.body').scrollTop]).toEqual([true, 0]);
});

test('opened again it begins at the top', async () => {
  const popup = await openPopup();
  inside(popup, '.body').scrollTop = 240;
  popup.open = false;
  await settle(popup);
  popup.open = true;
  await settle(popup);
  expect(inside(popup, '.body').scrollTop).toBe(0);
});

test('a closed pop-up never takes the focus', async () => {
  const tile = document.createElement('button');
  document.body.append(tile);
  tile.focus();
  const popup = await mount<MhPopup>('mh-popup', { heading: 'Verlichting' });
  popup.focusStart();
  expect(document.activeElement).toBe(tile);
});

test('back at the first pop-up the arrow is gone; had it the focus, the window has it now, and nothing else loses it', async () => {
  const popup = await openPopup({ canBack: true });
  nativeButton(headButton(popup, 'Terug')).focus();
  popup.canBack = false;
  await settle(popup);
  expect(popup.shadowRoot!.activeElement).toBe(panel(popup));
  const lamp = popup.querySelector<HTMLElement>('#lamp')!;
  lamp.focus();
  popup.canBack = true;
  await settle(popup);
  expect(document.activeElement).toBe(lamp);
});

test('what is announced is read in the window, also the same text twice', async () => {
  const popup = await openPopup();
  const line = inside(popup, '[aria-live="polite"]');
  expect([panel(popup).contains(line), line.classList.contains('unseen'), line.textContent]).toEqual([true, true, '']);
  const read: (string | null)[] = [];
  for (let time = 0; time < 3; time += 1) {
    popup.announce('Er kan geen pop-up meer bij.');
    await settle(popup);
    read.push(line.textContent);
  }
  expect(read.map((text) => text!.trim())).toEqual(Array.from({ length: 3 }, () => 'Er kan geen pop-up meer bij.'));
  // another text each time, or it is not read again
  expect([read[0] !== read[1], read[1] !== read[2]]).toEqual([true, true]);
});

test('what was announced before is not there when it opens again', async () => {
  const popup = await openPopup();
  popup.announce('Er kan geen pop-up meer bij.');
  await settle(popup);
  popup.open = false;
  await settle(popup);
  popup.open = true;
  await settle(popup);
  expect(inside(popup, '[aria-live="polite"]').textContent).toBe('');
});

test('the alarms stand between the head and what scrolls, and take no room when there are none', async () => {
  const popup = await openPopup({}, `<button slot="alarms" id="alarm">Rookmelder · Rookalarm</button>${TILES}`);
  const [alarms, content] = [inside<HTMLSlotElement>(popup, 'slot[name="alarms"]'), inside<HTMLSlotElement>(popup, '.body slot:not([name])')];
  expect(alarms.assignedElements().map((one) => one.id)).toEqual(['alarm']);
  expect(content.assignedElements().map((one) => one.id)).toEqual(['lamp', 'lock']);
  expect([alarms.closest('.body, .top'), Boolean(alarms.compareDocumentPosition(content) & Node.DOCUMENT_POSITION_FOLLOWING)]).toEqual([null, true]);
  // the room around them is their own
  expect(alarms.parentElement).toBe(panel(popup));
  expect(css()).toContain('slot[name="alarms"]::slotted(*)');
  // from edge to edge, with room in it for targets of 48 around labels of 36
  expect(rule('slot[name="alarms"]::slotted(*)')).toMatch(/margin: calc\(var\(--space-6\) \* -1\) 0 var\(--space-6\); padding: var\(--space-6\) var\(--space-24\)/);
});

test('it lies over the page and under every other window, with the sizes nobody can change', () => {
  expect(rule('.scrim')).toMatch(/z-index: var\(--layer-popup-scrim\); background: var\(--popup-scrim\)/);
  expect(rule('.place')).toContain('z-index: var(--layer-popup)');
  expect(rule('.panel')).toMatch(/var\(--popup-max-width\)/);
  expect(rule(':host([size="board"]) .panel')).toContain('var(--popup-board-max-width)');
  expect(css()).toContain('var(--popup-sheet-max-height)');
  expect(css()).toContain('padding-bottom: env(safe-area-inset-bottom)');
});

test('the page under it does not move along', () => {
  for (const selector of ['.scrim', '.panel', '.body']) expect([selector, rule(selector).includes('overscroll-behavior: contain')]).toEqual([selector, true]);
});

test('at rest it is no box for what lies over everything: a window has no transform once it is open', () => {
  expect(rule(':host([open]) .panel')).toMatch(/transform: none/);
  expect(rule(':host([phone]) .panel[data-dragging]')).toContain('transform: translateY(var(--_drag, 0))');
});

test('what stands in it stands under each other with the room there is between the sections of a page', () => {
  expect(rule('.body').replace(/\s+/g, ' ')).toContain('display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; gap: var(--section-gap);');
});

test('in the dark a thin line shows where the window ends in the middle of the page; in the light and from below there is none', async () => {
  expect(rule(':host([mode="dark"]:not([phone])) .panel')).toContain('outline: var(--popup-edge-width) solid var(--popup-edge)');
  expect(css().match(/--popup-edge\)/g)).toHaveLength(1);
  const popup = await openPopup();
  expect([popup.mode, popup.getAttribute('mode')]).toEqual(['light', 'light']);
  popup.mode = 'dark';
  await settle(popup);
  expect(popup.getAttribute('mode')).toBe('dark');
});

// ----- what own CSS draws -----

test('without own CSS that draws it there is no backdrop; with it there is exactly one, under what scrolls in the window', async () => {
  const popup = await openPopup({}, `<button slot="alarms" id="alarm">Rookmelder · Rookalarm</button>${TILES}`);
  const backdrops = () => [...popup.shadowRoot!.querySelectorAll<HTMLElement>('[part]')];
  expect([backdrops(), popup.hasAttribute('backdrop')]).toEqual([[], false]);
  const kept = [panel(popup), inside(popup, '.body')];
  popup.backdrop = true;
  await settle(popup);
  expect(backdrops().map((own) => [own.className, own.getAttribute('part'), own.getAttribute('aria-hidden'), own.childNodes.length])).toEqual([['outer', 'popup-backdrop free', 'true', 0]]);
  // straight in what holds the content, before it: under the head and the alarms, and as large as what is under those
  const [backdrop] = backdrops();
  expect([backdrop!.parentElement!.className, [...backdrop!.parentElement!.children].map((child) => child.className)]).toEqual(['content', ['outer', 'body']]);
  expect(backdrop!.closest('.top')).toBeNull();
  // nothing of the window was made anew
  expect([panel(popup), inside(popup, '.body')]).toEqual(kept);
  popup.backdrop = false;
  await settle(popup);
  expect(backdrops()).toEqual([]);
});

test('whatever own CSS does with that backdrop, it stays under what is in the window and off its head', () => {
  // held in the part under the head, by the layer that holds every inside, and what scrolls lies over it
  expect(rule('.outer')).toMatch(/position: absolute !important;[^}]*z-index: var\(--layer-box-inside\) !important;[^}]*isolation: isolate !important; overflow: clip !important/);
  expect(rule('.content')).toContain('position: relative');
  expect(rule('.outer + .body')).toContain('z-index: var(--layer-box-hit)');
});

test('from below the backdrop goes on to the edge of the screen, and what scrolls still ends above it', () => {
  expect(rule(':host([phone][backdrop]) .panel')).toContain('padding-bottom: 0');
  expect(rule(':host([phone][backdrop]) .body')).toContain('padding-bottom: calc(var(--space-16) + env(safe-area-inset-bottom))');
});

// ----- what is held in it -----

test('a finger that stops what scrolls in it holds nothing in it, as on the page', async () => {
  const popup = await openPopup({}, '<mh-hold-button guarded></mh-hold-button>');
  const button = popup.querySelector('mh-hold-button')!;
  expect(heldAfterScroll(popup.scroller!, button, SCROLL_QUIET_MS - 1)).toBe(0);
  expect(heldAfterScroll(popup.scroller!, button, SCROLL_QUIET_MS)).toBe(1);
});

test('the focus can be brought to the button that closes it, and is shown there', async () => {
  const popup = await openPopup();
  const focus = vi.spyOn(HTMLElement.prototype, 'focus');
  onTestFinished(() => { focus.mockRestore(); });
  popup.focusClose();
  expect(deepActiveElement()).toBe(nativeButton(headButton(popup, 'Sluiten')));
  // it comes from a frame, whose keys this page knows nothing of
  expect(focus.mock.calls.at(-1)).toEqual([{ focusVisible: true }]);
  const closing = record(popup, 'close');
  key(deepActiveElement()!, 'Escape');
  expect(closing.length).toBe(1);
});

test('what leaves the safe edges free itself goes on to the edge of the screen on a phone, also with something drawn behind it', () => {
  for (const part of ['.panel', '.body']) expect(rule(`:host([phone][flush]) ${part}`)).toContain('padding-bottom: 0');
  const at = (selector: string) => css().indexOf(selector);
  expect(at(':host([phone][flush]) .body')).toBeGreaterThan(at(':host([phone][backdrop]) .body'));
});
