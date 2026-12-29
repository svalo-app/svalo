// The words of the workshop page. English stands in the code, because the same labels go into the text for a person's AI; Czech is a table by that English.
import CS from './cs.json';

let lang = 'en';
/** Texts without a Czech word, for the tests. */
export const missed = new Set();
export const speak = want => {
  lang = want === 'cs' ? 'cs' : 'en';
  document.documentElement.lang = lang;
};
export const langNow = () => lang;
export function T(text, p = {}) {
  let out = text;
  if (lang === 'cs' && text) {
    if (Object.hasOwn(CS, text)) out = CS[text];
    else if (/[a-z]{2}/i.test(text)) missed.add(text);
  }
  return out.replace(/\{(\w+)\}/g, (all, k) => (k in p ? String(p[k]) : all));
}
export const decimal = n => (lang === 'cs' ? String(n).replace('.', ',') : String(n));
/** The words that stand in the page itself. */
export function translate(root) {
  const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = texts.nextNode(); n; n = texts.nextNode()) if (n.data.trim()) n.data = T(n.data.trim());
  for (const a of ['placeholder', 'aria-label', 'title'])
    for (const e of root.querySelectorAll(`[${a}]`)) e.setAttribute(a, T(e.getAttribute(a)));
}
