import { expect } from 'vitest';
import { permissionsOf, type WidgetPermission } from '../../src/widgets/permissions';
import type { WidgetFile } from '../../src/widgets/widget-file';
import { HOMEY_API } from '../../src/widgets/workbench/complete';

/** What the code of a widget uses of `Homey`, as the permissions that takes. */
function used({ js }: WidgetFile): Set<WidgetPermission> {
  const calls = HOMEY_API.filter(({ name, event }) => (event ? js.includes(`Homey.on('${name}'`) : js.includes(`Homey.${name}(`)));
  return new Set(calls.flatMap(({ wants }) => (wants ? [wants] : [])));
}

/** Asks for what it uses and for nothing else; whether its store goes along away from home is nothing it can use. */
export function asksWhatItUses(widget: WidgetFile): void {
  const asked = [...permissionsOf(widget)].filter((one) => one !== 'storage-away');
  expect(asked.sort()).toEqual([...used(widget)].sort());
}
