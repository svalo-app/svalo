// Whose work is in the app: the words their licence asks for, a link to the thing itself and one to the licence.
interface Credit {
  what: 'body' | 'motion' | 'exercises' | 'czech' | 'type' | 'map';
  text: string;
  /** By name, the thing itself first. */
  sources: [name: string, url: string][];
  licence: string;
}
const CC_BY = 'https://creativecommons.org/licenses/by/4.0/';
const OPEN_EXERCISES: Credit['sources'][0] = ['Open Exercises Dataset', 'https://github.com/laurentwu/open-exercises-dataset'];
export const CREDITS: Credit[] = [
  {
    what: 'body',
    text: 'human-muscle-rig 1.2.0 © 2026 Robin Neubauer, licensed under CC BY 4.0. Adapted from BodyParts3D, © The Database Center for Life Science, licensed under CC Attribution 4.0 International. Changed: repacked with rounded positions, two holes in the abs closed, the upper edge of the latissimus drawn further up, and the skin of elbow, rear shoulder and trapezius follows the joints differently.',
    sources: [
      ['human-muscle-rig', 'https://github.com/robin38n/human-muscle-rig'],
      // The address in the notice of human-muscle-rig, one folder up, does not open.
      ['BodyParts3D', 'https://dbarchive.biosciencedbc.jp/en/bodyparts3d/desc.html'],
    ],
    licence: CC_BY,
  },
  {
    what: 'motion', // word for word from body-viewer/NOTICE.md, with the addresses as links
    text: 'Movement timing derived from: L. M. Reimer, M. Kapsecker, T. Fukushima, S. M. Jonas, "Evaluating 3D Human Motion Capture using Apple ARKit against the Vicon System: A Dataset", and F. Michaud, "Motion capture, ground reaction forces and knee extension strength during repeated dumbbell squats to fatigue". Both CC BY 4.0. Changed: evaluated, averaged and rounded.',
    sources: [
      ['Reimer et al., Zenodo', 'https://doi.org/10.5281/zenodo.6527283'],
      ['Michaud, Zenodo', 'https://doi.org/10.5281/zenodo.23979972'],
    ],
    licence: CC_BY,
  },
  {
    what: 'exercises',
    text: 'Open Exercises Dataset © Laurent Wu, licensed under CC BY 4.0. Steps shortened and changed for some versions and translated into Czech, muscle lists used as one of several sources.',
    sources: [OPEN_EXERCISES],
    licence: CC_BY,
  },
  {
    what: 'czech',
    text: 'Hypertrophica, MIT License. Changed in places. Steps it does not have are translated and shortened from the Open Exercises Dataset, CC BY 4.0, or our own.',
    sources: [['Hypertrophica', 'https://github.com/PajaInzenyr/hypertrophica'], OPEN_EXERCISES],
    licence: 'https://opensource.org/license/mit',
  },
  {
    what: 'type',
    text: 'Barlow Semi Condensed, © 2017 The Barlow Project Authors, SIL Open Font License 1.1.',
    sources: [['Barlow', 'https://github.com/jpt/barlow']],
    licence: 'https://openfontlicense.org',
  },
  {
    what: 'map',
    text: 'Drawn by MapLibre GL JS, © MapLibre contributors, BSD 3-Clause License. The pieces of map come from OpenFreeMap, © OpenMapTiles, data from OpenStreetMap under the Open Database License. Where the map of a country begins is worked out from Natural Earth, public domain. The towns to search come from GeoNames, licensed under CC BY 4.0. Changed: shortened to names, country, place and size.',
    sources: [
      ['MapLibre', 'https://maplibre.org'],
      ['OpenFreeMap', 'https://openfreemap.org'],
      ['OpenMapTiles', 'https://openmaptiles.org'],
      ['OpenStreetMap', 'https://www.openstreetmap.org/copyright'],
      ['GeoNames', 'https://www.geonames.org'],
      ['CC BY 4.0', CC_BY],
    ],
    licence: 'https://github.com/maplibre/maplibre-gl-js/blob/main/LICENSE.txt',
  },
];
