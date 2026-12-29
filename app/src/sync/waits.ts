// What screens do while the server is asked.
import { useEffect, useState } from 'preact/hooks';
import { attempt } from './account';

/** Runs one request at a time; the button that started it waits. */
export function useBusy(): [boolean, (f: () => Promise<unknown>, then?: () => void) => void] {
  const [busy, set] = useState(false);
  return [
    busy,
    (f, then) => {
      set(true);
      void attempt(f).then(ok => {
        set(false);
        if (ok) then?.();
      });
    },
  ];
}
/** Asks the server when the screen opens. What was there before stays on the screen meanwhile. */
export function useFresh(f: () => Promise<unknown>) {
  useEffect(() => {
    void attempt(f);
  }, []);
}
