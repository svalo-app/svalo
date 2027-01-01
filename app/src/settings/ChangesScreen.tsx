// What is new: short, with a picture for each thing.
import { useEffect, useState } from 'preact/hooks';
import { HOME, SHELL, VERSION } from '../config';
import { backToFile, large, part } from '../data/web-part';
import { offered } from '../exchange/intervals-link';
import { Kettlebell } from '../face/Kettlebell';
import { languageNow, t } from '../i18n/i18n';
import { go } from '../shared/nav';
import { logged, S, settle, update } from '../shared/store';
import { Bar, IconButton, More } from '../shared/ui';
import { versionNow } from '../shared/version';
import { moment } from '../sync/account';
import { serverNow } from '../sync/address';
import { isAfter, newsIn, newsSince } from './news';
import { Picture } from './pictures';
import { UpdateCard } from './UpdateCard';

const seen = () => {
  if (S.settings.newsSeen !== VERSION)
    update(s => {
      s.settings.newsSeen = VERSION;
    });
};
/** At the start of the app: to somebody new nothing is news. */
export function newsForNobody() {
  if (!S.settings.newsSeen && !S.live && !S.mine.length && !S.templates.length) seen();
}
/** What was left is not offered again, only a newer one. */
function goBack() {
  if (!part) return;
  const { base, now, next } = part;
  update(s => {
    s.settings.pagesFailed = `${base}-${Math.max(now, next, large?.sub ?? 0)}`;
  });
  void settle().then(backToFile);
}
/** Whether the account here is at the official server. Another one may not send mails. */
const official = () => (SHELL ? serverNow() : location.origin) === HOME;
/** How many are shown at first. */
const FEW = 6;
/** How many titles fit on the card of the start screen. */
const TITLES = 3;

export function ChangesScreen() {
  const lang = languageNow();
  const all = newsIn(lang);
  // What was new when the screen was opened stays marked while it is open.
  const [fresh] = useState(() => new Set(newsSince(all, S.settings.newsSeen).map(n => n.version)));
  const [more, setMore] = useState(false);
  useEffect(seen, []);
  const listed = more ? all : all.slice(0, Math.max(FEW, all.filter(n => fresh.has(n.version)).length));
  return (
    <div class="screen">
      <Bar title={t('changes')} />
      <main data-app class="scroll pad settings">
        <UpdateCard />
        <Kettlebell place="news" />
        {!all.length && <p class="dim">{t('changes.none')}</p>}
        <ul class="news">
          {listed.map((n, k) => (
            <li key={n.title} class={k ? '' : 'first'}>
              <Picture of={n.pic} />
              <div>
                <h2>{n.title}</h2>
                <p>{n.text}</p>
                <small>{n.version}</small>
                {n.go === 'account' && official() && (
                  <button type="button" class="btn small" onClick={() => go({ at: 'account' })}>
                    {t('account')}
                  </button>
                )}
                {n.go === 'focus' && (
                  <button type="button" class="btn small" onClick={() => go({ at: 'focus' })}>
                    {t('focus.open')}
                  </button>
                )}
                {n.go === 'intervals' && offered() && (
                  <button type="button" class="btn small" onClick={() => go({ at: 'intervals' })}>
                    {t('intervals.open')}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
        {listed.length < all.length && (
          <button type="button" class="btn" onClick={() => setMore(true)}>
            {t('changes.older')}
          </button>
        )}
        <p class="dim">
          {t('settings.version', { version: versionNow() })}
          {part && part.heard > 0 && (
            <>
              <br />
              {t('web.heard', { server: HOME.replace(/^https:\/\//, ''), when: moment(part.heard) })}
            </>
          )}
        </p>
        {part && part.now > 0 && !S.live && (
          <More label={t('web.back_title')}>
            <p>{t('web.back_why', { base: part.base })}</p>
            <button type="button" class="btn small" onClick={goBack}>
              {t('web.back')}
            </button>
          </More>
        )}
      </main>
    </div>
  );
}
/** On the start screen once after an update that brought something, until it is opened or closed. */
export function NewsCard() {
  const { newsSeen } = S.settings;
  if (S.live || newsSeen === VERSION || (newsSeen && !isAfter(VERSION, newsSeen))) return null;
  if (!logged().length && !S.templates.length) return null;
  const news = newsSince(newsIn(languageNow()), newsSeen);
  if (!news.length) return null;
  return (
    <div class="card-row news-card">
      <button type="button" class="row-main" onClick={() => go({ at: 'changes' })}>
        <Picture of={news[0]!.pic} />
        <span class="beside">
          <b>{t('changes')}</b>
          <small data-app>
            {news
              .slice(0, TITLES)
              .map(n => n.title)
              .join(' · ')}
          </small>
        </span>
      </button>
      <IconButton icon="close" label={t('app.hide')} onClick={seen} />
    </div>
  );
}
