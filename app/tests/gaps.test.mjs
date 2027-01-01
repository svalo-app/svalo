// Space between things on browsers that are too old for gap, as the build writes it for them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buttonsFor, marginsFor } from '../tools/gaps.mjs';
import { styles } from './styles.mjs';

test('browsers without gap in rows get the same distances as margins', () => {
  assert.equal(
    marginsFor('.a,.b{display:flex;gap:4px}.c{display:grid;gap:9px}.d{display:flex}'),
    ['.a', '.b']
      .map(s => `${s}>*+*,${s}>small:only-child{margin-left:4px}${s}>svg:only-child,${s}>i:only-child{margin-right:4px}`)
      .join('\n'),
  );
  assert.equal(marginsFor('.a{display:flex;flex-wrap:wrap;gap:2px 10px}'), '.a>*{margin:0 10px 2px 0}');
  assert.equal(marginsFor('.a{display:flex;flex-wrap:wrap;column-gap:12px}'), '.a>*{margin:0 12px 0 0}');
  assert.throws(() => marginsFor('.a{display:flex;flex-direction:column;gap:4px}'));
});
test('a button that is a grid gets a row or a column of boxes, since old browsers draw it as neither', () => {
  const b = '.a:-webkit-any(button)';
  assert.equal(
    buttonsFor('.a{display:grid;place-items:center;gap:4px}'),
    `${b}{display:flex;flex-direction:column;justify-content:center;align-items:center}${b}>*{min-width:0}${b}>*+*{margin:4px 0 0}`,
  );
  const row = buttonsFor(
    '.a{display:grid;grid-template-columns:44px minmax(112px,min-content) minmax(0,1fr) auto;gap:2px 8px}',
  ).split('\n');
  assert.match(row[0], /flex-direction:row.*margin:0 0 0 8px/);
  assert.deepEqual(
    row.slice(1).map(r => /flex:(.*)}/.exec(r)[1]),
    ['0 0 44px', 'none;width:min-content;min-width:112px', '1 1 0', 'none'],
  );
  assert.match(
    buttonsFor('.a{display:flex;align-items:center}'),
    /flex-direction:row;align-items:center;justify-content:normal/,
    'a later row wins',
  );
  assert.equal(buttonsFor('.a{display:grid;grid-template-columns:repeat(3,1fr)}.b{color:red}.c::after{display:grid}'), '');
});
test('no place is written in a way that old browsers get as it is: esbuild leaves inset with auto alone', () => {
  const css = styles();
  assert.deepEqual(css.match(/[;{\s]inset:[^;]*auto[^;]*/g), null);
});
