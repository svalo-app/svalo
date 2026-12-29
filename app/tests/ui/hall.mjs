// The shared gym of the walks. The app brings no gym along and a new server has none, so a made-up phone or server gets this one.
import { DatabaseSync } from 'node:sqlite';

const HAS =
  'dumbbells bench barbell flat-rack rack kettlebells med-ball cable lat-seat row-seat rope single-handle wide-bar leg-press hack-squat lying-leg-curl hip-thrust pec-deck chest-press row-machine rings box band pull-up-bar dip-stand assist-machine';
const bar = (id, kg) => ({ id, part: id, kg });
/** more: answers that differ. */
export const hall = (more = {}) => ({
  id: 'hall',
  name: 'Iron Hall',
  private: false,
  answers: { ...Object.fromEntries(HAS.split(' ').map(p => [p, 'here'])), ...more },
  bars: [bar('barbell', 20), bar('ez-bar', 10), bar('trap-bar', 25)],
  empty: {},
  ratio: {},
});
/** It has no plates of 1.25 kg. */
export const HALL_PLATES = [25, 20, 15, 10, 5, 2.5];
export function addHall(file) {
  const { private: _, ...gym } = hall();
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 5000');
  db.prepare("INSERT OR IGNORE INTO gyms VALUES ('hall', 1, ?)").run(JSON.stringify({ ...gym, removed: false }));
  db.close();
}
