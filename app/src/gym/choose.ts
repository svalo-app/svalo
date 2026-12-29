import { gymNow, update } from '../shared/store';

/** The gym somebody trains in. A running workout moves along, so that its machines are compared with the right gym. */
export const choose = (id: string) =>
  update(s => {
    s.gymId = id;
    if (!s.live) return;
    if (s.live.got && id !== s.live.workout.gym) delete s.live.got;
    if (!s.live.was) s.live.workout.gym = gymNow().id;
  });
