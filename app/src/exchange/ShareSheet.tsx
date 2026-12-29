// A finished workout to share: its sets as text that Strava reads, a picture, or a template for a friend. Nothing leaves the phone without a tap, and Svalo doesn't talk to Strava.
import { useState } from 'preact/hooks';
import { t } from '../i18n/i18n';
import { copyText } from '../shared/copy';
import { go, replace } from '../shared/nav';
import { S } from '../shared/store';
import { Icon, Sheet } from '../shared/ui';
import type { Workout } from '../workout/types';
import { stravaText } from './strava';

/** On top of every finished workout. */
export function ShareButton({ w }: { w: Workout }) {
  if (w.sample || !stravaText(w)) return null;
  return (
    <button type="button" class="btn small share" aria-label={t('send.share')} onClick={() => go({ at: 'share', id: w.id })}>
      <Icon name="share" />
      <span>{t('send.share')}</span>
    </button>
  );
}
export function ShareSheet({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);
  const w = S.mine.find(o => o.id === id);
  if (!w) return null;
  const ways = [
    ['share.picture', 'share.picture_sub', () => go({ at: 'workoutPicture', id })],
    ['share.text', 'share.text_sub', async () => setCopied(await copyText(stravaText(w)))],
    ['send', 'share.friend_sub', () => replace({ at: 'send', past: id })],
  ] as const;
  return (
    <Sheet title={t('share.title', { name: w.name })}>
      <ul class="rows">
        {ways.map(([what, sub, f]) => (
          <li key={what}>
            <button type="button" class="row-main" onClick={f}>
              <b>{t(what)}</b>
              <small>{t(sub)}</small>
            </button>
          </li>
        ))}
      </ul>
      <p class="dim" role="status">
        {copied && `${t('share.where')} ${t('share.none_yet')}`}
      </p>
    </Sheet>
  );
}
