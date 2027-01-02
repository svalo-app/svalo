# Svalo body viewer

The animated 3D body with muscle colours, and the body map. The app in `../app` is built with it.

**Status:** Nearly 500 exercises, many in several versions, works in desktop Chromium. Not yet tried on a real phone. See [Known problems](#known-problems).

## Run it
- **Just look:** run `npm run bundle`, then open `body-viewer.html` with a double click. One 8.7 MB file, no internet needed.
- **While changing code:** run `python -m http.server 8000` in this folder and open http://localhost:8000. This loads `index.html` and the separate files.

After a change (Node 18 or newer, nothing to install):

| Command | What it does |
|---|---|
| `npm run check` | Measures every exercise on both bodies and the colour scales. Looks at every frame as it is played. Must end with "all good" (about 90 seconds on 4 cores). `node tools/check.mjs pull-up,dip` measures only these, without the comparison |
| `node tools/timing.mjs` | After changing a movement: works out again how it runs in time, see [Timing](#timing-datatimingjson). The other commands read its result |
| `npm run audit` | Compares every movement with published technique and writes `AUDIT.md`. `check` runs the same comparison |
| `node tools/origins.mjs` | Copies the muscle values from `data/muscle-sources.json` into `load`, notes how well each movement is backed, and lists what still has no origin |
| `npm run frames` | After a changed or new movement: finds what the camera must keep in the picture, see [How near the camera stands](#how-near-the-camera-stands) |
| `npm run bake` | Rewrites `motion/` from `data/exercises.json` |
| `npm run bundle` | Rewrites `body-viewer.html` |
| `node tools/holes.mjs --quick` (3 minutes; without `--quick` every movement, about 30) | After another body, or when something looks torn: searches every pose from 22 sides for spots where a deeper muscle or bone comes through, or a hole shows the inside. Prints the largest of each kind and where to look, see [Deep parts](#looks) |
| `npm run fibres` | After new movements or another body (about 20 minutes; after new or changed movements alone `ADD=id,id node tools/surface.mjs` takes 1 to 2): works out the fibre directions and which triangles can ever be seen. Without it a new pose may show a small hole where a muscle was thought to be always covered |
| `npm test` | All tests, see [Tests](#tests) |

For a new exercise see [Adding an exercise](#adding-an-exercise). `check` cannot tell whether a movement looks natural, so look at it too.

## Tests
For trying another body, another solver or new movements without breaking what works.

| Command | Needs | Checks |
|---|---|---|
| `npm test` (5 to 20 minutes, it uses every core) | Node only | **Body:** every `assets/body-*.bin` has the joints, anchors, muscles, sound mesh and fibre directions the viewer needs, and human proportions. **Hands:** fingers go round the handle, an empty hand is relaxed. **Movement:** joints are within 2 mm of the saved positions. **Exercises:** every one, on both bodies: moves (or holds, if it is a hold), stays the same on both sides, has texts, known muscles, a source and an origin for its muscle values. **Clipping:** nothing goes into anything else, floats or moves although it stands, in every version on both bodies (`tools/clip.mjs`), and the check itself finds faults put in on purpose. **Timing:** in the air the body falls with gravity, on the floor it is pushed and never pulled, who stands is in balance, no limb is thrown about, each repetition leads into the next. **Data:** body map numbers as saved, exercises complete, body map numbers as saved. **View:** turning keeps the body in the middle, a tapped muscle includes its twin and all its heads, in-between poses are within 4 mm of solved ones. **Distance:** the body and all that moves stay in the picture, in every movement, on both bodies and three screen sizes, also when turned. Also runs `check` |
| `npm run test:pictures` (about 3 minutes) | Playwright | Takes 160 pictures (80 of each body) and compares them with the saved ones. Then 320 views through plates, frames, benches and pads (10 exercises, 8 sides, bar and body, 2 bodies): what stands behind must still show. `tests/out/report.html` shows before, now and the difference. `-- --only squat` takes only some |
| `npm run test:page` | Playwright | Uses the page like a person at desktop and phone size: tapping a muscle, its name and what it is for, the outline on both sides, the four ways to clear it, dragging, turning after Reset, the frame counter, opening every exercise |
| `npm run accept`, `npm run test:pictures -- --accept` | | Saves the present numbers or pictures as the new ones to compare with. Look at them first |

**Try another body:** pack it with `tools/pack-model.mjs`, run `npm run fibres`, then `npm test`. A failing line names what the body lacks. `tests/baseline/` holds the saved numbers and pictures, `tests/pictures.json` the list of pictures. Pictures were saved with software drawing in Chromium; another computer may shift edges a little, so up to 0.4% of a picture may differ.

## What is where

| Folder | Holds | Knows about drawing? |
|---|---|---|
| `data/` | Exercises, the references they are compared with, muscle groups, standing pose, made-up sample log | No |
| `assets/` | Male and female body: shape, skeleton, muscle list, fibre directions | No |
| `src/solver.js`, `math.js`, `exercises.js`, `model.js`, `muscles.js`, `props.js`, `log.js`, `effort.js`, `measure.js`, `timing.js`, `mass.js` | Turn data into joint rotations, equipment positions, effort per muscle and hard sets | No |
| `src/clip.js`, `form.js`, `pace.js` | The clipping check, the body check (joints, hands, feet, floor) and the pace of one movement. `tools/clip.mjs`, `check.mjs` and `timing.mjs` run them over the library, the workshop page runs them beside the page. The app does not need them | No |
| `motion/` | The solver's result as plain numbers, for other programs. Made by `npm run bake`, 120 MB, nothing here reads it | No |
| `src/renderer.js`, `shaders.js`, `player.js` | Draw it (WebGL2) | Yes |
| `src/hidden.js` | Muscles seen through the ones on top of them | Yes |
| `src/select.js` | What counts as one muscle when it is tapped | No |
| `src/meter.js` | Frames per second | Yes |
| `src/frame.js` | How near the camera stands to a movement | No |
| `src/controls.js` | Mouse, touch and keys for the camera | Yes |
| `src/label.js` | Name beside the selected muscle | Yes |
| `src/app.js`, `index.html` | Buttons and options | Yes |
| `tests/` | Tests, saved numbers and pictures | No |
| `tools/` | Check, audit, fibre directions, visible triangles, bake, bundle, repack the body, contact sheets | No |

**App stack:** a web UI in Capacitor can use everything here. If that ever changes, a Flutter app can use `data/`, `assets/` and `motion/` as they are, but needs its own drawing code. The solver is only needed there if movements must change live, for example a depth slider.

## Moving the view
| | Turn | Along the body | Tilt | Zoom | Move freely |
|---|---|---|---|---|---|
| Touch | One finger sideways | One finger up and down | Two fingers up and down | Pinch | Two fingers sideways |
| Mouse | Drag sideways | Drag up and down | Shift or middle drag | Wheel, at the pointer | Right drag |
| Keys | Shift, left and right | Up and down | Shift, up and down | + and - | Arrows |

- The body turns around its own middle, wherever the camera has been moved (`renderer.turn`).
- Double-click a muscle, or select it and press "Zoom to muscle", to go to it. The camera then follows it during the rep.
- "Reset" or 0 goes back to the first view. In the body map it also starts the slow turning again. "Turn" and "Stop" switch the turning by hand; dragging stops it. With reduced motion set on the device it never starts by itself.
- The figure keeps all touches on it. Leave room beside or below it so that the page can be scrolled.

## How near the camera stands

| | Rule |
|---|---|
| In the picture at every moment | The body and everything that moves. Only what stands still, such as the tower of a cable machine or the end of a bench, may run out |
| First everything, then closer | 29 of 575 movements. The first repetition shows all of the equipment, then the camera glides for 1.4 s to what works. Legs that stand still leave the picture |
| Which ones | All of these: only small muscles do the main work (arms, shoulders, neck), the legs stand still, the equipment makes the person at least 10% smaller, and closer is at least 1.5 times as large as everything and 1.2 times as large as the person alone. `node tools/frames.mjs --list` prints them |
| Turning | The camera steps back or closer by itself so that all stays in |
| Pinch, wheel, moving, tilting, double tap | The person decides, until Reset |
| Reduced motion | No glide: these 28 stay on the person |

- `data/frames.json` (155 KB): for each movement and body the points that are outermost from any side at any of 60 moments, about 40 each, to about 5 mm. **After new or changed movements run `npm run frames`** (1.5 minutes on 4 cores); a test fails when one is missing or something leaves the picture.
- `src/frame.js`: `fit` finds the camera, `heightFor` how tall the picture should be, `Framing` holds the camera. Give `pick` the data as `frames`, make `new Framing(renderer, exercise, 'male')`, call `update(repetitions)` before each drawing and draw on while it returns true. Set `free = true` when fingers move or zoom, `start(true)` for Reset. A movement without points, such as one just made in the workshop, keeps its own `view`.
- Middle of all movements on a phone 360 wide: the person is 1.9 times as large as before, and covers 12.8% of the picture instead of 4.7%.

## Selected muscle
A lighter tint would be easy to miss and change the heat colour.

| What | How |
|---|---|
| The tapped muscle, **left and right, with all its heads** | Bright cyan outline with a thin dark edge, drawn from a blurred mask with one sample or more for every dot of the canvas, so it is smooth and equally wide everywhere. Cyan is on none of the four colour scales. Its own colour stays true |
| The rest of its group | Stays bright, without an outline |
| Everything else | Darker and greyer |
| Name | Beside the muscle, joined by a line, with its group, effort and one short line on what it is for (`data/muscle-uses.json`). On a phone that line is under the figure, so it does not cover the body. The name follows the muscle during the rep and shows the effort of the side that was tapped |
| Chosen from the chart | The whole group gets the outline |
| Clear | The cross, a second tap, a tap on empty space, or Esc |

A sliver of a chosen muscle that peeks past another one keeps its colour but gets no line, which would be a dark or blue dot (seen on the dead bug with the hip flexors, 28 December 2026). `EDGE_FS` looks from the middle of each spot: less than about 18 square points within 14 points, or too small for the bright part of the line, means no line. A smaller circle or a higher limit cut off the ends of thin muscles. Drawn by the processor a picture with a chosen muscle takes 366 ms instead of 330 (+11%); not measured on a graphics card, where only the few dots near the line do this work.

In Skeleton a selected muscle is drawn solid even when it rests. With four styles side by side the name is at the bottom instead.

**What a tap hits:** `renderer.pick` draws a tiny picture of its own round the finger. Something less than 2.5 page pixels wide, such as a crack between two muscles, does not count, the nearest muscle beside it does.

**To use it in another front end:** `player.paint(effort, { selected: group, cell })` draws it (`cell` is what `renderer.pick` returned; leave it out for the whole group). `label(box, onClear)` from `src/label.js` makes the name; after every `renderer.draw()` call `place(renderer.project(m.center), m.size / renderer.view().k)` with `m = player.locate(group, side, cell)`. `set(title, detail, note)` fills it. Copy the `.tag` and `#tagBox` styles from `index.html`.

## Adding an exercise
Look for it first under other names: `app/src/exercises/also.json`, and the `variants` of similar exercises. Then begin with a copy of the one that moves most like it, in the folder of the repository:

`node app/tools/new-exercise.mjs goblet-reverse-lunge "Goblet reverse lunge" --like reverse-lunge`

It writes the entry of `like` once more into six of the files below, and lists what it can't copy. Then make the copies your own.

| Where | What | Forgotten? |
|---|---|---|
| `data/exercises.json` | The movement, see [Exercise data](#exercise-data-dataexercisesjson) | |
| `data/muscle-sources.json` | Where each muscle value comes from | A test says so |
| `data/references.json` | What the movement was compared with. Without a published source leave the exercise out | A test says so |
| `data/tempo.json` | Its pace, usually `{ "kind": … }` like the nearest one | `timing.mjs` stops |
| `app/src/exercises/more.ts` | Name and equipment in the app | A test says so |
| `app/src/exercises/howto.json` | The steps | A test says so |
| `app/src/workout/training-defaults.json`, `rest.exercises` | `large`, `small` or `light`, for rest and warm-up | A test says so |
| `app/src/hurts/joints.json` | What it does with seven joints. We measure that with a tool of our own: leave the copied line and say in the pull request that it is a guess | A test says so |
| `app/src/exercises/also.json` | Other names people search for | Nothing says so |
| `names/` and `steps/` in `app/src/exercises/` | Other languages, if you speak them | Shown in English |

Then, in this order, in this folder (`id` is yours):

1. `node tools/origins.mjs`
2. `node tools/timing.mjs id`
3. `node tools/clip.mjs id --every` and `node tools/check.mjs id`, until nothing is found. Look at the movement from several sides.
4. `npm run frames`
5. `npm run accept`, which adds it to the saved positions. In `git diff` no older exercise may have changed.
6. `npm test`
7. In the folder of the repository: `node app/tools/ids.mjs`, `node app/tools/compared.mjs`, `node server/tools/catalog.mjs` and `node server/tools/counts.mjs`, then the tests of app and server.

## Exercise data: `data/exercises.json`
Metres and degrees. +Y is up, +Z is forward, +X is the body's left. Lengths are for the male body and are scaled for others. Only the right side is written (negative x); the left is its mirror image.

A number that changes during the rep is a list: `[a, b]` runs from the start to the turning point, `[a, m, b]` passes `m` half way, and four or more numbers are evenly spaced points. The way back is the same path, at its own pace. Jumps go through their points once, from start to end, with straight lines between them, see [Timing](#timing-datatimingjson).

| Field | Meaning |
|---|---|
| `id`, `name`, `position` | `position` is standing, seated, kneeling, hanging or on the floor; the picker groups by it |
| `equipment`, `attachment` | What is needed, for the later gym filter. `attachment` is for example "rope" or "wide bar" |
| `optional` | Those pieces of `equipment` the exercise can be done without: a weight of 0 kg. A gym without them still has the exercise |
| `load`, `loadBasis` | Effort per muscle group, 0 to 1. The number is always ours; `sources` means that `data/muscle-sources.json` says where each one comes from, even if that is only a guess |
| `movementBasis` | `measured`: at least one angle was compared with a measurement. `described`: only with written instructions. `own`: our reading of the name, nothing to compare with |
| `same` | The same exercise in the Open Exercises Dataset. Empty when there is none |
| `trunk` | `pitch` lean, `spine` bend, `neck`; `y` and `z` place the pelvis when seated |
| `trunk.curl` | How far the back bends out of its hollow, 60% of it low in the back. The pelvis then tips less than the trunk, the ribs more, and the line from hips to shoulders keeps its lean. See [A back that gives](#a-back-that-gives-and-an-early-lean) |
| `legs.lead`, `legs.stand` | `lead`: trunk and shins lean early in a squat, as measured. `stand`: shin lean when standing, for a squat with a bar |
| `legs.mode` | `stance`: feet flat, knee bend given. `planted`: seated with fixed feet. `free`: thigh and knee angles given. `plank`: hip and knee bend relative to the trunk, feet stay put |
| `legs.balance` | `pitch`: trunk leans until the bar is over mid-foot. `shin`: for hinges, trunk lean and shin lean given, the hips go back as far as the knee bend asks |
| `legs.other` | The left leg does something else, as in a split squat or lunge |
| `legs.heel`, `toesFlat`, `knees` | Heel raised about the ball of the foot, toes staying flat, direction the knee points |
| `trunk.turn`, `trunk.side`, `trunk.x` | The trunk turns to one side, the spine bends sideways (plus = to the right), the hips move sideways (metres, minus = to the right) |
| `roll` | Lying or leaning on one side: the pose is worked out upright, then turned as a whole by `angle` (plus = onto the right side) and moved by `x`, `y`, `z`. `yaw` turns it about the upright axis (plus = facing left), as on a swivel seat |
| `legs.other.straight` | A step to the side: the hips move over the right foot until the left knee has this bend |
| `legs.turn` | A free leg, or a leg in a plank, turned about its own length, plus = toes out |
| `trunk.back`, `legs.hips` | Place the shoulder blades or the hips instead of the pelvis, as in a hip thrust or on a back extension bench |
| `legs.kneel`, `legs.tilt`, `legs.kneesOut` | Where the knee rests; the foot on a sloping plate; knees wider than the toes |
| `arms.fit` | `height`: hanging, the body is as high as the elbow bend asks. `lean`: push-up or bear, the trunk leans until the arms fit. `support`: dips, the body is as high above the hands as the elbow bend asks |
| `arms.flat`, `arms.palm`, `arms.bar` | Where the fingers point when the palm lies on a surface; the direction away from that surface if it is not the floor; bar on the back |
| `arms.mode` | `reach`: the hand goes to `grip`. `swing`: upper-arm angle and elbow `bend` given |
| `arms.on`, `arms.frame` | `chest`: grip point, or directions, move with the trunk. `on: pelvis`: a hand resting on the hip stays there while the trunk bends. `on: floor`: the hand lies still on the floor while `roll` turns the body |
| `arms.elbow`, `arms.fold`, `arms.thumb` | Directions: where the elbow points, where the forearm folds, where the thumb side of the handle points |
| `arms.pinch` | A plate held between the straight thumb and the straight fingers |
| `arms.width` | Keeps the hands at one place on a bar |
| `arms.rail` | The bar runs on fixed rails (smith machine): it keeps this `z`, and the body stands or lies so that the hands fit. With `arms.lift` the arms follow instead |
| `arms.round`, `arms.thumb` | How thick the thing in the fist is, one number or a list over the movement. `thumb` can also be `knot` or `end`: the fists follow the way the rope hangs |
| `arms.slant` | How far a handle may lie across the fist, degrees; 22 if missing, 0 closes the fist straight round it |
| `arms.cupped` | 0 to 1: the fingers lie along the end of a thick bar and both hands clasp it (landmine). The second hand has to reach the bar too, `apart` in `tools/check.mjs` measures it |
| `arms.fingers` | the way the hand points when a bar lies on the front of the shoulders and only the bent fingers hook round it (front squat). `arms.slant` 40 goes with it, the wrist bends as far back as the elbow is high |
| `arms.hook`, `arms.rack` | for lifts that end on the shoulders (clean): a list from 0, the fist holds the bar, to 1, the bar lies on the shoulders and only the fingers hook round it. `rack` is the place on the chest the bar goes to meanwhile. Needs `arms.fingers` |
| `arms.fit` `reach` | the hands stay on the bar, and only where the arms are too short the body is drawn to it (bar muscle-up). `bend` is the elbow bend that counts as straight |
| `quick` | `true` for an exercise with `keys` that has a very fast part: poses every 1/30 s instead of 1/15, smoothed over their neighbours so that the forces don't jump |
| `props` `rings` | The fist fits itself to the ring (`ROUND_A_RING` in `src/solver.js`): a ring rises 1 to 1.5 cm at the edges of the fist, towards the strap. `tests/fist.test.mjs` measures it |
| `props` `levers` | `via` `none`: the arm runs from the end of the handle straight to its pivot. Use it wherever the machine is built so; `out` needs a bracket beside the fist. The path of the hand has to be a circle round the pivot |
| `props` `ball` | The ball lies between both palms, so the hands stand exactly opposite each other; `r` is for the taller body and shrinks with the smaller one. Hands: `flat`, `palm`, `curl` and `follow` 1 (russian twist) |
| `props` `skiprope`, `backband` | A rope that swings round the body once a jump (`r`: how far it hangs below the hands) and a band round the back to both hands |
| `arms.tip`, `props` `kettlebell` `more` | How far a kettlebell has turned about its handle, degrees: 0 hangs under the fist, about 120 lies on the back of the forearm (clean, snatch, get-up). A list turns it on the way. `more` moves the bell that much further from the fist |
| `props` `kettlebell` `horns` | `true`: held upside down between two fists by the sides of the handle (halo) |
| `props` `ball` `over`, `wall` `top` | The ball lies that much above the line between the hands, for palms at its sides and under it (wall ball). `top` is the height of the wall, 2.2 m if missing |
| `keyed` `ball` in `data/tempo.json` | A ball that leaves the hands in an exercise with `keys`: `from` and `to` are the seconds of release and catch. With `wall` (its `z`) it flies to the wall and back as gravity wants, without it is slammed on the floor and hops a little |
| `roll` with `keys` | Lists in `roll` are smoothed like all the others (get-up: the hips turn while kneeling) |
| `legs.footTurn` | Foot of a free leg turned against the shin, degrees, plus is toes out. −18 if missing (the body file's foot points 28° out of the line of the thigh, in adults it is about 10°), 0 on the knees. `toeOut` does nothing on a free leg |
| `arms.curl`, `arms.follow` | Open hands hollowed round something big (degrees), and how much they and the dumbbell lean with the chest (0 to 1): the goblet grip. `over` of the dumbbell: how high its upper plate lies above the palms |
| `arms.along` | The bar slides along the front of the legs, this far from the hip, knee and ankle joints |
| `arms.along.path` | Instead of a fixed distance: how far in front of the ankle the bar is, evenly spaced over the repetition |
| `side`, `arms.other` | One-arm exercise: `side` is the arm that works (`r`), `other` says what the left arm does. Only that side is coloured |
| `cable` | Pulley position, `to` bar or rope, and rope length |
| `loadOther` | Effort of the left side, where it differs |
| `props` | Equipment to draw. It is placed from the solved pose. Kinds and their fields: `src/props.js`, each with a word on what it is. `station` makes loose pieces one machine: a weight stack `z` behind or in front of the body, `beams` that join it to the rest, and `by` and `about` (a joint, or a fixed place) that say what has to turn for the plates to rise, `gain` metres for each radian |
| `view`, `phases`, `cues`, `show`, `note` | Camera, texts, and which angles to show |
| `variants`, `variant` | Named sets of numbers that replace the ones above, and the default one. `variantTitle` is the heading above their buttons |
| `negatives`, `keys` | Lowering only, with help on the way up: a movement of its own, see [Negatives](#negatives-lowering-only). An exercise can have `keys` itself (landmine throw), then `t` is the share of the time as well |
| `retired` | On a version: no longer offered, kept so that older workouts still find it |

Example: a half squat is the back squat with `"legs": { "knee": [4, 90] }` and its own `load`.

**Add an exercise:** copy the closest one, change the numbers, give it a kind in `data/tempo.json`, add rows for it to `data/references.json`, run the four commands, then look at it from two sides at several points of the rep.

## Timing: `data/timing.json`
With one cosine there and back a jump would float, and the way up would be the way down in reverse.

`data/exercises.json` says which poses a movement goes through. `data/tempo.json` says how it is paced, and `node tools/timing.mjs` works that out for every exercise and version (20 seconds; `node tools/timing.mjs back-squat,dip` only these) and writes `data/timing.json`. The app only reads the result: `player.play(ex, u)`, where `u` runs from 0 to 1 over one repetition, and `player.length(ex)` for its seconds. `player.show(ex, t)` stays for still pictures.

| Part | How |
|---|---|
| Speed | Set for what is heavy, not for one joint: the mean speed of all body parts and the weight, by their mass. Lowering builds up slowly and brakes late, lifting starts briskly and slows where the lift is hardest, with a short hold at the turning point and a rest before the next one |
| Jumps | On the floor the centre of mass follows a push that ends at take-off speed. In the air it falls with 9.81 m/s², whatever arms and legs do. The landing brakes it over the bend of the knees. The time in the air follows from the height. Arms swing at their own pace |
| Balance | The point where the floor pushes back stays within 3 cm of the middle of the foot, or of the ball when the heel is up. If it would not, the body leans about the ankles, up to 3°, or 5° against a cable. Where only the arms work (knees and hips change by less than 4°, 97 movements) it keeps one steady lean instead of rocking, and the push may travel up to 6.5 cm under the foot. A hanging body keeps its weight under the bar |
| Cleans | Kind `clean`: the floor pushes with 1.6 to 3 times the weight of body and bar in the pull and with next to nothing while the lifter drops under the flying bar. In that moment the balance is judged by the push times its distance from the middle of the foot, not by the distance alone |
| Jump rope | One turn of the rope a jump, about 140 a minute and 3 cm high; it passes under the feet in the middle of the flight |
| Throws | The ball or bar leaves the hand and flies. The landmine turns about its foot: it leaves the hand at 1.9 m/s, rises 19 cm and comes back at the same speed into a hand that gives way |
| Sides in turn | `alternate` in `tempo.json`: the second half shows the other side. For one version only: `"versions": { "alternating": { "alternate": true } }` |
| Steps | `steps` in `tempo.json`: the feet go one after the other at an even pace (hamstring walkout) |
| Small life | Breathing (0.9° of the spine, 2° of the shoulder blades) and a sway of a few millimetres when standing |
| Sides | Bird dog, dead bug, mountain climber and jump lunge change sides. Up to .3 s before and after the change one side's pose flows into the other's (`x.change`), so no arm or leg jumps |
| Open hands | A hand opens just before the weight leaves it and closes when it is back (`x.loosen`) |

| Differences | From the second repetition on, each one goes up to 5% less far (`vary` in `timing.json`) and turns a little earlier or later. Not where the end is a touch (`touch` in `tempo.json`), a hold, a jump or a throw. Give `player.play` the running total, 0 to 1 is the first repetition, 1 to 2 the second |

**Measured, and used for the numbers**

| What | Source |
|---|---|
| Squat, the way up at 3 repetitions maximum: fast, slow (0.11 m/s), fast (0.82 m/s) | [Larsen 2021](https://pmc.ncbi.nlm.nih.gov/articles/PMC8217455) |
| Shoulder press at one repetition maximum: slowest at 46% of the way | [PMC8139344](https://pmc.ncbi.nlm.nih.gov/articles/PMC8139344) |
| Bench press at 80%: 1.17 s down, 0.95 s up | [PMC7353637](https://pmc.ncbi.nlm.nih.gov/articles/PMC7353637) |
| Curls, rows, presses, pulldowns, extensions: 3.4 to 4.5 s for a repetition, 1.7 to 2.4 s each way | [arXiv 2510.20012](https://arxiv.org/abs/2510.20012) |
| Dumbbell squat with a light weight: 1.37 s down, 0.96 s up, and the shape of its speed | [Zenodo 23979972](https://zenodo.org/records/23979972) |
| Squat without weight, side raise, reverse fly, front and side lunge, one-leg deadlift: seconds out, held, back and between repetitions; middle one of 10 people | [Zenodo 6527283](https://zenodo.org/records/6527283), table below |
| Leg extension at a pace of one's own; pull-up, the way up done fast 1.0 s | [PMC7061915](https://pmc.ncbi.nlm.nih.gov/articles/PMC7061915), [PeerJ 15886](https://peerj.com/articles/15886) |
| Jump with a dip: braking, push of 0.26 to 0.30 s, landing 0.23 to 0.41 s | [PMC10464753](https://pmc.ncbi.nlm.nih.gov/articles/PMC10464753), [PMC10170540](https://pmc.ncbi.nlm.nih.gov/articles/PMC10170540) |
| Landing: knees 19 to 28° at touchdown, 69 to 96° at the lowest | [PMC9453686](https://pmc.ncbi.nlm.nih.gov/articles/PMC9453686) |
| Drop jump: 0.20 to 0.22 s on the floor when stiff, over 0.3 s with bent knees | [PMC11235879](https://pmc.ncbi.nlm.nih.gov/articles/PMC11235879) |
| Mass of the body parts | de Leva 1996 |
| Quiet standing sways about a third of a time a second | [PMC4393163](https://pmc.ncbi.nlm.nih.gov/articles/PMC4393163) |

**Compared with people.** The published recordings of ten people (joint places from a marker system) and our own joints went through the same evaluation: when is 5% and 95% of the way passed. Seconds, people / ours:

| Exercise | Out | Held | Back | Between |
|---|---|---|---|---|
| Squat without weight | 0.92 / 0.93 | 0.24 / 0.23 | 0.78 / 0.77 | 0.94 / 0.97 |
| Side raise | 0.82 / 0.83 | 0.38 / 0.37 | 0.96 / 0.97 | 0.71 / 0.70 |
| Reverse fly | 0.59 / 0.60 | 0.92 / 0.93 | 0.74 / 0.73 | 0.37 / 0.37 |
| One-leg deadlift | 1.33 / 1.33 | 0.56 / 0.57 | 1.41 / 1.40 | 0.63 / 0.83 |
| Front lunge | 0.92 / 0.93 | 0.36 / 0.40 | 0.74 / 0.73 | 0.82 / 1.07 |
| Side lunge | 0.94 / 0.97 | 0.30 / 0.40 | 0.84 / 0.87 | 0.84 / 0.83 |
| Jumping jack | 0.42 / 0.47 | 0.12 / 0.27 | 0.43 / 0.42 | 0.16 / 0.22 |

They moved without a load or with a light one. Other arm raises and lunges take their pace from these, which is our choice.

**Ours, by judgement:** the pace of every exercise not in the table (taken from the nearest one), hold and rest times, jump heights, the weights used for balance (for example 80 kg on the bar in a squat, 24 kg in dumbbells), a body of 80 kg, how far it may lean, breathing, and how much earlier the arms swing. We filmed nobody ourselves.

`track` of one exercise: `hz` frames a second, `t` place on the path (1/10000), `marks` where the four phases start, `sway` lean (1/100°), `arms` own place of the arms, `up`, `on` feet off their place (1/10000 m), `air` frames in flight, `toss`, `out` flight of a thrown weight, `mirror` the second half shows the other side, `cut` the end does not lead into the start.

## A back that gives, and an early lean
The trunk is not one stiff piece from hips to shoulders, and trunk and shins do not lean in step with the knees.

| What | Measured | Ours |
|---|---|---|
| Deadlift, back at the floor against standing | lower back 21.7 ± 6.4° rounder, 24 lifters at 70% ([PMC9528690](https://pmc.ncbi.nlm.nih.gov/articles/PMC9528690)) | 22° for the whole back |
| Back squat, lower back on the way down | 18.4 ± 4.7°, 18 lifters at 70% ([PMC11368446](https://pmc.ncbi.nlm.nih.gov/articles/PMC11368446)) | 16° |
| Squat without weight, ribs against pelvis | 24.9 ± 7.3°, 10 people ([Zenodo 6527283](https://zenodo.org/records/6527283)) | 20° |
| Jumping jack, knees at the lowest point of the landing | 61 ± 7°, the same 10 people | 57°, was 29° |

- The other 45 exercises with `trunk.curl` have a value of ours between 5 and 22°, taken from the nearest measured one.
- `LEAN`, `SHIN` and `CURL` in `src/exercises.js` say how much of the lean, the shin angle and the bend is there at each eighth of the knee bend. They are the middle of the ten people.
- When the arm is raised the shoulder rises too: 3.7 cm at the top of a side raise, was 2.8. The recordings show 4.4 cm at that height, but on the skin, which slides, so we stay a little below.
- Not done: weights and cables do not lag or swing on their own.

## Negatives: lowering only
`pick(D, id, 'negatives')` gives the movement of a set marked "Negatives", for the eight exercises that have a `negatives` block: pull-up, chin-up, dip, push-up, inverted row (Australian pull-up), ring row, Nordic curl, pistol squat to a bench. It is not one of the `variants`, because it is a mark on a set and not another exercise. For the others it throws an error, so ask for `negatives` in the exercise first. Muscle values are those of the ordinary exercise.

- The way up is not the way down in reverse, so `keys` holds the seconds of the key poses, and every list of that length has one value for each of them. `src/exercises.js` draws a smooth curve through them that never goes beyond a key pose, so a standing foot stays put.
- `data/tempo.json`, `negatives`: `marks` are the seconds at which lowering, the bottom, the way up and the rest begin; `bottom` is the lowest moment, used by the audit.
- `t` of `player.show(ex, t)` is the share of the time here, not of the way.

| Exercise | The way up | Down, s | Whole, s | Where from |
|---|---|---|---|---|
| Pull-up | Feet on a box of 42 cm, small jump | 5.0 | 8.1 | [Healthline](https://www.healthline.com/health/negative-pull-ups), [Muscle & Strength](https://www.muscleandstrength.com/exercises/eccentric-only-pull-up) |
| Chin-up | The same | 5.0 | 8.1 | The same |
| Dip | Feet on the floor, small hop; bars 20 cm lower than for the ordinary dip | 5.0 | 8.1 | [Caliverse](https://caliverse.app/exercises/parallel-bar-dip-negative-130) |
| Push-up | Knees down, push up on the knees, straighten the legs | 5.3 | 8.7 | [MasterClass](https://www.masterclass.com/articles/negative-push-up-guide) |
| Inverted row, ring row | Feet in one by one, up with bent knees, feet out one by one | 5.0 | 9.4 | [Bodytree](https://bodytree.app/exercises/ring-rows): help yourself to the top, about five seconds down; [BarBend](https://barbend.com/inverted-row-guide/): bent knees, flat feet. **Putting the two together is ours** |
| Nordic curl | Caught with both hands, push off the floor | 5.4 | 8.7 | [Human Kinetics](https://us.humankinetics.com/blogs/excerpt/nordic-hamstring-curl) |
| Pistol squat | Sit on a bench of 45 cm, other foot down, up on both legs | 4.4 | 9.0 | [The Prehab Guys](https://theprehabguys.com/how-to-do-your-first-pistol-squat) |

Ours, by judgement: all angles of the way up, heights of box, bars and bench, and the seconds apart from "about five down". Nobody was measured. The tests check the seconds, that the feet stay on the box and never inside it, and that no limb is thrown about.

## Muscle data: `data/muscles.json`
27 groups. The side hip (`hip_abductors`) holds the gluteus medius and minimus and the tensor fasciae latae, and `glutes` only the gluteus maximus. `from` names groups of the body model, `only` narrows them to single muscles, `cover` adds tendon sheets that take the group's colour in the wireframe. The colouring takes any `{ group: 0..1 }`, so the same code shows effort in an exercise and sets over a week.

`helpers` are single small muscles that move with a group without being part of it. The only one is the anconeus at the elbow. It counts with the triceps, but has its own name and line, and takes `share` (0.4) of the colour where the colour means work (`soften()` in `src/muscles.js`). It gives at most about 15% of the force that straightens the elbow ([PMC5331076](https://pmc.ncbi.nlm.nih.gov/articles/PMC5331076/)); 0.4 is our choice, so that it stays visible as working and is clearly weaker.

## Body map: `data/sample-log.json`
The colour measures hard sets. Each set scores 0 to 1 by how close to failure it was; helping muscles get half. The formula is `src/effort.js`. The app uses the same.

| Field | Meaning |
|---|---|
| `workouts` | Exercises with their sets: `[kg, reps]`, or `[kg, reps, how many more were possible]` on the last set |
| `weeks` | 52 weeks, newest first, each a list of `[workout, day]` |
| `loads` | Effort per muscle for exercises that are not in `exercises.json` yet |

`src/log.js` works through the workouts from oldest to newest, so earlier sets of the last 90 days help to judge the later ones.

| Period | Colour | Full colour |
|---|---|---|
| Workout | √(hard sets / 11) | 11 |
| Week | √(hard sets / 15) | 15 |
| Month, year | Colour of each week, then the average | 15 every week |

Example from the sample: chest has 5.7 hard sets this week, √(5.7 / 15) = 62%. The log is made up.

## Baked motion: `motion/<body>/<exercise>[.<variant>].json`
One whole repetition at even times, 15 frames a second for lifts and 30 for jumps (`framesPerSecond`). Play from start to end and begin again; with `cut` the end does not lead into the start.

| Field | Meaning |
|---|---|
| `rotations` | Per joint, quaternions x, y, z, w relative to the parent joint. One entry if it stays still; joints left out stay at rest |
| `rootTranslation` | Shift of the pelvis per frame |
| `equipment` | Per frame: tubes (two ends, radius) and boxes (centre, size, rotation), with a material name `m` |
| `load`, `side` | Copied from the exercise; `side` is `both` or `r` |

## Body file: `assets/body-<name>.bin`
`GYMB`, then the header length (uint32), a JSON header (joints, limits, muscles, credit), then the points and triangles. The exact layout is at the top of `tools/pack-model.mjs`. Each body has 118 joints and 270 structures, in a full model (207,020 triangles: 136,328 muscle + 53,252 bone + 13,824 connective + 3,616 shell) and a light one (about 39,000). A part with more than 65,535 points has 32-bit corner numbers. `mixes` in the header are 138 more joints, each mixed from several others; a point that follows joint 118 or higher follows a mix.

To rebuild one, unzip the [release](https://github.com/robin38n/human-muscle-rig/releases/tag/v1.2.0) and run `node tools/pack-model.mjs <folder> <male|female>`, then `node tools/mend.mjs`, which closes two holes at the top of the abs and one in each rhomboid, `node tools/bends.mjs`, which evens out the elbow and the armpit, `node tools/even.mjs`, which lets the trapezius follow mixed joints, `node tools/cover.mjs`, which draws the broad back muscle over the corner of the shoulder blade, `node tools/settle.mjs`, which settles the rear shoulder, the serratus and the side of the hip, `node tools/tuck.mjs`, which keeps the side of the belly under the broad back muscle, `node tools/seam.mjs`, which joins left and right over the spine, and `npm run fibres`.

## Where things came from

| Part | Source | Licence | Share and sell? |
|---|---|---|---|
| Both bodies and skeletons | [human-muscle-rig 1.2.0](https://github.com/robin38n/human-muscle-rig), adapted from [BodyParts3D](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/desc.html) | CC BY 4.0 | Yes, with credit |
| Pace and some angles, evaluated from published recordings | [Zenodo 6527283](https://zenodo.org/records/6527283), [Zenodo 23979972](https://zenodo.org/records/23979972) | CC BY 4.0 | Yes, with credit |
| Code, movements, colours, equipment, sample log | Made for Svalo | AGPL-3.0-only | Yes, under the same licence |

The credit text is in [NOTICE.md](NOTICE.md) and on the page. The BodyParts3D address inside the author's text (also in `licenses/` and in the body files) is dead, so the working links stand beside it. Nothing in this folder forbids commercial use.

## Clipping: `tools/clip.mjs`
Clipping is found here, not by the person who looks at the movement. `node tools/clip.mjs [ids]`, part of `npm test`.

- It looks at up to 24 moments of the whole repetition of every exercise, version, negative and help, on both bodies: skin against equipment, body part against body part, equipment against equipment and the floor. It also finds equipment that floats and stands that move.
- The shoulder and the triceps always touch the back, so the check of body parts leaves them out. `src/neighbours.js` looks at these muscles alone, at every fourth moment, and takes off how deep they are at rest: "rear shoulder in back" and "triceps in back" in `data/contact.json`.
- The check of one movement is `measure()` in `src/clip.js`; the tool only goes through the library. It needs no Node, so a page can run it too (`tests/shared.test.mjs` watches over that).
- Limits in `data/contact.json`: 8 mm into something, 3 mm of a stand moving, 12 mm of floating. Contacts that belong to an exercise (a thigh on a bench, a hand round a bar) are listed there one by one with a depth and a reason. `--all` prints them too, `WHERE=1` prints the place.
- Also: a forearm or foot that floats over its pad, a hand that goes through the other hand (8 mm), a body lying above or in its mat, and a machine arm, frame or pad that changes its length (6 mm). The last one found 21 machines whose arms grew by up to 59 cm because they were drawn from the hinge to the hand. Now a machine's arm is stiff and the hand goes along its arc: `levers` in `src/props.js`, with `via` for the shape of the arm.
- A weight that starts on the floor has to touch it. `tests/floor.test.mjs` looks at the twelve deadlifts that start there.
- No fault is left in the library. What stays is only what `data/contact.json` allows.
- Jumps are looked at at every moment, and so is everything with `--every`. Do that for each exercise you change (all of them take about 15 minutes on 4 cores). It finds short faults that the 24 moments miss.
- It does not see a fault that is shallower than the limits.

## Where the movements come from
We recorded nobody. Pace, the bend of the back and the landing of the jumping jack are set by published recordings of other people, see [Timing](#timing-datatimingjson). The joint angles are typed into `data/exercises.json`, and the solver works out the rest so that hands stay on the handle, feet stay on the floor and joints stay in range. They are compared with published technique. Every source in `data/references.json` has an address, and `pages` there gives the page of each exercise in the Open Exercises Dataset; a test checks it.

## Looks
**Equipment:** big things (plates, benches, frames, pads) look like smoked glass with light edges, so that they hide no muscle. Bars, handles, ropes, bands and cables are solid (`SOLID` in `src/renderer.js`), because a see-through bar behind a see-through plate could vanish. Solid things are drawn first, then the body, then the glass from far to near. Lines on the far side of a thing are faint. Weight plates are plain round disks. Options has a switch back to solid. A new material is one line in `MATERIAL` in `src/renderer.js`: red, green, blue, shine 0 to 9, and optionally how solid it is. Dumbbells and plates held in the hands (`weight`) are thicker glass with light edges, because they could hardly be seen in front of the body; plates on a bar or a machine stay thin. A kettlebell is thicker glass with rings and lines on it (`bell`, and `shape` for its round form), light on a dark page and dark on a light one.

**Muscle styles**, chosen on the page, with a button that shows four side by side:

**Fibers and tendons is the default**. The numbers 1, 2 and 3 are not used again, a saved one becomes 5. `Compare four` shows all that are left.

| Style | Number | What it shows |
|---|---|---|
| **Fibers and tendons** | 5 | Fine strands that bend with the muscle, pale tendons at the ends. Default |
| Drawn lines | 4 | Dark strokes, thinner and more of them the closer one looks |
| Comic | 6 | Three flat steps of light, ink strokes along the fibres, black lines between muscles, outline round the body. Keeps the dark background |
| Smooth | 0 | No fibres, lightest to draw |

**Comic outlines**, under the muscle styles when Comic is on. In Comic, bars and ropes get the same flat light and outline:

| Outline | On dark | On a light page | Verdict |
|---|---|---|---|
| Black and white | White edge outside a black one, stands out most | The white edge turns dark | **Best, used** |
| White | Thin and white | Turns dark | Calmer, good at small size |
| Black | Disappears into the background | Good | Only for a light page |

**Light:** a soft key light beside the camera, a lamp overhead that casts shadows on the body and the floor, a cool light from behind on the edges. Steel, skin and muscles mirror a studio with a wide and a narrow lamp (`STUDIO` in `src/shaders.js`). The figure is faintly mirrored in the floor near the feet; that goes first when the graphics card cannot keep up.

**Bending joints** are blended as pairs of quaternions (`joints` and `blend` in `src/model.js`), not as matrices, so a bent joint keeps its thickness: at the top of a curl the thinnest place at the elbow went from 86% of its resting size to 99.7%, at the bottom of a squat the knee from 82% to 98%. Away from joints nothing changes. Tests and tools bend the body with the same code.

**Elbow and armpit.** In the source model each forearm muscle follows the bend at its own rate, so in a deep bend neighbours tore apart, crumpled, and bone showed in the crook. `tools/bends.mjs` makes the share of the bend depend on the place alone: it grows evenly round the hinge from the upper arm to the forearm, so nothing can fold over itself. Behind the hinge the old shares stay, they keep the tip covered. With a raised arm the rear shoulder sank into the back; its points now follow the arm a little more or less, found by trying in 48 poses out of all movements. Points and triangles are the same, so drawing costs the same.

The numbers are from release 1.1.0 except where they say otherwise.

| | Before | After |
|---|---|---|
| Elbow at 120 degrees, surface folded over itself, male and female (same in 1.1.0 and 1.2.0) | 3.1 and 2.8 % | 0.8 and 0.9 % |
| Volume of the arm muscles at 140 degrees, male | 98.0 % | 100.7 % |
| Rear shoulder in the back, mean of 557 movements, male and female | 3.6 and 2.1 mm | 2.9 and 1.8 mm |
| Movements where it is deeper than 8 mm, male | 74 | 21 |
| Rear shoulder in the back, back squat, male (1.2.0) | 14 mm | 10 mm |

**Shoulder girdle.** Since release 1.2.0 the collarbone and the shoulder blade have joints of their own and stay together, so our repair of the collarbone is gone. What is left alone too is the triceps: it has its own joints near the armpit now, and changing its shares tore it into spikes with raised arms. The clipping check does not see that, only pictures do.

**Trapezius.** Round the shoulder blade more than four joints pull at the muscle, but a point can follow only four. Neighbours then follow different ones: on a smooth muscle it hardly shows, but the fibres ran in waves and ribs came through with raised arms. `tools/even.mjs` mixes joints beforehand at 138 places on the muscle, and every point follows four of those mixes. They are worked out once a picture in `joints()` of `src/model.js`; the graphics card has no more to do. The unevenness between neighbours in a hang went from 1.48 to 0.73 on the female body (`tests/even.test.mjs`).

**Gap beside the shoulder blade** (2026-12-27). The latissimus ended right at the edge of the trapezius, so a hole with a rib in it opened as soon as the blade moved. `tools/cover.mjs` draws its upper edge up to 3 cm further up, over the corner of the blade and under the trapezius, as on a real back, and lets the covered points follow what the trapezius follows. `tests/cover.test.mjs` counts the ribs that still show, seen from behind:

| Bare ribs, cm², male and female | Before | After |
|---|---|---|
| Every shrug, top (the blade lifts by 24 degrees) | 9.4 and 7.1 | 2.7 and 2.2, a dark sliver |
| Lateral raise, top | 4.0 and 2.4 | 0.2 and 0.0 |
| Dead hang | 3.8 and 2.6 | 1.5 and 1.6 |

Tried and left out: drawing the edge up by 3.7 or 4.2 cm instead of 2.6, which leaves 1.6 in a shrug, but bone and torn corners show in a hang; letting the edge follow the blade alone tore the muscle in a hang; moving the edge without letting it follow the trapezius made it come through with raised arms.

**Side of the belly under the broad back muscle** (seen in the kneeling rope crunch). In a deep bend the obliques, and the inner face of the latissimus itself, came out through its thin lower strip, which looked as if the back muscle had holes. The layers followed the joints of the spine at different rates. `tools/tuck.mjs` lets everything under that strip follow what the outer face right above it follows (up to 8 cm above its lower end, fading out by 13 cm, because further up it follows the arm). It also bends the lowest ribs inwards by up to 7 mm where they stood out of the obliques as white flecks. Run it last, after `tools/settle.mjs`, then `npm run fibres`. `tests/fist.test.mjs` measures it. A first repair pushed the points inwards instead: it left small holes and threw a corner out of the woman's back, which no measurement noticed, so look at both bodies from both sides. Higher than 13 cm opened a slit beside the serratus.

**Down the spine** (31 December 2026). The left and right trapezius, and the sheet over the lower back, ended 1 to 2 mm beside the middle in the source model. The gap showed dark with white flecks of the vertebrae, like a zip. `tools/seam.mjs` moves the edges to the middle; run it after `tools/tuck.mjs` when a body is rebuilt.

**Deep parts are drawn a little further away** (31 December 2026). In far bent poses a deep muscle or a bone came through the thin muscle over it by a few millimetres, and because deep places are dark it looked like a hole: teres major in the seated barbell twist, rhomboids in the reverse plank, the chest with raised arms. `sunk` in `src/model.js` says how much further each point is drawn: up to 10 mm where the body's own shade (`sb.x`) is below 0.8, bones 10 mm more, the skin of hands and feet not at all, and only in the Muscles look (elsewhere a bar would cover the finger bones that hold it). Only the depth changes, nothing moves on the screen, and nothing is slower. `tools/surface.mjs` and `tools/holes.mjs` count the same way, so after a change of these numbers run `npm run fibres`. Measured with `tools/holes.mjs` in 140 poses that differ, both bodies: spots over 1 cm² fell from 84 to 8, not counting the bent knee, hands and feet, where what shows belongs there. More than 10 mm made ribs and shoulder blade come through instead. Left: a spot of 1.3 cm² at the shoulder blade in the reverse plank, seen from below. `tests/holes.test.mjs` watches the six worst poses.

**Fists.** The fingers were fitted to one bar and the little finger went through most of them by up to a centimetre. The tables STRAIGHT, SLANTED and BACKWARD in `src/solver.js` hold a fitted fist for each thickness and slant; `tests/fist.test.mjs` allows 8.5 mm, the softness of a finger.

**Four faults somebody marked.** `tools/settle.mjs` and `tools/mend.mjs`; `tests/settle.test.mjs` measures the first three, small pictures in `tests/pictures.json` show all four.

| Mark | Cause | Repair | Before | After |
|---|---|---|---|---|
| Cuban press: a corner sticks out of the shoulder | With the elbows raised, neighbouring points of the rear head followed the arm at very different rates, so its lower edge swung on top | Each point of the rear and the side head follows the arm by as much as stretches the muscle least, over 40 poses taken from all movements; no point may go deeper into the back than it did (with a bar behind the neck 8 mm now, 10 before) | Edges stretched 2.0 to 2.1 times (the worst twentieth) | below 1.75 |
| Shrug: two tips above the collarbone | The front tips of the serratus followed the blade, not the ribs they are fixed to | They follow the nearest rib, with 15% of the blade left | 33 and 36 mm off the ribs | below 12 mm |
| Sit-up: bone at the hip | The gluteus maximus ended behind the hip bone. It really goes on into the iliotibial tract, which we leave out | Its front edge is drawn up to 6 cm forward along that sheet and follows what the sheet follows. The back half stays where it was (`STAYS`), otherwise the tailbone shows between the buttocks | 14 to 22 cm² of bone from the side in a sit-up, a seated press and a squat | 2 cm² at most |
| Band reverse fly: odd window in the back | The rhomboids, stretched round the chest, cut up to 2 cm into the ribs, and had a tunnel and a notch at the lower edge | In a window the ribs are drawn 3 cm further away (`RIBS` in `src/hidden.js`), beside it as always; tunnel and notch closed; the latissimus over their lower end turns to glass too, but only once the trapezius is open (`also` in the body's patches, `hidden()` in `src/muscles.js`) | Torn, with grey ribs in it | One whole muscle |

Two traps: the inner and the outer face of a muscle must move together, or one pokes through the other and the fibre lines jump (`EVEN`). And a stronger change (`MOST` .35 instead of .15) brought the mean of the shoulder down to 2.1 mm, but opened a gap with bone in the back squat, so look at `back-squat` from behind after every change.

Tried and left out: **correctives**, small pushes along the surface that depend on the pose. At the elbow they gave the thinned muscles their volume back, but it can hardly be seen; at the armpit they took the last 2 mm in one pose. They would cost 4 bytes a point, about 375 KB, and a place in every tool that bends the body. Letting the back muscles move too opened holes beside the shoulder blade.

**The latissimus** is drawn as muscle up to its end, not as pale tendon: release 1.2.0 lets more light into the armpit, and the edge shone white in presses. For the same reason it gets a third of the edge light only.

**Rib cartilage** is left out of Muscles: its ends stuck out under the chest like two small fangs. The holes it left in the abs are closed by `tools/mend.mjs`. Skeleton shows the cartilage.

**Strands:** `tools/fibres.mjs` works the directions out from the body file. `tools/strands.mjs` turns them into two numbers for each point, how far across and how far along the fibres it lies, by least squares over each whole muscle. The shader makes strands from these numbers in seven sizes, each half as wide as the one before, from 7 mm down to 0.1 mm, and shows only those that are at least a dot wide. So they stay sharp at any zoom and need no picture in memory (a painted one took 4096 x 4096 x 4 bytes x 4/3 = 89 MB). The feather angles are rounded textbook anatomy for drawing, not measured data. The three bands across the abs are drawn in every style but Smooth. Wireframe shows no fibres.

**Sharper up close.** What looked coarse was not a picture with too few dots, there is none. Three things were wrong, so loading a bigger picture would not have helped:

| What looked coarse | Why | Now |
|---|---|---|
| Fibres in zigzags, smeared places beside crowded ones, worst on the outer thigh | The least squares had only the corners of the triangles to work with, so a line could bend only along their edges | `strands.mjs` cuts every triangle into four for the calculation and asks neighbours to agree on the direction (`BEND`). Middle kink between two triangles 5.9 to 3.9 degrees on seven big muscles |
| Strand size changed with the muscle | Sizes counted in the place across, which runs faster where fibres come together | Sizes count in real length: `slopes` in `src/model.js` gives every point the speed and direction |
| Corners in outlines, blocks of 2 x 2 dots in the light | Triangles about 6 mm wide; the slope of a strand was measured between dots | `src/finer.js` makes four triangles of each on the device; the slope is worked out exactly |

`src/finer.js` starts when less than 1.5 m of height is in view, works 6 ms at a time between pictures (sorting and sending to the card too), and its surface is drawn below 1 m, only for muscles that may be in the picture. Nothing is downloaded. It is a second copy of the points on the graphics card, about 9 MB. `renderer.onfiner` is called when it is ready, so that a still picture can be drawn again. If the graphics card cannot keep up at the lowest sharpness, the finer surface goes first and then the shadows; `renderer.finest = false` turns it off. A picture with fewer than 350 page pixels to a metre keeps the coarse surface, where nobody could see a difference: exercise animations begin at about 215, so opening one prepares nothing.

**Closest view:** 25 cm of height (`CLOSEST` in `src/renderer.js`), about 8 times closer than the whole body (1.92 / 0.25 = 7.7). Closer than that only triangles would be seen.

**Side of the hip and outer thigh:** the model darkens what lies under the tendon sheet that we leave out (iliotibial tract), so half of the hip muscle looked like a dark hole. Those muscles have a lower limit for that darkening (kind 4 in `src/model.js`), and `tools/strands.mjs` counts them as open.

**Lower back:** the strong sheet there (thoracolumbar fascia) covers the back muscles and was a plain smooth patch. It now shows the two columns of muscle under it, drawn from the place on the body alone (kind 10 in `src/model.js`, `BODY_VS`), in every style.

**Hands and feet** have skin in Muscles, taken from the light body, because bare tendons over bones looked broken. Skeleton shows clean bones with a faint outline.

**Muscles that lie on top of others** always show their own colour. A muscle under another one, such as the rhomboids under the trapezius, is seen through it when it works harder than that one, and always when it is selected. That is so in 316 of the 575 exercises. Not taken: whenever the hidden one works at all, only from 30% of full work (227 exercises), and also when both work the same (326). Before that its colour lay as a hard patch on the resting muscle on top, which looked like a fault.

| `renderer.deep` | What one sees |
|---|---|
| `window` (usual, and always for a selected muscle) | The muscle on top turns to glass only round the hidden one |
| `whole` | All of the muscle on top is glass |
| `stripes` | It stays solid, with an outline and stripes in the colour of the hidden one |

- Which muscle hides which comes from `patches` in the body file. `hidden()` in `src/muscles.js` holds the rule, `src/hidden.js` the drawing. Nothing was added to the bodies or the movements.
- `paint(…, { work: false })` is for colours that don't mean work, such as levels: a hidden muscle then shows only where the one on top has no colour.
- The window needs to know where hidden muscles are: they are drawn alone into a small picture (a quarter of the size each way) and blurred by 1.25 cm. One channel for each spot of the body, so that the back does not open for a muscle in the belly.
- **Whatever is drawn aside comes before the picture itself** (the window's small picture, the outline's mask), and the depth is cleared after it. A phone's graphics chip may forget the depth of the picture when another one is drawn in between: on Android 16 parts of the second body in the picture to share were missing, as jagged dark patches where 1, 2 or 3 of the 4 samples of a dot were left. `tests/pictures.mjs --only forgetful` acts like such a chip.
- The muscles along the spine reach up to the head. As lower back they have a colour only up to the lowest ribs (`low()` in `src/shaders.js`).
- `player.otherAt(x, y, cell)` gives the muscle over or under a tapped one. The page and the app use it for a second tap on the same muscle.
- Time for one picture, drawn by the processor (390 × 520, median of 10, from behind): push-up 200 ms before, 219 with a window (+9%), 221 whole (+10%), 210 stripes (+5%); back squat 211, 248 (+17%), 239 (+13%), 227 (+8%). Only when something hidden shows, otherwise nothing changes. The programs for the window are prepared 1.5 s after the body appears, so that the first tap need not wait. Not measured on a phone.

Muscles, Skeleton and Wireframe. The Skeleton look shows a smooth head instead of the skull; the skull is still in the body file.

The iliotibial tract, a wide tendon sheet on the side of the thigh, is left out of Muscles and Skeleton because it hid the outer thigh muscle and its colour. Over the hip bone the gluteus maximus takes its place (`tools/settle.mjs`). In Wireframe it takes the colour of the quads.

## Known problems
- **Seen on one phone only.** Speed on a phone is unknown; the graphics report tells it. Not tried in Safari. Working out a pose is quick: the back squat, the slowest, takes 0.34 ms per pose (Node on a PC, average of 100 poses).
- **Effort values are our own scale.** A source only supports main muscle, helper or hardly used, see `data/muscle-sources.json`.
- **No coach or physiotherapist has checked the movements.**
- **Left out:** the side-lying inner thigh raise (the upper foot did not stand on the floor), the machine shrug (its levers showed no weight), one-arm incline side raises and flyes, hip hikes and plank rotations (the solver has no fields for them yet). Stretches, walking and running, Olympic lifts, and work with a big ball or a partner are not built.
- One-arm and one-leg exercises show one side only, except the four that change sides, see Timing.
- The way back goes through the same poses as the way out, only at another pace (not in the negatives).
- Machine help is a version `machine` of the pull-up, chin-up and dip. Help from a band is a version `band` of the pull-up, chin-up, scapular pull-up (loop under both feet), dip (loop across the bars, knees in it, [Muscle & Strength](https://www.muscleandstrength.com/exercises/band-assisted-dip)) and push-up (loop from a bar overhead round the hips, [Girls Gone Strong](https://www.girlsgonestrong.com/videos/strength-training/band-assisted-push-up/)). The band is drawn as two round strands; how far it pulls the body up is not worked out. The pogo jump has none.
- Ropes and hanging weights hang straight and do not swing by themselves.
- Timing between exercises is partly judgement, see the end of Timing.
- A pose that no exercise reaches may show a small hole, because hidden triangles are left out. `npm run fibres` fixes it once the exercise is in the data.
- Muscles swell by a drawing rule, not a simulation.
- The head has no face.
- The female body differs in proportions (11% narrower shoulders, same hip width, 7% shorter), but its muscles are the male ones reshaped by the author of the model.
- In the face pull the rope passes in front of the face at the end.
- Equipment is simplified and is not modelled on real machines.
