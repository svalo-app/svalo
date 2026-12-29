// Starts the workshop page. The app hands over what it is about in localStorage; the page never touches the sign-in or the workouts.
import '../shared/older';
import { missed, speak, T, translate } from './lang.js';
import { gunzip } from './load.js';
import { boot } from './page.js';

/** Filled in by tools/build.mjs: { data, worker, bodies: { male: [body, fibres], female } }. */
const FILES = __WORKSHOP_FILES__;
const from = (() => {
  try {
    const o = JSON.parse(localStorage.getItem('svalo-workshop-in'));
    return o && typeof o === 'object' ? o : null;
  } catch {
    return null;
  }
})();
async function start() {
  speak(from?.lang);
  translate(document.body);
  document.title = `${T('Movement workshop')} - Svalo`;
  const bodies = {};
  const [data] = await Promise.all([
    gunzip(FILES.data),
    ...Object.entries(FILES.bodies).flatMap(([k, [body, fibres]]) => [
      gunzip(body).then(b => (bodies[`body-${k}`] = b)),
      gunzip(fibres).then(b => (bodies[`fibres-${k}`] = b)),
    ]),
  ]);
  await boot({ ...JSON.parse(new TextDecoder().decode(data)), bodies, from, worker: () => new Worker(FILES.worker) });
  window.workshop.missed = missed;
}
start().catch(e => {
  console.error(e);
  const wait = document.getElementById('wait') ?? document.querySelector('.stage').appendChild(document.createElement('div'));
  wait.id = 'wait';
  wait.textContent = T('The figure could not start. Check the connection and open the page again.');
});
