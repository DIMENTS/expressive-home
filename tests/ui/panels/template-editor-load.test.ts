// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import { t } from '../../../src/i18n';
import { RUSTIG_STYLE } from '../../../src/ui/apply-theme';
import '../../../src/ui/panels/template-editor';
import type { MhTemplateEditor } from '../../../src/ui/panels/template-editor';
import { inside, mount } from '../../helpers/mount';
import { fakeTemplates } from '../../helpers/templates';
import { fakeContext } from '../../helpers/ui-context';

const network = vi.hoisted(() => ({ away: true }));
vi.mock('../../../src/ui/panels/template-css', async (real) => { if (network.away) throw new Error('away'); return real<object>(); });

afterEach(() => { document.body.replaceChildren(); });

test('a view that cannot be fetched says so, and leaves the others and the template as they are', async () => {
  const text = '<template name="Leeshoek" for="light"><face size="small"><name/></face></template>';
  const view = await mount<MhTemplateEditor>('mh-template-editor', { ctx: fakeContext([]).ctx, library: fakeTemplates([{ id: 'tpl-00000000000000aa', text }]), opened: { id: 'tpl-00000000000000aa', text }, open: true, look: { style: RUSTIG_STYLE, seed: '', mode: 'light' } });
  await vi.waitFor(() => { expect(view.shadowRoot!.querySelector('mh-template-blocks')).not.toBeNull(); });
  inside(view, '#tab-css').click();
  await vi.waitFor(() => { expect(inside(view, '.told').textContent!.trim()).toBe(t('template.loadFailed')); });
  expect(view.shadowRoot!.querySelector('mh-template-css')).toBeNull();
  inside(view, '#tab-blocks').click();
  await view.updateComplete;
  expect([view.shadowRoot!.querySelector('mh-template-blocks') !== null, inside(view, '.told').textContent!.trim()]).toEqual([true, '']);
});
