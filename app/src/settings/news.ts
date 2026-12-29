// What each version brought, short and with pictures, from changes.json. The full list is CHANGELOG.md and stays in git.
import SHORT from '../i18n/changes.json';

export interface News {
  version: string;
  pic: string;
  title: string;
  text: string;
  /** The screen it is about. */
  go?: string;
}
type Item = { pic: string; go?: string } & Record<string, unknown>;
/** One after the other, the newest first. */
export const newsIn = (lang: string): News[] =>
  (SHORT as { version: string; items: Item[] }[]).flatMap(v =>
    v.items.map(({ pic, go, ...said }: Item) => {
      const [title, text] = (said as Partial<Record<string, string[]>>)[lang] ?? (said.en as string[]); // a language added later has the news in English
      return { version: v.version, pic, title: title!, text: text!, ...(go ? { go } : {}) };
    }),
  );
/** Whether version a came after b: 1.2.10 after 1.2.9, and 1.2.18-1 after 1.2.18. The number behind the dash counts the web parts of one Android file; libraries for versions read it the other way round. */
export function isAfter(a: string, b: string): boolean {
  const [x, y] = [a, b].map(v => v.split(/[.-]/).map(Number)) as [number[], number[]];
  for (let k = 0; k < Math.max(x.length, y.length); k++) if ((x[k] ?? 0) !== (y[k] ?? 0)) return (x[k] ?? 0) > (y[k] ?? 0);
  return false;
}
/** What is new since the version whose news were last seen. Whoever comes from a time before this was kept gets the newest only. */
export const newsSince = (all: News[], seen: string): News[] =>
  all.filter(n => (seen ? isAfter(n.version, seen) : n.version === all[0]?.version));
