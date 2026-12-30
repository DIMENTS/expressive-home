import { needsOf } from '../value-text/scope';
import { readTemplate, type BlockTexts, type ReadTemplate } from './check';
import type { Block, Face, PreparedBlock, PreparedTemplate, Template } from './types';
import { split } from './values';

/** So many versions are kept: all templates a house can have, and some that are being written. */
const KEPT = 60;

type Texts = ReadTemplate['texts'];
const NO_TEXTS: BlockTexts = { when: null, text: null };

/** A block with what was read of it. Its key is its place in the tree, so that it is the same one in the next version. */
function ready(block: Block, key: string, texts: Texts): PreparedBlock {
  const { when, text } = texts.get(block) ?? NO_TEXTS;
  return { block, when: when?.ok ? when.when : null, text, key, children: block.children.map((child, at) => ready(child, `${key}.${at}`, texts)) };
}

const allOf = (blocks: readonly Block[]): Block[] => blocks.flatMap((block) => [block, ...allOf(block.children)]);

/** What every tile with it has to follow, whichever of its faces and choices is shown. */
function needsAll({ faces, slots }: Template, texts: Texts): PreparedTemplate['needs'] {
  const named = new Set<string>();
  let [net, clock] = [false, false];
  for (const block of allOf(faces.flatMap((face) => face.blocks))) {
    const { when, text } = texts.get(block) ?? NO_TEXTS;
    const names = [...(when?.ok ? when.names.map(({ name }) => name) : []), ...(block.of === undefined ? [] : [block.of])];
    // a name by itself needs the same as it does in a text
    const alone = { ok: true as const, nodes: [], plain: null, names: names.map((name) => ({ name, use: 'value' as const, at: block.at })) };
    for (const parsed of [alone, ...(text ? [text] : [])]) {
      const needs = needsOf(parsed, undefined);
      net ||= needs.net;
      clock ||= needs.clock;
      if (parsed.ok) for (const { name } of parsed.names) named.add(split(name).base);
    }
  }
  return { slots: slots.flatMap(({ name }) => (named.has(name) ? [name] : [])), net, clock };
}

/** The template of a text, ready to be drawn; null with a mistake in it. */
function prepare({ id, rev, text }: { id: string; rev: number; text: string }): PreparedTemplate | null {
  const { template, texts } = readTemplate(text);
  if (!template) return null;
  const faces = new Map<Face, readonly PreparedBlock[]>(template.faces.map((face, at) => [face, face.blocks.map((block, index) => ready(block, `${at}.${index}`, texts))]));
  return { id, rev, template, faces, needs: needsAll(template, texts) };
}

/**
 * Reads every version of a template once, for all tiles that have it. Of one template only the last version that was asked
 * for is kept, and of all together the `limit` that were asked for last. One with a mistake is remembered as none.
 */
export function createPreparer(limit = KEPT): { of(entry: { id: string; rev: number; text: string }): PreparedTemplate | null } {
  const kept = new Map<string, { rev: number; prepared: PreparedTemplate | null }>();
  return {
    of(entry) {
      const known = kept.get(entry.id);
      const now = known?.rev === entry.rev ? known : { rev: entry.rev, prepared: prepare(entry) };
      // the one that was asked for last stands at the end
      kept.delete(entry.id);
      kept.set(entry.id, now);
      if (kept.size > limit) kept.delete(kept.keys().next().value!);
      return now.prepared;
    },
  };
}
