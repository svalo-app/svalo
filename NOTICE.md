# Whose work is in here

Svalo's own code, movements and drawings: © 2026 Maroš Macko, AGPL-3.0-only, see [LICENSE](LICENSE).

These parts come from others. Keep their credits when you share Svalo or something made from it. The app shows them under You, Credits.

| Part | Where | By | Licence | Changed |
|---|---|---|---|---|
| Body model, male and female | `body-viewer/assets/` | [human-muscle-rig 1.2.0](https://github.com/robin38n/human-muscle-rig) © 2026 Robin Neubauer, adapted from [BodyParts3D](https://doi.org/10.18908/lsdba.nbdc00837-000) © The Database Center for Life Science | [CC BY 4.0](body-viewer/licenses/CC-BY-4.0.txt) | Repacked, see [body-viewer/NOTICE.md](body-viewer/NOTICE.md) |
| Pace and some angles of movements | `body-viewer/data/` | [Reimer et al.](https://doi.org/10.5281/zenodo.6527283) and [Michaud](https://doi.org/10.5281/zenodo.23979972) | [CC BY 4.0](body-viewer/licenses/CC-BY-4.0.txt) | Evaluated, averaged and rounded. No recording is included |
| Steps of exercises in English, lists of muscles | `app/src/exercises/howto.json`, `body-viewer/data/muscle-sources.json` | [Open Exercises Dataset](https://github.com/laurentwu/open-exercises-dataset) © Laurent Wu | [CC BY 4.0](body-viewer/licenses/CC-BY-4.0.txt) | Shortened, changed for some versions, translated into Czech (`app/src/exercises/steps/cs.json`) |
| Steps of exercises in Czech | `app/src/exercises/steps/cs.json` | [Hypertrophica](https://github.com/PajaInzenyr/hypertrophica) © 2026 Pavel Mazánek | [MIT](licenses/hypertrophica-MIT.txt) | Changed in places |
| Towns to search on the map | `app/src/map/towns.json` | [GeoNames](https://www.geonames.org) | [CC BY 4.0](body-viewer/licenses/CC-BY-4.0.txt) | Shortened to names, country, place and size |
| Android project template and Gradle wrapper | `app/android/` | [Capacitor](https://github.com/ionic-team/capacitor), [Gradle](https://github.com/gradle/gradle) | MIT, Apache 2.0 | Our own Java, icons and settings added |
| The letters ľ and ď of the font Barlow Semi Condensed | `app/assets/fonts/lcaron-*.woff2` | [Barlow](https://github.com/jpt/barlow) © 2017 The Barlow Project Authors | [SIL Open Font License 1.1](licenses/Barlow-OFL.txt) | Set closer to their neighbours, see `lcaron.py` |
| Fingerprints of leaked passwords, so that nobody takes one | `server/data/leaked.bin` | Made from the lists in [SecLists](https://github.com/danielmiessler/SecLists) © 2018 Daniel Miessler | [MIT](licenses/SecLists-MIT.txt) | Only 5 bytes of a hash of each, no password |

**Studies and pages behind the exercises** are named where they are used, and many exercises have several: in the app at each exercise, for the muscle values in `body-viewer/data/muscle-sources.json`, for the movements in `body-viewer/data/references.json`. What was taken over from somebody stands in the table above.

**The map of a gym** is not in here either: its pieces come from [OpenFreeMap](https://openfreemap.org), © [OpenMapTiles](https://openmaptiles.org), data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), and the credit stands on the map. Where a country lies on it (`app/src/map/countries.json`) was worked out from [Natural Earth](https://www.naturalearthdata.com), public domain.

The rest of the font and all libraries are not in this repository. `npm ci`, Gradle and `cargo` fetch them; `app/package.json` and `server/Cargo.toml` name them. The app carries the licences of those inside it, under You, Credits.

Whoever hands out the built server passes on the licences of its libraries too. One of them, `jpeg-encoder`, asks for this sentence: This software is based in part on the work of the Independent JPEG Group.

Hevy, Strong, Strava, Garmin, intervals.icu and other product names belong to their owners. Svalo reads files or uses interfaces of these services and is not connected with them otherwise.
