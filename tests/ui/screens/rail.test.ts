// @vitest-environment happy-dom
import { afterEach, expect, test } from 'vitest';
import { createTranslate } from '../../../src/i18n';
import '../../../src/ui/screens/rail';
import { MhRail, type RailBoard } from '../../../src/ui/screens/rail';
import { mount, record, settle } from '../../helpers/mount';

afterEach(() => { document.body.replaceChildren(); });

const BOARDS: RailBoard[] = [
  { id: 'overview', name: 'Overzicht', icon: 'dashboard', badge: false },
  { id: 'd-buiten', name: 'Buiten', icon: 'deck', badge: false },
];
const rail = (props: Record<string, unknown> = {}) => mount<MhRail>('mh-rail', { boards: BOARDS, activeBoard: 'overview', panel: 'none', editing: false, ...props });
const buttons = (host: MhRail) => [...host.shadowRoot!.querySelectorAll('button')];
const named = (host: MhRail, name: string) => buttons(host).find((b) => b.textContent!.trim() === name)!;
const current = (host: MhRail) => buttons(host).filter((b) => b.getAttribute('aria-current') === 'page').map((b) => b.textContent!.trim());

test('the rail lists the dashboards first and marks the open one', async () => {
  const host = await rail({ activeBoard: 'd-buiten' });
  expect(buttons(host).map((b) => b.textContent!.trim())).toEqual(['Overzicht', 'Buiten', 'Bewerken', 'Thema', 'Instellingen']);
  expect(current(host)).toEqual(['Buiten']);
  expect(named(host, 'Buiten').querySelector('mh-icon')!.getAttribute('name')).toBe('deck');
  expect(named(host, 'Buiten').querySelector('mh-icon')!.hasAttribute('filled')).toBe(true);
  const moves = record<{ to: string }>(host, 'navigate');
  named(host, 'Overzicht').click();
  named(host, 'Thema').click();
  named(host, 'Instellingen').click();
  expect(moves).toEqual([{ to: 'board:overview' }, { to: 'theme' }, { to: 'settings' }]);
});

test('an open panel is marked instead of the dashboard, except while editing', async () => {
  const host = await rail({ panel: 'theme' });
  expect(current(host)).toEqual(['Thema']);
  host.editing = true;
  await settle(host);
  expect(current(host)).toEqual(['Overzicht', 'Thema']);
});

test('Bewerken is a toggle button and reports toggle-edit', async () => {
  const host = await rail();
  const edit = named(host, 'Bewerken');
  expect(edit.getAttribute('aria-pressed')).toBe('false');
  expect(edit.hasAttribute('aria-current')).toBe(false);
  const toggles = record(host, 'toggle-edit');
  edit.click();
  expect(toggles).toHaveLength(1);
  host.editing = true;
  await settle(host);
  expect(named(host, 'Bewerken').getAttribute('aria-pressed')).toBe('true');
  expect(named(host, 'Bewerken').querySelector('mh-icon')!.hasAttribute('filled')).toBe(true);
});

test('Nieuw is only there while editing', async () => {
  const host = await rail();
  expect(named(host, 'Nieuw')).toBeUndefined();
  host.editing = true;
  await settle(host);
  expect(buttons(host).map((b) => b.textContent!.trim()).slice(0, 3)).toEqual(['Overzicht', 'Buiten', 'Nieuw']);
  const news = record(host, 'new-board');
  named(host, 'Nieuw').click();
  expect(news).toHaveLength(1);
});

test('a dashboard with news has a dot and says so to screen readers', async () => {
  const host = await rail({ boards: [{ ...BOARDS[0]!, badge: true }, BOARDS[1]] });
  expect(named(host, 'Overzicht').querySelector('.badge')).not.toBeNull();
  expect(named(host, 'Overzicht').getAttribute('aria-label')).toBe('Overzicht, nieuw op je Homey');
  expect(named(host, 'Buiten').querySelector('.badge')).toBeNull();
  expect(named(host, 'Buiten').hasAttribute('aria-label')).toBe(false);
});

test('the rail follows the language and shows a name as text', async () => {
  const host = await rail({ t: createTranslate('en'), boards: [{ id: 'd-1', name: '<b>x</b>', icon: 'home', badge: false }], editing: true });
  expect(buttons(host).map((b) => b.textContent!.trim())).toEqual(['<b>x</b>', 'New', 'Edit', 'Theme', 'Settings']);
});

test('a long name is cut off and more than six dashboards scroll', () => {
  const css = MhRail.styles.map((s) => ('cssText' in s ? s.cssText : '')).join('\n');
  expect(css).toMatch(/\.name\s*\{[^}]*text-overflow:\s*ellipsis/);
  expect(css).toMatch(/\.boards\s*\{[^}]*max-height:\s*calc\(6 \*[^}]*overflow-y:\s*auto/);
});

test('with as many dashboards as there can be, Nieuw is not there', async () => {
  const many = Array.from({ length: 20 }, (_, i) => ({ ...BOARDS[1]!, id: `d-${i}` }));
  const host = await rail({ boards: many, editing: true });
  expect(named(host, 'Nieuw')).toBeUndefined();
  host.boards = many.slice(1);
  await settle(host);
  expect(named(host, 'Nieuw')).not.toBeUndefined();
});

test('Bewerken cannot be pressed while there is no dashboard yet', async () => {
  const host = await rail({ editBlocked: true });
  const toggles = record(host, 'toggle-edit');
  expect((named(host, 'Bewerken') as HTMLButtonElement).disabled).toBe(true);
  named(host, 'Bewerken').click();
  expect(toggles).toEqual([]);
  host.editBlocked = false;
  await settle(host);
  named(host, 'Bewerken').click();
  expect(toggles).toHaveLength(1);
});

