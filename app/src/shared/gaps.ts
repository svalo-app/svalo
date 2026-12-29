// Old browsers do not know the distance between boxes in a row. They get margins instead, written by tools/gaps.mjs.
declare const __GAPS__: string;
function knownInRows() {
  const box = document.createElement('div');
  box.style.cssText = 'display:flex;flex-direction:column;row-gap:1px;position:absolute';
  box.append(document.createElement('i'), document.createElement('i'));
  document.body.append(box);
  const known = box.scrollHeight === 1;
  box.remove();
  return known;
}
export function mendGaps() {
  if (knownInRows()) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = __GAPS__;
  // Before the app's own styles, so that a margin written there still counts.
  document.head.prepend(link);
}
