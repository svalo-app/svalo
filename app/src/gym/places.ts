// Where a gym is: its address, the countries, and finding one in the list of a country. The list is searched on the phone, so nobody learns which gym it was.
import { languageNow, locale, t } from '../i18n/i18n';
import { bare } from '../map/names';
import type { Address, Gym } from './gym';

/** ISO 3166-1. */
export const COUNTRIES =
  'ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bl bm bn bo bq br bs bt bv bw by bz ca cc cd cf cg ch ci ck cl cm cn co cr cu cv cw cx cy cz de dj dk dm do dz ec ee eg eh er es et fi fj fk fm fo fr ga gb gd ge gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu id ie il im in io iq ir is it je jm jo jp ke kg kh ki km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc md me mf mg mh mk ml mm mn mo mp mq mr ms mt mu mv mw mx my mz na nc ne nf ng ni nl no np nr nu nz om pa pe pf pg ph pk pl pm pn pr ps pt pw py qa re ro rs ru rw sa sb sc sd se sg sh si sj sk sl sm sn so sr ss st sv sx sy sz tc td tf tg th tj tk tl tm tn to tr tt tv tw tz ua ug um us uy uz va vc ve vg vi vn vu wf ws ye yt za zm zw'.split(
    ' ',
  );
const KNOWN = new Set(COUNTRIES);
export const MOST_PLACE = { name: 80, street: 120, town: 80 } as const;

let names: { language: string; of: (code: string) => string } | undefined;
/** Browsers before Chromium 81 have no names of countries: there the letters stand alone. */
export function countryName(code: string): string {
  if (names?.language !== languageNow()) {
    const Names = (Intl as { DisplayNames?: typeof Intl.DisplayNames }).DisplayNames;
    const all = Names && new Names(locale(), { type: 'region' });
    names = { language: languageNow(), of: c => all?.of(c.toUpperCase()) ?? c.toUpperCase() };
  }
  return KNOWN.has(code) ? names.of(code) : t('gym.no_country');
}
/** From the language the phone is set to, such as cs-CZ. Nothing is asked for. */
export function likelyCountry(languages: readonly string[] = globalThis.navigator?.languages ?? []): string {
  const all = languages.map(l => /-([a-z]{2})\b/i.exec(l)?.[1]?.toLowerCase() ?? '').filter(c => KNOWN.has(c));
  const own = { en: '', cs: 'cz', sk: 'sk' }[languageNow()];
  // en-US is what a phone says when nobody has thought about it, so anything else counts for more.
  return all.find(c => c !== 'us') ?? (own || all[0] || '');
}
let english: Intl.DisplayNames | undefined;
/** Countries whose name begins with the typed words, in the reader's language, in English or as two letters. Without words the likely ones, each once. */
export function countriesLike(text: string, codes: string[], likely: string[]): string[] {
  const words = bare(text);
  if (!words) return [...new Set(likely)].filter(c => codes.includes(c));
  if (!english && 'DisplayNames' in Intl) english = new Intl.DisplayNames('en', { type: 'region' });
  const names = (c: string) => [countryName(c), english?.of(c.toUpperCase()) ?? ''].map(bare);
  return codes
    .map(c => ({ c, all: names(c), name: countryName(c) }))
    .filter(o => o.c === words || o.all.some(n => ` ${n}`.includes(` ${words}`)))
    .sort(
      (a, b) =>
        Number(b.all.some(n => n.startsWith(words))) - Number(a.all.some(n => n.startsWith(words))) ||
        a.name.localeCompare(b.name),
    )
    .map(o => o.c);
}
export const soundAddress = (a: unknown): a is Address => {
  const o = a as Partial<Address> | null;
  return !!o && [o.street, o.town].every(s => typeof s === 'string' && s.trim()) && KNOWN.has(o.country ?? '');
};
export const addressLine = (a: Address) => `${a.street}, ${a.town}`;
/** Where it is, in one line, as well as this gym says it. */
export const whereIs = (g: Pick<Gym, 'address' | 'place'>) => (g.address ? addressLine(g.address) : (g.place ?? ''));

/** Android asks which map app; anywhere else it is a page of OpenStreetMap. Only after a tap: whoever runs the map learns which gym it is. */
export function mapLink(
  g: Pick<Gym, 'name' | 'address' | 'at'>,
  android = /Android/.test(globalThis.navigator?.userAgent ?? ''),
) {
  const at = g.at?.every(Number.isFinite) ? g.at : undefined;
  if (!at && !g.address) return '';
  const words = g.address ? `${addressLine(g.address)}, ${g.address.country.toUpperCase()}` : '';
  if (android) return at ? `geo:${at}?q=${at}(${encodeURIComponent(g.name)})` : `geo:0,0?q=${encodeURIComponent(words)}`;
  return at
    ? `https://www.openstreetmap.org/?mlat=${at[0]}&mlon=${at[1]}#map=17/${at[0]}/${at[1]}`
    : `https://www.openstreetmap.org/search?query=${encodeURIComponent(words)}`;
}
/** Every word has to start a word of the name or the address. Names that begin with it come first. */
export function search<T extends Pick<Gym, 'name' | 'address' | 'place'>>(all: T[], text: string): T[] {
  const words = bare(text).split(' ').filter(Boolean);
  return all
    .map(g => ({ g, name: bare(g.name), rest: ` ${bare(`${g.name} ${whereIs(g)}`)}` }))
    .filter(o => words.every(w => o.rest.includes(` ${w}`)))
    .sort(
      (a, b) =>
        Number(b.name.startsWith(words[0] ?? '')) - Number(a.name.startsWith(words[0] ?? '')) || a.name.localeCompare(b.name),
    )
    .map(o => o.g);
}