test('after the first start a pointer stands beside Bewerken, until it is understood; never without Bewerken', async () => {
  const host = await rail({ t: createTranslate('nl'), pointEdit: true });
  const pointer = host.shadowRoot!.querySelector<HTMLElement>('.pointer')!;
  expect([pointer.getAttribute('role'), pointer.textContent!.trim().startsWith('Hier pas je je dashboard aan')]).toEqual(['note', true]);
  expect(pointer.closest('.pointed')!.querySelector('button.edit')).not.toBeNull();
  const ok = record(host, 'pointer-ok');
  pointer.querySelector<HTMLElement>('mh-button')!.click();
  expect(ok).toHaveLength(1);
  const none = await rail({ t: createTranslate('nl'), pointEdit: true, useOnly: true });
  expect(none.shadowRoot!.querySelector('.pointer')).toBeNull();
  const blocked = await rail({ t: createTranslate('nl'), pointEdit: true, editBlocked: true });
  expect(blocked.shadowRoot!.querySelector('.pointer')).toBeNull();
});

test('while the pointer stands there the bar lies over the page, so the pointer can be reached', async () => {
  const host = await rail({ t: createTranslate('nl'), pointEdit: true });
  expect(host.hasAttribute('point-edit')).toBe(true);
  host.pointEdit = false;
  await settle(host);
  expect(host.hasAttribute('point-edit')).toBe(false);
});

test('the pointer describes Bewerken, so a screen reader hears it with the button', async () => {
  const host = await rail({ t: createTranslate('nl'), pointEdit: true });
  const edit = host.shadowRoot!.querySelector<HTMLElement>('button.edit')!;
  const pointer = host.shadowRoot!.getElementById(edit.getAttribute('aria-describedby')!)!;
  expect(pointer.textContent!.trim()).toContain('Hier pas je je dashboard aan');
  host.pointEdit = false;
  await settle(host);
  expect(edit.hasAttribute('aria-describedby')).toBe(false);
});

test('in kiosk mode the lock stands where Thema and Instellingen were, and there is no Bewerken', async () => {
  const host = await rail({ kiosk: true, useOnly: true });
  expect(buttons(host).map((b) => b.textContent!.trim())).toEqual(['Overzicht', 'Buiten']);
  const lock = host.shadowRoot!.querySelector('mh-kiosk-lock')!;
  expect(lock.getAttribute('exportparts')).toBe('kiosk-lock');
  expect(lock.getAttribute('bar')).toBe('rail');
  host.kiosk = false;
  await settle(host);
  expect(host.shadowRoot!.querySelector('mh-kiosk-lock')).toBeNull();
  expect(buttons(host).map((b) => b.textContent!.trim())).toEqual(['Overzicht', 'Buiten', 'Thema', 'Instellingen']);
});

const rules = () => MhRail.styles.map((s) => ('cssText' in s ? s.cssText : '')).join('\n');

test('a dashboard outside the bar is see-through while it stands there, and says so', async () => {
  const host = await rail({ boards: [...BOARDS, { id: 'd-pop', name: 'Pop-ups', icon: 'deck', badge: false, hidden: true }], editing: true, activeBoard: 'd-pop' });
  const pop = named(host, 'Pop-ups');
  expect([pop.getAttribute('aria-label'), pop.title, pop.classList.contains('unlisted')]).toEqual(['Pop-ups, niet in de balk', 'Pop-ups, niet in de balk', true]);
  expect([named(host, 'Buiten').hasAttribute('aria-label'), named(host, 'Buiten').title, named(host, 'Buiten').classList.contains('unlisted')]).toEqual([false, 'Buiten', false]);
  // its content, so that the ring of the focus stays as clear as it is
  expect(rules()).toMatch(/button\.unlisted > \* \{ opacity: var\(--photo-stale-opacity, var\(--state-stale\)\); \}/);
  // it is open and opens as every other
  expect(current(host)).toEqual(['Pop-ups']);
  const moves = record<{ to: string }>(host, 'navigate');
  pop.click();
  expect(moves).toEqual([{ to: 'board:d-pop' }]);
});

test('a dashboard outside the bar counts for how many there can be', async () => {
  const many: RailBoard[] = Array.from({ length: 20 }, (_, i) => ({ ...BOARDS[1]!, id: `d-${i}`, ...(i > 0 ? { hidden: true as const } : {}) }));
  const host = await rail({ boards: many, editing: true });
  expect(named(host, 'Nieuw')).toBeUndefined();
  host.boards = many.slice(1);
  await settle(host);
  expect(named(host, 'Nieuw')).not.toBeUndefined();
});

test('over a photo the dashboards, the button for a new one and the buttons at its foot each stand on a small ground; in the same order as always', async () => {
  const host = await rail({ editing: true });
  const names = () => buttons(host).map((b) => b.textContent!.trim());
  const before = names();
  host.overPhoto = true;
  await settle(host);
  expect([host.hasAttribute('over-photo'), names()]).toEqual([true, before]);
  expect([...host.shadowRoot!.querySelectorAll('.boards button, .new, .tools button')].length).toBe(before.length);
  const css = MhRail.styles.flat().map((sheet) => (sheet as { cssText: string }).cssText).join('\n').replace(/\s+/g, ' ');
  expect(css).toMatch(/:host\(\[over-photo\]\) :is\(\.boards, \.new, \.tools\) \{ [^}]*background: var\(--photo-text-bg\); box-shadow: inset 0 0 0 var\(--photo-edge-width\) var\(--photo-edge\);/);
  // as far from the edge of the window as from the page beside it, and the mark of a new one off the edge of its ground
  expect(css).toContain(':host([over-photo]) nav { padding-left: var(--space-8); }');
  expect(css).toContain(':host([over-photo]) .new { padding-block: var(--space-8); }');
});
