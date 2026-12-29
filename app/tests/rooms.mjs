// A small server with the rules of a room (docs/api.md), for phones in sync without the real program.
// Every phone of a test runs in its own `on(phone, ...)`, so that a connection can be cut for one of them.
import { AsyncLocalStorage } from 'node:async_hooks';

const whose = new AsyncLocalStorage();
export const on = (phone, f) => whose.run(phone, f);

export function roomServer(origin) {
  const rooms = new Map();
  let births = 0;
  const f = {
    /** Everything that was asked, as it was sent. */
    log: [],
    down: new Set(),
    restart() {
      for (const r of rooms.values()) r.end();
      rooms.clear();
    },
    rooms,
  };
  const answer = (status, body) => new Response(JSON.stringify(body), { status });
  const no = (status, code) => answer(status, { error: { code, message: code } });
  f.fetch = async (url, o = {}) => {
    const phone = whose.getStore();
    const to = new URL(url, origin);
    f.log.push({ by: phone, url: String(url), ...o });
    if (f.down.has(phone) || to.origin !== origin) throw new TypeError('no connection');
    await new Promise(r => setTimeout(r, 1));
    const [, , , id, , slot] = to.pathname.split('/');
    const pass = o.headers?.authorization?.replace('Bearer ', '');
    const body = o.body && JSON.parse(o.body);
    const room = rooms.get(id);
    if (slot === undefined && !to.pathname.endsWith('/phones')) {
      if (o.headers?.authorization) return no(401, 'signed_out'); // cookies only in this one
      if (o.method === 'DELETE') {
        room?.end();
        rooms.delete(id);
        return answer(200, {});
      }
      if (room && room.pass !== body.pass) return no(409, 'conflict');
      if (!room) {
        const wake = new Set();
        const r = { pass: body.pass, born: `b${++births}`, v: 0, phones: new Map(), until: Date.now() + 12 * 36e5, wake };
        r.end = () => {
          r.over = true;
          for (const w of [...wake]) w();
        };
        rooms.set(id, r);
      }
      const { born, until } = rooms.get(id);
      return answer(200, { born, until });
    }
    if (!room || room.pass !== pass) return no(404, 'not_found');
    if (o.method === 'PUT') {
      if (body.data.length > 64_000 || (!room.phones.has(slot) && room.phones.size >= 8)) return no(422, 'invalid');
      room.phones.set(slot, { v: ++room.v, data: body.data });
      for (const w of [...room.wake]) w();
      return answer(200, { born: room.born, v: room.v });
    }
    const seen = to.searchParams.get('born') === room.born ? Number(to.searchParams.get('seen')) : 0;
    if (seen >= room.v && Number(to.searchParams.get('wait'))) {
      await new Promise((done, fail) => {
        const end = () => {
          room.wake.delete(end);
          clearTimeout(clock);
          o.signal?.aborted ? fail(new DOMException('stopped', 'AbortError')) : done();
        };
        const clock = setTimeout(end, 25_000);
        room.wake.add(end);
        o.signal?.addEventListener('abort', end, { once: true });
      });
      if (f.down.has(phone)) throw new TypeError('cut off');
      if (room.over) return no(404, 'not_found');
    }
    const phones = [...room.phones].map(([id, p]) => ({ id, v: p.v, ...(p.v > seen ? { data: p.data } : {}) }));
    return answer(200, { born: room.born, v: room.v, phones });
  };
  return f;
}
