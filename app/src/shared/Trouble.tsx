// What the person sees when saving or the app itself fails.
import { Component, type ComponentChildren } from 'preact';
import { saveBackup } from '../data/backup';
import { t } from '../i18n/i18n';
import { saves } from './store';
import { noteFault, tell } from './tell';

/** Shown wherever something is logged, for as long as it is true. */
export const NotSaved = () =>
  saves === 'yes' ? null : (
    <p class="warn unsaved" role="alert">
      {t(saves === 'no' ? 'home.not_saved' : 'save.later')}
    </p>
  );

/** Instead of a blank page. The records are on the disk already, so the way out is to open the app again, or to take them along. */
export const Broken = ({ file = true }: { file?: boolean }) => (
  <div class="screen">
    <main class="scroll pad">
      <h1>{t('crash.title')}</h1>
      <p>{t('crash.safe')}</p>
      <div class="stack">
        <button type="button" class="btn main" onClick={() => location.reload()}>
          {t('crash.reload')}
        </button>
        {file && (
          <button type="button" class="btn wide" onClick={() => void saveBackup()}>
            {t('data.save')}
          </button>
        )}
        {file && (
          <button type="button" class="btn wide" onClick={tell}>
            {t('tell')}
          </button>
        )}
      </div>
    </main>
  </div>
);
/** Keeps a fault inside the screen that has it, so that the others can still be used. */
export class Boundary extends Component<{ children: ComponentChildren }, { broken: boolean }> {
  override state = { broken: false };
  static override getDerivedStateFromError = () => ({ broken: true });
  override componentDidCatch(e: unknown) {
    noteFault(e);
  }
  override render() {
    return this.state.broken ? <Broken /> : this.props.children;
  }
}
