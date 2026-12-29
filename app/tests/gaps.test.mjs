// Space between things on browsers that are too old for gap, as the build writes it for them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { marginsFor } from '../tools/gaps.mjs';
import { styles } from './styles.mjs';

test('browsers without gap in rows get the same distances as margins', () => {
  assert.equal(
    marginsFor('.a,.b{display:flex;gap:4px}.c{display:grid;gap:9px}.d{display:flex}'),
    ['.a', '.b']
      .map(s => `${s}>*+*,${s}>small:only-child{margin-left:4px}${s}>svg:only-child,${s}>i:only-child{margin-right:4px}`)
      .join('\n'),
  );
  assert.equal(marginsFor('.a{display:flex;flex-wrap:wrap;gap:2px 10px}'), '.a>*{margin:0 10px 2px 0}');
  assert.throws(() => marginsFor('.a{display:flex;flex-direction:column;gap:4px}'));
});
test('no place is written in a way that old browsers get as it is: esbuild leaves inset with auto alone', () => {
  const css = styles();
  assert.deepEqual(css.match(/[;{\s]inset:[^;]*auto[^;]*/g), null);
});
