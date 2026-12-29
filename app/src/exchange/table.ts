// Tables as text (CSV): commas, semicolons or tabs, quotes with line breaks inside, and numbers with a comma or a point.
export type Row = Record<string, string>;

/** Rows by the names in the first line, in lower case. */
export function readTable(text: string): { columns: string[]; rows: Row[] } {
  const all = cells(text.replace(/^\uFEFF/, ''));
  const columns = (all.shift() ?? []).map(c => c.trim().toLowerCase());
  const rows = all
    .filter(r => r.some(c => c.trim()))
    .map(r => Object.fromEntries(columns.map((c, k) => [c, (r[k] ?? '').trim()])));
  return { columns, rows };
}
function cells(text: string): string[][] {
  const first = text.slice(0, (text.search(/[\r\n]/) + 1 || text.length + 1) - 1);
  const count = (c: string) => first.split(c).length;
  const cut = [',', ';', '\t'].sort((a, b) => count(b) - count(a))[0]!;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const line = () => {
    rows.push([...row, cell]);
    row = [];
    cell = '';
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[i++];
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === cut) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      line();
    } else cell += c;
  }
  if (cell || row.length) line();
  return rows;
}
/** "82.5", "82,5", "1,234.5" and "1.234,5", or null. */
export function number(text: string | undefined): number | null {
  let s = (text ?? '').replace(/[\s\u00a0]/g, '');
  if (!s) return null;
  const comma = s.lastIndexOf(',');
  const point = s.lastIndexOf('.');
  if (comma > point) s = s.replaceAll('.', '').replace(',', '.');
  else if (comma >= 0) s = s.replaceAll(',', '');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
const quote = (v: string | number) => {
  // These would run as a formula in a spreadsheet, spaces before them or not.
  const s = typeof v === 'string' && /^\s*[=+\-@]/.test(v) ? `'${v}` : String(v);
  return /[",;\t\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};
export const writeTable = (rows: (string | number)[][]) => `${rows.map(r => r.map(quote).join(',')).join('\r\n')}\r\n`;
