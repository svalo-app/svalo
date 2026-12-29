// Sending a template to a friend: everything is inside the link, so no server keeps it and any Svalo can open it.
import { useState } from 'preact/hooks';
import { encode } from 'uqr';
import { canGive } from '../data/phone';
import { exercise } from '../exercises/exercises';
import { list, t } from '../i18n/i18n';
import { nameOf } from '../i18n/names';
import { copyText, shareLink } from '../shared/copy';
import { replace } from '../shared/nav';
import { logged, S } from '../shared/store';
import { Sheet, Switch } from '../shared/ui';
import { nameFor } from '../workout/actions';
import { planOf } from '../workout/plan';
import { QR_LONGEST, type Sendable, templateLink, wordsFor } from './link';
import { take } from './received';

/** Black on white in both themes, with the empty edge that cameras look for. data-own: a report's picture leaves it out, or whoever reads that could scan it. */
export function Code({ text }: { text: string }) {
  // A screen is never torn or dirty, so a long text does without the spare part and its squares stay as big.
  const { data, size } = encode(text, { ecc: text.length > 500 ? 'L' : 'M', border: 4 });
  const d = data.flatMap((row, y) => row.flatMap((on, x) => (on ? [`M${x} ${y}h1v1h-1z`] : []))).join('');
  return (
    <svg class="qr" data-own viewBox={`0 0 ${size} ${size}`} shape-rendering="crispEdges" role="img" aria-label={t('send.qr')}>
      <path d={d} />
    </svg>
  );
}
/** What can be done with a link that is ready: the phone's own sheet, copying, and a code to scan. */
export function Give({ link }: { link: string }) {
  const [qr, setQr] = useState(false);
  return (
    <>
      {canGive() && (
        <button type="button" class="btn main" onClick={() => void shareLink(link)}>
          {t('send.share')}
        </button>
      )}
      <div class="pair">
        <button type="button" class="btn" onClick={() => void copyText(link)}>
          {t('invite.copy_link')}
        </button>
        <button type="button" class="btn" aria-expanded={qr} onClick={() => setQr(!qr)}>
          {t('send.qr')}
        </button>
      </div>
      {qr && (link.length > QR_LONGEST ? <p>{t('send.qr_long')}</p> : <Code text={link} />)}
    </>
  );
}
/** past: a finished workout, else the template in the editor. */
function sendable(past: string | undefined): Sendable | null {
  if (past) {
    const w = logged().find(o => o.id === past);
    return w ? { name: w.name, items: planOf(w) } : null;
  }
  const d = S.edit;
  if (!d) return null;
  const said = d.goal?.kind === 'template' ? S.templates.find(o => o.id === d.goal?.id)?.said : undefined;
  return { name: d.name.trim() || nameFor(d.items), items: d.items, ...(said ? { said } : {}) };
}
export function SendSheet({ past }: { past?: string | undefined }) {
  // Off each time: weights show how strong somebody is, and a coach's words may be about an injury.
  const [kg, setKg] = useState(false);
  const [words, setWords] = useState(false);
  const o = sendable(past);
  if (!o) return null;
  const weights = o.items.some(p => p.target?.kg && exercise(p.ex).load !== 'band');
  const spoken = o.items.filter(p => wordsFor(o, p));
  const own = [...new Map(o.items.flatMap(p => exercise(p.ex).own ?? []).map(q => [q.id, q])).values()];
  const noted = own.filter(q => q.note);
  const link = templateLink(o, { kg, words });
  return (
    <Sheet title={t('send')}>
      <p>{t('send.what')}</p>
      {weights && <Switch label={t('send.kg')} on={kg} set={setKg} />}
      {own.length > 0 && <p>{t('send.own', { what: list(own.map(q => q.name)) })}</p>}
      {(spoken.length > 0 || noted.length > 0) && <Switch label={t('send.words')} on={words} set={setWords} />}
      {words && (
        <ul class="plain dim">
          {spoken.map((p, k) => (
            <li key={k}>{`${nameOf(p.ex)}: ${wordsFor(o, p)}`}</li>
          ))}
          {noted.map(q => (
            <li key={q.id}>{`${q.name}: ${q.note}`}</li>
          ))}
        </ul>
      )}
      {link ? (
        <>
          <p class="dim">{t('send.forever')}</p>
          <Give link={link} />
        </>
      ) : (
        <p class="warn-text">{t(templateLink(o) ? 'send.too_long' : 'send.too_much')}</p>
      )}
    </Sheet>
  );
}
/** For links that open somewhere else: another server's address, a browser, a home screen app with its own data. */
export function PasteSheet() {
  const [text, set] = useState('');
  const [none, setNone] = useState(false);
  const open = () => {
    if (take(text)) replace({ at: 'received' });
    else setNone(true);
  };
  return (
    <Sheet title={t('link.paste')}>
      <label class="field">
        <span>{t('link.paste_hint')}</span>
        <textarea
          rows={5}
          value={text}
          onInput={e => {
            set(e.currentTarget.value);
            setNone(false);
          }}
        />
      </label>
      {none && (
        <p class="warn-text" role="alert">
          {t('link.none')}
        </p>
      )}
      <button type="button" class="btn main" disabled={!text.trim()} onClick={open}>
        {t('link.open')}
      </button>
    </Sheet>
  );
}
