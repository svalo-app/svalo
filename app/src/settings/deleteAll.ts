// "Delete everything", with a way back for a moment.
import { forgetSoon } from '../data/phone';
import { disconnect } from '../exchange/intervals-link';
import { forgetMoves } from '../exercises/moves';
import { t } from '../i18n/i18n';
import { book, forgetBeside, resetAll, restoreAll, say } from '../shared/store';
import { forgetSignIn } from '../sync/account';

export function deleteAll() {
  forgetSignIn();
  const old = resetAll();
  // Kept beside the records, so an undo would not bring it back: it goes once there is none. When the app is closed before, main.tsx does the same.
  const keep = forgetSoon(() => {
    forgetBeside();
    book.put('account', 'outbox', null);
    if (__WORKSHOP__) forgetMoves();
    disconnect();
  });
  say(t('data.all_deleted'), () => {
    keep();
    restoreAll(old);
  });
}
