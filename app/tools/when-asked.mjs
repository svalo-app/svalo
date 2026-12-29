// Big lists of data stay text in the script until a part of them is asked for.
// Read at the start, 2 MB about exercises cost an old phone half a second before the first picture.
import { readFileSync } from 'node:fs';

const LONG = 1e5;
const big = value => JSON.stringify(value).length >= LONG;
/** JSON.parse of a text is read faster than the same data written as a program. */
const asText = value => `JSON.parse(${JSON.stringify(JSON.stringify(value))})`;
const lazy = value =>
  Array.isArray(value) || !big(value)
    ? asText(value)
    : `parts({${Object.entries(value).map(([key, v]) => `${JSON.stringify(key)}: () => ${lazy(v)}`)}})`;
/** Each part is read the first time it is asked for and then kept. Everything else sees a plain object. */
const PARTS = `const parts = read => {
  const out = {};
  for (const key of Object.keys(read)) {
    const is = more => Object.defineProperty(out, key, { enumerable: true, configurable: true, ...more });
    is({
      get: () => {
        const value = read[key]();
        is({ value });
        return value;
      },
    });
  }
  return out;
};`;
/** The module for a big list, or undefined when it is small enough to be read at the start. */
export const moduleFor = data => (big(data) ? `${PARTS}\nexport default ${lazy(data)};` : undefined);

export const dataWhenAsked = {
  name: 'data when asked',
  setup(b) {
    b.onLoad({ filter: /\.json$/ }, ({ path }) => {
      const contents = moduleFor(JSON.parse(readFileSync(path, 'utf8')));
      return contents && { contents, loader: 'js' };
    });
  },
};
