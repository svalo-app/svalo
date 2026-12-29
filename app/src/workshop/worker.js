// Runs beside the page, one for each body: the check of a movement, and its pace. The body viewer's own rules.

import { allowed, load, measure } from '../../../body-viewer/src/clip.js';
import { pick } from '../../../body-viewer/src/exercises.js';
import { form, limits } from '../../../body-viewer/src/form.js';
import { readModel } from '../../../body-viewer/src/model.js';
import { pacer } from '../../../body-viewer/src/pace.js';
import { frames, plan } from '../../../body-viewer/src/timing.js';
import { exercise, read, rulesOf } from './file.js';
import { gunzip } from './load.js';
import { posed } from './trial.js';

/** Millimetres that a person's movement may have on top of what ours may. A small, sensible change to one of ours went over by half a millimetre and was refused. */
const ROOM = 2;

/** answer(message) for the messages of the page: { init }, { pace: file }, { check: file, track }. */
export function answers() {
  let model, body, D, tempo, contact, name;
  const own = (file, track) =>
    pick({ exercises: [exercise(file, D, tempo)], ...(track ? { timing: { own: track } } : {}) }, 'own');
  return q => {
    if (q.init) {
      ({ name, D, tempo, contact } = q.init);
      model = readModel(q.init.buffer);
      body = load(model);
      return { ready: name };
    }
    if (q.pace) {
      const ex = own(q.pace);
      // The name decides only how a body that stands sways a little. With the one of our exercise, an unchanged copy moves exactly like it.
      return { track: pacer(body.sk, tempo).lift(ex, ex.pace, q.pace.like.replace(':', ' ')) };
    }
    const ex = own(q.check, q.track),
      [id, version] = q.check.like.split(':'),
      hz = plan(ex).hz,
      F = frames(ex),
      found = [],
      t0 = performance.now();
    for (const [what, { d, n }] of Object.entries(measure(body, ex))) {
      const [most, rule] = allowed(contact, what, id, version),
        mm = d * 1000;
      const room = most + ROOM;
      found.push({ what, value: mm, most: room, at: n / F, bad: !(mm <= room), why: rule?.why });
    }
    const limit = limits(q.check.pace.kind);
    for (const [what, { v, at }] of Object.entries(form(model, body.sk, ex))) {
      const most = limit[what];
      found.push({
        form: what,
        value: v,
        most,
        at: (parseFloat(at) * hz) / F || 0,
        joint: at.replace(/^[\d.]+ s ?/, ''),
        bad: !(v <= most),
      });
    }
    return {
      body: name,
      found: found.filter(f => f.bad).sort((a, b) => b.value / b.most - a.value / a.most),
      looked: F,
      ms: performance.now() - t0,
    };
  };
}

/** The app asks this before it shows a movement: nothing that a file says about itself counts. { move, data, bodies } gives { ex, track } or { bad }. */
export async function judge({ move, data, bodies }) {
  const { D, tempo, contact } = JSON.parse(new TextDecoder().decode(await gunzip(data)));
  const { file, problems } = read(JSON.stringify(move), rulesOf(D, tempo));
  if (!file) return { bad: `${problems[0].where} ${problems[0].what}` };
  let track;
  for (const [name, url] of Object.entries(bodies)) {
    const ask = answers();
    const buffer = await gunzip(url);
    if (!track) {
      try {
        posed(load(readModel(buffer.slice(0))).sk, file, D, tempo);
      } catch {
        return { bad: 'no pose' };
      }
    }
    ask({ init: { name, buffer, D, tempo, contact } });
    track ??= ask({ pace: file }).track;
    const { found } = ask({ check: file, track });
    if (found.length) return { bad: found[0].what ?? found[0].form };
  }
  return { ex: exercise(file, D, tempo), track };
}
