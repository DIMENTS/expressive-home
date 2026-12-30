import { vi } from 'vitest';
import type { PrepareTools } from '../../src/files/prepare';
import type { MhFilesAdding } from '../../src/ui/panels/files-adding';
import { fakeDrawing } from './fake-drawing';
import { jpegOf } from './file-bytes';
import type { fakeFiles } from './files';

/** A photo to add; another height is another photo. */
export const photoOf = (name: string, height = 1000): File => new File([jpegOf(1600, height) as BlobPart], name);

/** A library that keeps each file only when it is let through, for whatever happens while files are being added. */
export function slowly(source: ReturnType<typeof fakeFiles>, stops: (() => void)[]) {
  const waiting: (() => void)[] = [];
  const keep = source.add.getMockImplementation()!;
  source.add.mockImplementation(async (one) => { await new Promise<void>((go) => { waiting.push(go); }); return keep(one); });
  const fake = fakeDrawing({ width: 1600, height: 1000 });
  stops.push(fake.stop);
  const tools = { drawing: fake.drawing, colours: async () => ({ colours: [], average: '#000000' }), font: async () => {} } satisfies PrepareTools;
  const until = (there: () => boolean, what: string) => vi.waitFor(() => { if (!there()) throw new Error(what); }, { timeout: 5_000 });
  return {
    begin: (adding: MhFilesAdding, ...files: File[]) => { adding.tools = tools; adding.add(files); },
    /** Lets the next so many through, one after another. */
    through: async (count: number) => {
      for (let at = 0; at < count; at += 1) {
        await until(() => waiting.length > 0, 'nothing to keep yet');
        waiting.shift()!();
      }
    },
    done: (adding: MhFilesAdding) => until(() => !adding.busy, 'still busy'),
  };
}
