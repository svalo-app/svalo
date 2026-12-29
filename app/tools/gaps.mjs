/**
 * Browsers before Chromium 84 know the distance between boxes (gap) in a grid but not in a row. This writes the same distances as margins,
 * from the finished styles, so nobody has to keep a second set by hand. src/shared/gaps.ts loads them only where they are needed.
 */
export function marginsFor(css) {
  const out = [];
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const gap = /(?:^|;)gap:([^;]+)/.exec(body);
    if (!gap || !/(?:^|;)display:(?:inline-)?flex/.test(body)) continue;
    if (/flex-direction:column/.test(body)) throw new Error(`A column with a gap is not covered yet: ${selectors}`);
    const [down, across = down] = gap[1].trim().split(/\s+/);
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
