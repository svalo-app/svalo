// A stand-in for the server, after "Sync" in docs/api.md, for as many phones as a test needs. The options make it older or newer.
import { another, olderPhone, smallStorage } from './app.mjs';

const KINDS = ['workout', 'template', 'note', 'favourite', 'settings', 'gym', 'own'];
/**
 * kinds: what it takes; anything else is answered with "invalid". page: at most so many records in one answer.
 * most: how many changes it looks at in one request. more: fields and records only a newer one sends.
 */
export function server({ kinds = KINDS, page = 1000, most = 500, more = {} } = {}) {
  const records = new Map();
  const log = [];
  let rev = 0;
  const put = (kind, id, body) => records.set(`${kind}/${id}`, { kind, id, rev: ++rev, body, by: 'me', at: rev });
  const one = ({ kind, id, base, body }) => {
    if (!kinds.includes(kind)) return { ok: false, code: 'invalid', message: 'unknown kind' };
    const now = records.get(`${kind}/${id}`);
    if (now && now.rev !== base) return { ok: false, code: 'conflict', current: now };
    put(kind, id, body);
    return { ok: true, rev };
  };
  const answer = ({ cursor, changes }) => {
    const results = changes.slice(0, most).map(one);
    const news = [...records.values()].filter(r => r.rev > Number(cursor ?? 0)).sort((a, b) => a.rev - b.rev);
    const some = news.slice(0, page);
    const cut = some.length < news.length;
    return {
      v: 1,
      results,
      records: some,
      gyms: [],
      cursor: String(cut ? some.at(-1).rev : rev),
      more: cut,
      resend: false,
      notices: 0,
      proposals: 0,
      ...more,
    };
  };
  const f = async (url, o) => {
    if (f.down) throw new TypeError('no connection');
    if (url !== '/api/sync') return { ok: false, status: 404, json: async () => ({ error: { code: 'not_found', message: '' } }) };
    const body = JSON.parse(o.body);
    log.push(body);
    const a = structuredClone(answer(body));
    return { ok: true, status: 200, json: async () => a };
  };
  return Object.assign(f, { records, log, put, kinds: k => (kinds = k) });
}
let n = 0;
/** A phone that is signed in, with these records on its disk. */
export async function phone(records = [], cursor = null) {
  globalThis.localStorage = smallStorage(Object.fromEntries(records.map(r => [`svalo:${r.kind}/${r.id}`, JSON.stringify(r)])));
  globalThis.indexedDB = undefined;
  const app = await another(`phone${n++}`);
  await app.store.open();
  olderPhone(app);
  app.store.book.put('account', 'me', { me: { id: 'me', name: 'M', passkeys: [] }, cursor, notices: 0, proposals: 0 });
  app.account.openAccount();
  return app;
}
export const sync = async (...phones) => {
  for (const p of phones) await p.engine.sync();
};
/** Answers by "METHOD /path": a body, a refusal, or a function of what was sent. What is not listed is unknown to the server. */
export function answers(table) {
  const log = [];
  const f = async (url, o) => {
    const name = `${o.method} ${url.replace('/api', '')}`;
    const body = o.body && JSON.parse(o.body);
    log.push({ name, body, headers: o.headers });
    const a = table[name];
    if (a === 'cut') throw new TypeError('no connection');
    const made = typeof a === 'function' ? a(body) : a;
    if (made === undefined) return { ok: false, status: 404, json: async () => ({ error: { code: 'not_found', message: '' } }) };
    if (made.code) return { ok: false, status: made.status ?? 403, json: async () => ({ error: { message: 'No', ...made } }) };
    if (made.page) return { ok: made.status < 400, status: made.status, json: async () => JSON.parse(made.page) };
    return { ok: true, status: 200, json: async () => structuredClone(made) };
  };
  globalThis.fetch = f;
  return Object.assign(log, { names: () => log.map(l => l.name), table });
}
/** The same phone with nobody signed in. */
export const nobody = async (records = []) => {
  const a = await phone(records);
  a.store.book.put('account', 'me', null);
  a.account.openAccount();
  return a;
};
