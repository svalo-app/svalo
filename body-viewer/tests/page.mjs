// Uses body-viewer.html like a person would, at desktop and phone size: npm run test:page. Needs Playwright, see pictures.mjs.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { root } from './common.mjs';
let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright'));
} catch {
  console.log('Playwright is not installed. Run: npm i -D playwright && npx playwright install chromium');
  process.exit(2);
}
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }),
  bad = [];
let n = 0;
await Promise.all(
  [
    ['desktop', 1280, 800],
    ['phone', 390, 844],
  ].map(async ([name, width, height]) => {
    const p = await b.newPage({ viewport: { width, height } }),
      ok = (what, good) => {
        n++;
        if (!good) bad.push(`${name}: ${what}`);
      },
      wait = () => p.waitForTimeout(400),
      tag = () => p.isVisible('.tag'),
      text = () => p.textContent('.tag');
    p.on('pageerror', e => bad.push(`${name}: ${e.message}`));
    await p.addInitScript(() => {
      window.STILL = true;
    });
    await p.goto(pathToFileURL(join(root, 'body-viewer.html')).href);
    await p.waitForFunction('window.viewer');
    await p.evaluate(() => viewer.setPlay(false));
    const open = async (id, group, side) => {
      await p.selectOption('#ex', id);
      await p.evaluate(() => {
        viewer.setPos(50);
        scrollTo(0, 0);
      });
      await wait();
      return p.evaluate(([g, s]) => viewer.r.project(viewer.p.locate(g, s).center), [group, side]);
    };
    const at = await open('pull-up', 'lats', 'r'),
      tap = async () => {
        await p.mouse.click(...at);
        await wait();
      };
    ok('no name before a tap', !(await tag()));
    await tap();
    ok('the tapped muscle is named', (await tag()) && /Latissimus dorsi.*Lats, \d+% of full effort/.test(await text()));
    const [t, stage] = await p.evaluate(() =>
      ['.tag', '.stage'].map(q => {
        const r = document.querySelector(q).getBoundingClientRect();
        return [r.left, r.top, r.right, r.bottom];
      }),
    );
    ok('the name is inside the picture', t[0] >= stage[0] && t[1] >= stage[1] && t[2] <= stage[2] && t[3] <= stage[3]);
    ok('the name does not cover the tapped spot', at[0] < t[0] || at[0] > t[2] || at[1] < t[1] || at[1] > t[3]);
    await tap(); // to a muscle under it, or away
    if (await tag()) {
      ok('a second tap goes to the muscle under it', !/Lats/.test(await text()));
      await tap();
    }
    ok('tapping on clears', !(await tag()));
    await tap();
    await p.click('.tag button');
    await wait();
    ok('the cross clears', !(await tag()));
    await tap();
    await p.mouse.click(20, 300);
    await wait();
    ok('empty space clears', !(await tag()));
    await tap();
    await p.keyboard.press('Escape');
    await wait();
    ok('Esc clears', !(await tag()));
    // a muscle that works harder than the one on top of it is seen, and tapped, through a window
    const deep = await open('seal-row', 'upper_back', 'r'),
      names = [];
    await p.evaluate(() => Object.assign(viewer.r, { yaw: 180, pitch: 70 }));
    await p.evaluate(() => viewer.draw());
    const spot = await p.evaluate(() => {
      const { r, p } = viewer,
        { center } = p.locate('upper_back', 'r', r.model.structures.find(s => s.id === 'rhomboids_r').cell);
      return r.project(center);
    });
    for (let k = 0; k < 3; k++) {
      await p.mouse.click(...spot);
      await wait();
      names.push((await tag()) ? await text() : '');
    }
    ok(
      `taps go to the hidden muscle, the one on top, and away: ${names.join(' | ')}`,
      deep && /Upper back/.test(names[0]) && /Traps|Lats/.test(names[1]) && !names[2],
    );
    await open('split-squat', 'quads', 'r');
    await p.click('#bars button');
    await wait();
    ok('the chart selects a group', (await tag()) && /^Quads\d+%/.test(await text()));
    await p.keyboard.press('Escape');
    // both sides of a tapped muscle, and what it is for
    const chest = await open('push-up', 'chest', 'r');
    await p.evaluate(() => {
      const v = window.viewer,
        m = v.r.model,
        c = m.structures.find(s => s.id === 'pectoralis_major_sternocostal_r').cell;
      v.choose('chest', 'Pectoralis major', 'r', c);
    });
    await wait();
    const lit = await p.evaluate(() => {
      const v = window.viewer,
        m = v.r.model;
      return m.structures.filter(s => v.r.tintData[(512 + s.cell) * 4 + 1] === 255).map(s => s.id);
    });
    ok(
      'a tapped muscle is outlined on both sides',
      ['_r', '_l'].every(x => lit.some(id => id.startsWith('pectoralis_major') && id.endsWith(x))),
    );
    ok('it says what the muscle is for', /push/i.test(name === 'phone' ? await p.textContent('#tapText') : await text()));
    await p.keyboard.press('Escape');
    // one finger: up and down moves along the body, sideways turns
    const cam = () => p.evaluate(() => ({ yaw: viewer.r.yaw, y: viewer.r.center[1] })),
      box = await p.locator('#cv').boundingBox(),
      drag = async (dx, dy) => {
        const x = box.x + box.width / 2,
          y = box.y + box.height / 2,
          a = await cam();
        await p.mouse.move(x, y);
        await p.mouse.down();
        await p.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
        await p.mouse.move(x + dx, y + dy, { steps: 4 });
        await p.mouse.up();
        await wait();
        const b = await cam();
        return { turned: Math.abs(b.yaw - a.yaw), moved: b.y - a.y };
      };
    const up = await drag(3, 90),
      across = await drag(90, 3);
    ok('up and down moves along the body', up.moved > 0.05 && up.turned < 3);
    ok('sideways turns', across.turned > 20 && Math.abs(across.moved) < 0.03);
    // the body map turns by itself, stops when held, and Reset starts it again
    await p.click('#mode [data-k=map]');
    const turning = () => p.evaluate(() => viewer.S.spin);
    ok('the body map turns', await turning());
    await drag(60, 0);
    ok('dragging stops the turning', !(await turning()));
    await p.click('#cams >> text=Reset');
    ok('Reset starts the turning again', await turning());
    await p.click('#spin');
    ok('the button stops it', !(await turning()));
    await p.click('#spin');
    ok('the button starts it', await turning());
    await p.click('#spin');
    // frames per second
    ok(
      'the frame counter is in sight from the start',
      (await p.isVisible('#fps')) && /still|\d fps/.test(await p.textContent('#fps')),
    );
    await p.evaluate(() => {
      let i = 0;
      window.moving = setInterval(() => viewer.setPos(i++ % 100), 30);
    });
    await p.click('#mode [data-k=rep]');
    ok(
      'the frame counter counts',
      await p
        .waitForFunction(() => /\d fps · [\d.]+ ms a frame/.test(document.getElementById('fps').textContent), null, {
          timeout: 15000,
        })
        .then(
          () => true,
          () => false,
        ),
    );
    await p.evaluate(() => clearInterval(moving));
    await p.waitForTimeout(2000);
    ok('a still picture says so and keeps the number', /still, was \d+ fps/.test(await p.textContent('#fps')));
    await p.click('#openOpt');
    ok(
      'the graphics report names chip, sharpness and style',
      /pictures up to \d+ .*sharpness .*style \d/.test(await p.textContent('#gfx')),
    );
    await p.click('#closeOpt');
    await p.click('#fps');
    ok(
      'a tap folds the counter up',
      (await p.textContent('#fps')).trim() === 'FPS' && (await p.evaluate(() => viewer.r.onframe === null)),
    );
    await p.click('#fps');
    // as near as the movement allows: turning keeps it in, the buttons and Reset
    await p.selectOption('#ex', 'lat-pulldown');
    await wait();
    const far = () => p.evaluate(() => [viewer.r.span, viewer.r.yaw, viewer.framing.free]),
      first = await far();
    await drag(90, 0);
    const side = await far();
    ok('turning finds the distance again', side[1] !== first[1] && side[0] !== first[0] && !side[2]);
    await p.click('#cams >> text=+');
    await wait();
    const near = await far();
    ok('zooming lets go', near[2] && near[0] < side[0] * 0.8);
    await p.click('#cams >> text=Reset');
    await p.waitForFunction(() => !viewer.framing.from && !viewer.framing.free, null, { timeout: 15000 });
    const again = await far();
    ok('Reset finds the first view', Math.abs(again[0] - first[0]) < 0.001 && again[1] === first[1]);
    // up close: the finer surface comes by itself, zooming ends, and a tap on a crack in the belly does not reach the back. The pace is held, because a computer without a graphics card is slow enough to give the finer surface up
    ok('Fibers and tendons is the start style', await p.evaluate(() => viewer.r.style === 5));
    await p.evaluate(() => {
      window.was = [viewer.r.step, viewer.r.finest];
      viewer.r.fixed = viewer.r.finest = true;
      viewer.framing.free = true;
      viewer.r.zoom(0.01);
      viewer.draw();
    });
    ok('the closest view is 25 cm', await p.evaluate(() => viewer.r.span === 0.25));
    ok(
      'the finer surface is made and drawn',
      await p
        .waitForFunction(
          () => {
            viewer.draw();
            return viewer.r.near && viewer.r.parts.every(q => q.fine || !q.make.show);
          },
          null,
          { timeout: 60000, polling: 300 },
        )
        .then(
          () => true,
          () => false,
        ),
    );
    ok(
      'a tap on a crack in the belly stays in front',
      await p.evaluate(() => {
        const { r, setPos } = viewer;
        viewer.S.mode = 'map';
        viewer.enter();
        viewer.spin(false);
        r.yaw = 0;
        r.pitch = 5;
        r.span = 1.1;
        r.center = [0, 1.1, 0];
        r.pad = [0, 0];
        const gl = r.gl,
          id = c => r.model.structures.find(s => s.cell === c)?.id || r.model.patches.find(q => q.cell === c)?.covering || '',
          back = /erector|thoraco|deep_spinal|quadratus|lumbar|psoas|latiss/,
          R = r.begin(),
          W = r.cv.width,
          H = r.cv.height,
          d = new Uint8Array(W * H * 4);
        gl.viewport(0, 0, W, H);
        gl.clearColor(1, 1, 1, 1);
        gl.enable(gl.DEPTH_TEST);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        r.body(
          r.parts.filter(q => q.lod === 'full'),
          'show',
          3,
        );
        gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, d);
        const [cx, y0] = r.project([0, 1.28, 0.12]),
          [, y1] = r.project([0, 0.92, 0.12]),
          spots = [];
        for (let y = Math.round(y0 * R); y < y1 * R; y++)
          for (let x = Math.round((cx - 12) * R); x < (cx + 12) * R; x++) {
            const o = ((H - y) * W + x) * 4;
            if (back.test(id(d[o] + 256 * d[o + 1]))) spots.push([x / R, y / R]);
          }
        const wrong = spots
          .filter((_, i) => i % Math.ceil(spots.length / 6) === 0)
          .filter(([x, y]) => back.test(id(r.pick(x, y))));
        viewer.S.mode = 'rep';
        viewer.enter();
        return !wrong.length;
      }),
    );
    for (const o of await p.$$eval('#ex option', l => l.map(x => x.value))) {
      await p.selectOption('#ex', o);
      await p.waitForTimeout(30);
    }
    ok('every exercise opens', true);
    ok('nothing sticks out sideways', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.close();
  }),
);
await b.close();
for (const x of bad) console.log('FAIL', x);
console.log(bad.length ? `${bad.length} problems` : `page works, ${n} checks`);
process.exit(bad.length ? 1 : 0);
