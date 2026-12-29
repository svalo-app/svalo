// A file of another app: what was understood, what is asked, and where the workouts are afterwards.
import assert from 'node:assert/strict';
import { rec } from './share.mjs';

/** Two months ago, whatever the day of this test. */
const old = new Date(new Date().getFullYear(), new Date().getMonth() - 2, 4, 18);
const at = `${old.getFullYear()}-${String(old.getMonth() + 1).padStart(2, '0')}-04 18:00:00`;
const TABLE = [
  'Date;Workout Name;Duration;Exercise Name;Set Order;Weight (kg);Reps;RPE',
  `${at};Push;1h 5m;Bench Press (Barbell);W;40;10;`,
  `${at};Push;1h 5m;Bench Press (Barbell);1;82,5;8;8`,
  `${at};Push;1h 5m;Zottman Something;1;12;10;`,
].join('\n');

export const LOADING = {
  'a file from Strong: two months old, Czech': [
    {
      locale: 'cs-CZ',
      width: 340,
      // As every phone had it before 1.2.23.
      storage: Object.fromEntries([
        rec('gym', 'home', { id: 'home', name: 'Home', private: true, answers: {}, bars: [], empty: {}, ratio: {} }),
      ]),
    },
    async ({ page, top, look, tab, press, saw, words }) => {
      await tab('you');
      await press('files', {}, false);
      await page
        .locator('input[type=file][multiple]')
        .setInputFiles({ name: 'strong.csv', mimeType: 'text/csv', buffer: Buffer.from(TABLE) });
      await saw('load.warm');
      await look('what-is-in-the-file');
      const gyms = await top.getByRole('group', { name: words('gyms.title') }).innerText();
      assert.ok(gyms.includes(words('gym.home')) && !gyms.includes('Home'), 'the gym at home has its Czech name');
      await top.locator('.dock .btn.main').click();
      await saw('load.added', { n: 1 });
      await look('its-month');
      const month = old.toLocaleDateString(process.env.CZECH ?? 'cs-CZ', { month: 'long', year: 'numeric' });
      assert.equal((await top.locator('h1').innerText()).toLowerCase(), month, 'the history shows the month they are from');
      assert.equal(await top.getByText('Push', { exact: true }).count(), 1);
      await tab('home');
      await tab('history');
      assert.equal(await top.getByText('Push', { exact: true }).count(), 0, 'and later this month again');
    },
  ],
};
