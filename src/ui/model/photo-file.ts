import { assetName } from '../../files/resolve';
import type { SeenFile } from '../../files/types';
import type { FilesContext } from '../app/context';

/** What the house has under the name of a photo ('asset:avondmeer', or one it had before), also when it cannot be shown now. */
export function photoFile(files: FilesContext | undefined, ref: string): SeenFile | undefined {
  const name = assetName(ref);
  return name === null ? undefined : files?.source.view().files.find((file) => file.kind === 'photo' && (file.name === name || file.aliases.includes(name)));
}
