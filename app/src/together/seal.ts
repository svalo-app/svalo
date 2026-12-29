// Locks what phones in sync send each other, so that the server between them cannot read it.
import { bytesOf, letters } from '../shared/secret';

/** room + key, both random and base64url. */
export const [ROOM, KEY] = [16, 22];
const PASS = 'svalo room pass';
const LOCK = 'svalo room lock';
/** Characters of a locked message that the server takes. */
const MOST_DATA = 64_000;
const IV = 12;

/** False in a page without encryption, such as one from a server without https. */
export const canSeal = () => !!globalThis.crypto?.subtle;

export interface Seal {
  /** Shows the server that this phone has the whole code. */
  pass: string;
  /** null: longer than the server takes. */
  close: (phone: string, text: string) => Promise<string | null>;
  /** null: not from this room and this phone, or damaged. */
  open: (phone: string, data: string) => Promise<string | null>;
}
export async function sealFor(room: string, key: string): Promise<Seal> {
  const utf8 = (s: string) => new TextEncoder().encode(s);
  const from = await crypto.subtle.importKey('raw', bytesOf(key), 'HKDF', false, ['deriveBits', 'deriveKey']);
  const how = (info: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: utf8(room), info: utf8(info) });
  const pass = letters(new Uint8Array(await crypto.subtle.deriveBits(how(PASS), from, 256)));
  const lock = await crypto.subtle.deriveKey(how(LOCK), from, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  // The place is part of the lock, so the server cannot pass one phone's message off as another's.
  const place = (phone: string) => utf8(`r1 ${room} ${phone}`);
  return {
    pass,
    async close(phone, text) {
      const iv = crypto.getRandomValues(new Uint8Array(IV));
      const shut = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: place(phone) }, lock, utf8(text));
      const all = new Uint8Array(IV + shut.byteLength);
      all.set(iv);
      all.set(new Uint8Array(shut), IV);
      const data = letters(all);
      return data.length > MOST_DATA ? null : data;
    },
    async open(phone, data) {
      if (data.length > MOST_DATA) return null;
      try {
        const all = bytesOf(data);
        const text = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: all.subarray(0, IV), additionalData: place(phone) },
          lock,
          all.subarray(IV),
        );
        return new TextDecoder('utf-8', { fatal: true }).decode(text);
      } catch {
        return null;
      }
    },
  };
}
