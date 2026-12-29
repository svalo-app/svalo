// The window with the picture to share: what stands on it can be changed before it leaves the phone.
import { useEffect, useState } from 'preact/hooks';
import { sendPicture, storePicture } from '../data/phone';
import { t } from '../i18n/i18n';
import { Sheet } from '../shared/ui';
import { look, pictureName, toShare } from './look';
import { asJpeg, picture } from './share';

export function PictureSheet() {
  const [withLifts, setLifts] = useState(true);
  const [inPercent, setPercent] = useState(false);
  const [file, setFile] = useState<{ blob: Blob; url: string; name: string } | null>(null);
  const [said, say] = useState('');
  const list = toShare?.words.list;
  useEffect(() => {
    if (!toShare) return;
    let url = '';
    let gone = false;
    const rows = inPercent ? toShare.percent : (list?.rows ?? []);
    const words = { ...toShare.words, list: list && withLifts ? { ...list, rows } : undefined };
    asJpeg(picture(toShare.figure, words)).then(blob => {
      if (gone || !blob) return;
      url = URL.createObjectURL(blob);
      setFile({ blob, url, name: pictureName(look.side, Date.now()) });
    });
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [withLifts, inPercent]);
  const give = (how: typeof sendPicture) => async () => {
    if (!file) return;
    say('');
    const done = await how(file.name, file.blob);
    say(done === 'sent' ? '' : t(`picture.${done}`));
  };
  return (
    <Sheet title={t('picture.title')}>
      {file ? <img class="shared" src={file.url} alt={t('picture.alt')} /> : <div class="shared" />}
      {list && (
        <div class="chips">
          <button type="button" aria-pressed={withLifts} onClick={() => setLifts(!withLifts)}>
            {t('picture.lifts')}
          </button>
          <button type="button" aria-pressed={inPercent} disabled={!withLifts} onClick={() => setPercent(!inPercent)}>
            {t('picture.percent')}
          </button>
        </div>
      )}
      <div class="two-btn">
        <button type="button" class="btn main" onClick={give(sendPicture)}>
          {t('picture.share')}
        </button>
        <button type="button" class="btn" onClick={give(storePicture)}>
          {t('save')}
        </button>
      </div>
      <p class="dim" role="status">
        {said}
      </p>
    </Sheet>
  );
}
