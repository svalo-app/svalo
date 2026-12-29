// How much a band helps, measured: five steps, each with one thing to do and a picture of it.
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { num, t } from '../i18n/i18n';
import { back } from '../shared/nav';
import { NumField, Seg, Sheet } from '../shared/ui';
import { bandById, keep } from './BandSheets';
import { middle } from './bands';

type Way = 'dumbbell' | 'scale';
/** Heights in the pictures: the bar, and where the band ends with somebody at the top and at the bottom. */
const BAR = 20;
const HIGH = 54;
const LOW = 76;

/** A bar with its post and the floor. end: how far down the band reaches. mark: the one this step is about. */
function Rack({ end, mark, known, children }: { end: number; mark?: number; known?: number[]; children?: ComponentChildren }) {
  return (
    <svg viewBox="0 0 96 100" aria-hidden="true">
      <path class="far" d={`M12 96H90M80 96V8M14 ${BAR}H80`} />
      {known?.map(y => (
        <path key={y} class="mark was" d={`M72 ${y}H88`} />
      ))}
      {mark && <path class="mark" d={`M70 ${mark}H90`} />}
      {children}
      <path class="band" d={`M47 ${BAR - 2}V${end - 3}a3 3 0 0 0 6 0V${BAR - 2}`} />
    </svg>
  );
}
const Hanging = () => (
  <>
    <circle cx="36" cy="29" r="5" />
    <path d={`M28 ${BAR}L30 37H42L44 ${BAR}M36 37V56L31 76M36 56L50 ${LOW - 1}`} />
  </>
);
const ChinOver = () => (
  <>
    <circle cx="36" cy="10" r="5" />
    <path d={`M28 ${BAR}L24 31L31 21H41L48 31L44 ${BAR}M36 21V42L29 53L33 65M36 42L50 ${HIGH - 1}`} />
  </>
);
/** What pulls at the end of the band. */
const Pull = ({ way, at, heavy }: { way: Way; at: number; heavy?: boolean }) =>
  way === 'dumbbell' ? (
    <path
      class="iron"
      d={`M42 ${at}H58M42 ${at - (heavy ? 8 : 5)}v${heavy ? 16 : 10}M58 ${at - (heavy ? 8 : 5)}v${heavy ? 16 : 10}`}
    />
  ) : (
    <path d={`M50 ${at}v3M45 ${at + 3}h10v9h-10zM62 ${at}v13M58 ${at + 9}l4 4 4-4`} />
  );

/** Finished sets keep the number they had; the new one counts from now on. */
export function BandTestSheet({ id }: { id: string }) {
  const b = bandById(id);
  const [way, setWay] = useState<Way>(b?.from === 'scale' ? 'scale' : 'dumbbell');
  const [low, setLow] = useState<number | undefined>();
  const [high, setHigh] = useState<number | undefined>();
  if (!b) return null;
  const known = low != null && high != null;
  const save = () => {
    if (known) keep({ ...b, kg: middle(low, high), from: way, low, high, at: Date.now() });
    back();
  };
  const step = (picture: ComponentChildren, text: string, field?: ComponentChildren) => (
    <li>
      {picture}
      <div>
        <p>{text}</p>
        {field}
      </div>
    </li>
  );
  const typed = (label: string, value: number | undefined, set: (v: number | undefined) => void) => (
    <div class="field">
      <span>{label}</span>
      <NumField label={label} value={value} most={200} onChange={set} />
    </div>
  );
  return (
    <Sheet title={t('band.test_title', { name: b.name })}>
      <p>{t('band.test_what')}</p>
      <div class="field">
        <span>{t('band.test_with')}</span>
        <Seg
          label={t('band.test_with')}
          value={way}
          options={(['dumbbell', 'scale'] as const).map(w => [w, t(`band.with_${w}`)])}
          onPick={setWay}
        />
      </div>
      <ol class="band-steps">
        {step(<Rack end={42} />, t('band.do_loop'))}
        {step(
          <Rack end={LOW} mark={LOW}>
            <Hanging />
          </Rack>,
          t('band.do_low'),
        )}
        {step(
          <Rack end={HIGH} mark={HIGH} known={[LOW]}>
            <ChinOver />
          </Rack>,
          t('band.do_high'),
        )}
        {step(
          <Rack end={LOW} mark={LOW} known={[HIGH]}>
            <Pull way={way} at={LOW} heavy />
          </Rack>,
          t(`band.do_${way}_low`),
          typed(t(`band.${way}_low`), low, setLow),
        )}
        {step(
          <Rack end={HIGH} mark={HIGH} known={[LOW]}>
            <Pull way={way} at={HIGH} />
          </Rack>,
          t(`band.do_${way}_high`),
          typed(t(`band.${way}_high`), high, setHigh),
        )}
      </ol>
      <p class="warn">{t('band.careful')}</p>
      {known && <p class="sum">{t('band.sum', { low: num(low), high: num(high), kg: middle(low, high) })}</p>}
      {known && high > low && <p class="warn">{t('band.swapped')}</p>}
      <button type="button" class="btn main" disabled={!known} onClick={save}>
        {t('save')}
      </button>
      <p class="dim">{t('band.test_skip')}</p>
    </Sheet>
  );
}
