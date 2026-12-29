/** Without capitals and accents: "Brno, Krenova" finds Křenová. */
export const bare = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
/** The number on the plate of the street: 13 in "7079/13". */
export const plate = (n: string) => n.toLowerCase().replace(/\s/g, '').split('/').at(-1)!;
