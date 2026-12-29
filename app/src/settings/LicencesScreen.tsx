// The licences of the libraries inside the app, from a file of its own that the build writes. It is on the phone with the rest of the app.
import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n/i18n';
import { Bar, More } from '../shared/ui';
import { fileBeside } from '../sync/api';

declare const __LICENCES__: string;
const FILE = typeof __LICENCES__ === 'undefined' ? '' : __LICENCES__;

export function LicencesScreen() {
  const [all, setAll] = useState<[names: string[], words: string][] | null>();
  useEffect(() => {
    void fileBeside(FILE)
      .then(b => b.text())
      .then(
        s => setAll(JSON.parse(s)),
        () => setAll(null),
      );
  }, []);
  return (
    <div class="screen">
      <Bar title={t('licences')} />
      <main data-app class="scroll pad settings licences">
        {all === null && <p class="empty">{t('error.offline')}</p>}
        {all?.map(([names, words]) => (
          <section key={names[0]} lang="en">
            <More label={names.join(', ')}>
              <pre>{words}</pre>
            </More>
          </section>
        ))}
      </main>
    </div>
  );
}
