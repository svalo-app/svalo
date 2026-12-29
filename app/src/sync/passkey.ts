// Passkeys as JSON, the way the server speaks. Browsers can do it themselves only lately (iPhones since 18.4), so it is done here for all.
import { SHELL } from '../config';
import { bytesOf, letters } from '../shared/secret';
import { ApiError } from './api';

const text = (b: ArrayBuffer) => letters(new Uint8Array(b));
interface Named {
  id: string;
}
/** What the server sends: the same as the browser wants, with text in the place of bytes. */
export interface Asked {
  challenge: string;
  user?: Named;
  excludeCredentials?: Named[];
  allowCredentials?: Named[];
}
const listed = (l: Named[] = []) => l.map(c => ({ ...c, id: bytesOf(c.id) }));

/** Passkeys belong to the website, so the Android app signs in with a code from it. */
export const passkeys = () => !SHELL && typeof PublicKeyCredential !== 'undefined' && !!navigator.credentials;

export async function credential(kind: 'create' | 'get', o: Asked): Promise<object> {
  const publicKey: unknown = {
    ...o,
    challenge: bytesOf(o.challenge),
    ...(o.user ? { user: { ...o.user, id: bytesOf(o.user.id) } } : {}),
    excludeCredentials: listed(o.excludeCredentials),
    allowCredentials: listed(o.allowCredentials),
  };
  let got: Credential | null;
  try {
    got =
      kind === 'create'
        ? await navigator.credentials.create({ publicKey: publicKey as PublicKeyCredentialCreationOptions })
        : await navigator.credentials.get({ publicKey: publicKey as PublicKeyCredentialRequestOptions });
  } catch {
    throw new ApiError('cancelled');
  }
  if (!got) throw new ApiError('cancelled');
  return written(got as PublicKeyCredential);
}
function written(c: PublicKeyCredential): object {
  const r = c.response as AuthenticatorAttestationResponse & AuthenticatorAssertionResponse;
  const response: Record<string, unknown> = { clientDataJSON: text(r.clientDataJSON) };
  if (r.attestationObject) {
    response.attestationObject = text(r.attestationObject);
    response.transports = r.getTransports?.() ?? [];
  } else {
    response.authenticatorData = text(r.authenticatorData);
    response.signature = text(r.signature);
    response.userHandle = r.userHandle ? text(r.userHandle) : null;
  }
  return {
    id: c.id,
    rawId: text(c.rawId),
    type: c.type,
    response,
    clientExtensionResults: c.getClientExtensionResults(),
    authenticatorAttachment: c.authenticatorAttachment ?? null,
  };
}
/**
 * Chat apps open links in a small browser of their own, where passkeys mostly do not work and whatever is saved gets lost.
 * On Android it says "wv", on iPhones the word Safari is missing; the others give their name.
 */
export const insideApp = (agent = navigator.userAgent, installed = matchMedia('(display-mode: standalone)').matches) =>
  !SHELL &&
  !installed &&
  (/; wv\)|FBA[NV]|FB_IAB|Messenger|Instagram|Barcelona|Telegram|WhatsApp|Snapchat|TikTok|musical_ly|Bytedance|LinkedInApp|\bLine\/|MicroMessenger|\bGSA\//.test(
    agent,
  ) ||
    (/AppleWebKit/.test(agent) && !/Safari\//.test(agent)));
/** The browser to open instead, by the name people know. */
export const usualBrowser = (agent = navigator.userAgent) => (/iPhone|iPad|Macintosh/.test(agent) ? 'Safari' : 'Chrome');
