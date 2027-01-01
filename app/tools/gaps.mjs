/**
 * Browsers before Chromium 84 know the distance between boxes (gap) in a grid but not in a row. This writes the same distances as margins,
 * from the finished styles, so nobody has to keep a second set by hand. src/shared/gaps.ts loads them only where they are needed.
 */
export function marginsFor(css) {
  const out = [];
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const gap = /(?:^|;)gap:([^;]+)/.exec(body) ?? /(?:^|;)column-gap:([^;]+)/.exec(body);
    if (!gap || !/(?:^|;)display:(?:inline-)?flex/.test(body)) continue;
    if (/flex-direction:column/.test(body)) throw new Error(`A column with a gap is not covered yet: ${selectors}`);
    const [first, second = first] = gap[1].trim().split(/\s+/);
    const [down, across] = gap[0].includes('column-') ? [0, first] : [first, second];
    for (const s of selectors.split(',').map(o => o.trim()))
      if (/flex-wrap:wrap/.test(body)) out.push(`${s}>*{margin:0 ${across} ${down} 0}`);
      // An icon or a dot before a bare text has no box beside it, and neither has the small word after one.
      else
        out.push(
          `${s}>*+*,${s}>small:only-child{margin-left:${across}}${s}>svg:only-child,${s}>i:only-child{margin-right:${across}}`,
        );
  }
  return out.join('\n');
}

/**
 * Chromium 80 to 82 also draw a button that is a grid as if it was none: its icon stands at the left edge. For buttons alone the same grid is
 * written as a row or a column of boxes. Grids with more to them than one line of columns stay as they are.
 */
export function buttonsFor(css) {
  const out = [];
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const is = name => new RegExp(`(?:^|;)${name}:([^;]+)`).exec(body)?.[1].trim();
    // A row written later wins over a grid written before it, so it has to here as well.
    if (is('display') === 'flex')
      for (const s of selectors.split(',').map(o => `${o.trim()}:-webkit-any(button)`))
        if (!/::|@/.test(s))
          out.push(
            `${s}{flex-direction:${is('flex-direction') ?? 'row'};align-items:${is('align-items') ?? 'normal'};justify-content:${is('justify-content') ?? 'normal'}}${s}>*+*{margin-top:0}`,
          );
    // One written later may name the columns alone.
    if (is('display') ? is('display') !== 'grid' : !is('grid-template-columns')) continue;
    const columns = is('grid-template-columns')?.match(/[\w-]+\([^()]*\)|[^\s()]+/g);
    if (columns?.some(c => /^repeat|\(.*\(/.test(c)) || is('grid-auto-flow')) continue;
    const [down, both = down] = (is('gap') ?? '0').split(/\s+/);
    const across = is('column-gap') ?? both;
    const middle = [is('place-items'), is('justify-items')].includes('center');
    const box = columns
      ? 'display:flex;flex-direction:row;align-items:center'
      : `display:flex;flex-direction:column;justify-content:center;align-items:${middle ? 'center' : 'stretch'}`;
    for (const s of selectors.split(',').map(o => o.trim())) {
      // Nothing behind it: a rule for a part of a button that is no button itself.
      if (/::|@/.test(s)) continue;
      const b = `${s}:-webkit-any(button)`;
      out.push(`${b}{${box}}${b}>*{min-width:0}${b}>*+*{margin:${columns ? `0 0 0 ${across}` : `${down} 0 0`}}`);
      for (const [k, c] of (columns ?? []).entries()) {
        const least = /^minmax\((.+),\s*min-content\)$/.exec(c)?.[1];
        out.push(
          `${b}>:nth-child(${k + 1}){flex:${/fr\b/.test(c) ? '1 1 0' : /px$/.test(c) ? `0 0 ${c}` : least ? `none;width:min-content;min-width:${least}` : 'none'}}`,
        );
      }
    }
  }
  return out.join('\n');
}
