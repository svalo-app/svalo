// Random words, and the print of one that may be shown while the word itself stays here.

/** base64url. Written here and not taken from a library: Chromium has its own only since 2025. */
export function letters(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}
/** The bytes of such a text. Throws when it is none. */
export const bytesOf = (text: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
/** So many random bytes as text. */
export const random = (bytes: number) => letters(crypto.getRandomValues(new Uint8Array(bytes)));
/** Whoever sees it can later check the word, but not guess it (PKCE, S256). */
export const challenge = async (word: string) =>
  letters(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(word))));
