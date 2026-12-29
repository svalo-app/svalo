// What a drawn movement was compared with. compared.json is made from body-viewer by tools/compared.mjs.
import { motionOf, usualOf } from '../body/motion';
import DATA from './compared.json';
import type { Exercise } from './exercises';

const FILE = DATA as unknown as {
  sources: Record<string, [text: string, url: string]>;
  /** The entry of the Open Exercises Dataset, one of a sister exercise where it has none of its own. */
  pages: Record<string, [page: string, name: string]>;
  /** By movement and version of body-viewer, '' for all versions. */
  movements: Record<string, Record<string, string[]>>;
};
/** Name and address of each, those with measured angles or a guide of their own first. */
export function comparedWith(e: Exercise): { text: string; url: string }[] {
  const play = motionOf(e)?.play;
  if (!play) return [];
  const [id, variant = usualOf(id) ?? ''] = play;
  const by = FILE.movements[id] ?? {};
  const out = [...new Set([...(by[variant] ?? []), ...(by[''] ?? [])])]
    .map(s => FILE.sources[s]!)
    .map(([text, url]) => ({ text, url }));
  const page = FILE.pages[id];
  const set = FILE.sources.oed;
  if (page && set) out.push({ text: `${set[0]}: ${page[1]}`, url: `${set[1]}#${page[0]}` });
  return out;
}
