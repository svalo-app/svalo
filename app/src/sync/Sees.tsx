// What a coach or an AI sees of the person's own training: past workouts, and with them the body weight, each only when switched on.
import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n/i18n';
import { Switch } from '../shared/ui';
import { atLeast, call } from './api';

/** weight is left out for servers that do not know it. */
export interface Seen {
  history: boolean;
  weight?: boolean | undefined;
}
/** Of somebody who is connected already. The server takes the weight away together with the workouts. */
export const Sees = ({ c, set }: { c: Seen; set: (v: Partial<Seen>) => void }) => (
  <>
    <Switch label={t('coach.sees_history')} on={c.history} set={history => set({ history })} />
    {c.history && c.weight !== undefined && (
      <Switch label={t('coach.sees_weight')} on={c.weight} set={weight => set({ weight })} />
    )}
  </>
);
/** For a new invitation or key. */
export function SeesNew({ sees, set }: { sees: Seen; set: (v: Seen) => void }) {
  const [knows, setKnows] = useState(false);
  useEffect(() => {
    // Without an answer the switch stays away: it is offered again beside the finished connection.
    call<{ version?: string }>('GET', '/health').then(
      a => setKnows(knowsWeight(a.version)),
      () => {},
    );
  }, []);
  return (
    <>
      <Switch label={t('coach.sees_history')} on={sees.history} set={history => set({ history })} />
      {knows && sees.history && (
        <Switch label={t('coach.sees_weight')} on={!!sees.weight} set={weight => set({ ...sees, weight })} />
      )}
    </>
  );
}
/** Body weight for coach and AI needs a server that knows it. Another one would take the wish and say nothing. */
export const knowsWeight = (version = '') => atLeast(version, 0, 1, 18);
