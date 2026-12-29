// All styles as the app gets them: src/styles.css with the files it names, without theme.css, the only one that may hold colours.
import { readFileSync } from 'node:fs';

const read = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');

/** The styles in the order of the app. */
export const styles = () =>
  [...read('styles.css').matchAll(/^@import "\.\/([^"]+)";$/gm)]
    .map(m => m[1])
    .filter(f => f !== 'theme.css')
    .map(read)
    .join('\n');
