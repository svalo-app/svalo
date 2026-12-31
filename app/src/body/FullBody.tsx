// One body of the Body tab on the full screen, to go closer, turn it and learn what a muscle is for.
import { PERIODS, unitOf } from '../history/periods';
import { t } from '../i18n/i18n';
import { back as leave } from '../shared/nav';
import { IconButton, Seg, TellButton } from '../shared/ui';
import { Figure, Legend, MissingLegend, MuscleUse, StrongerLegend } from './Figure';
import { look, point, show, sides } from './look';
import { useShown } from './shown';

export function FullBody({ back, close }: { back: boolean; close: number | undefined }) {
  const { trained, goals, now, strong, caption } = useShown();
  const { side, period, muscle } = look;
  return (
    <div class="screen">
      <main class="stage full">
        <Figure
          full={{ close }}
          styled
          back={back}
          legend
          stronger={!trained && !goals}
          missing={goals}
          top={66}
          effort={trained ? now.colours : strong}
          selected={muscle}
          caption={caption}
          onTap={point}
          label={t('body.map')}
        />
        <div class="stage-top">
          <IconButton icon="back" label={t('back')} onClick={leave} />
          <Seg
            label={t('body.side')}
            value={side}
            options={sides().map(k => [k, t(`body.${k}`)])}
            onPick={k => show({ side: k })}
          />
          <TellButton />
        </div>
        {/* Under the buttons it covers the head at most, which has no muscles to look at. */}
        <div class="learn">
          <MuscleUse of={muscle} named />
        </div>
        <div class="stage-foot">
          {muscle && (
            <button type="button" class="btn small" onClick={leave}>
              {t(goals ? 'goals.muscle' : trained ? 'body.sets' : 'strong.muscle')}
            </button>
          )}
          {trained ? (
            <Legend full={PERIODS[period].full} unit={unitOf(period)} />
          ) : goals ? (
            <MissingLegend />
          ) : (
            <StrongerLegend />
          )}
        </div>
      </main>
    </div>
  );
}
