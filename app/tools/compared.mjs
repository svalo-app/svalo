// What every movement was compared with, for the sheet "Sources": node tools/compared.mjs after a new body-viewer.
// Its references.json holds every measurement, 280 kB. People only need the names and addresses.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = f => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
const OUT = new URL('../src/exercises/compared.json', import.meta.url);

export function compared() {
  const { sources, pages, exercises } = read('../../body-viewer/data/references.json');
  const by = {};
  const paged = new Set();
  const used = new Set();
  for (const [id, all] of Object.entries(exercises)) {
    const lines = {};
    // Without a version a line belongs to all of them. A rule of our own names no source.
    // One with a page in the Open Exercises Dataset is listed there, not here again.
    for (const { source, variant = '' } of all)
      if (source === 'oed' && pages[id]) {
        used.add(source);
        paged.add(id);
      } else if (source && !lines[variant]?.includes(source)) {
        used.add(source);
        (lines[variant] ??= []).push(source);
      }
    if (Object.keys(lines).length) by[id] = lines;
  }
  /** Without a pointer to files that only we have, and with the safe address. */
  const shown = ([name, url]) => [name.replace(/; see research\/.*$/, ''), url.replace(/^http:/, 'https:')];
  return {
    sources: Object.fromEntries(
      Object.entries(sources)
        .filter(([id]) => used.has(id))
        .map(([id, s]) => [id, shown(s)]),
    ),
    pages: Object.fromEntries(Object.entries(pages).filter(([id]) => paged.has(id))),
    movements: by,
  };
}
export const text = () => {
  const { sources, pages, movements } = compared();
  const part = o =>
    Object.entries(o)
      .map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`)
      .join(',\n');
  return `{\n "sources": {\n${part(sources)}\n },\n "pages": {\n${part(pages)}\n },\n "movements": {\n${part(movements)}\n }\n}\n`;
};
if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(OUT, text());
