// The small picture of an exercise in a list. All of them lie in one file, read when the first list opens.
import { useEffect, useState } from 'preact/hooks';
import { fileBeside } from '../sync/api';
import { baseId } from './versions';

declare const __PICTURES__: string;
const FILE = typeof __PICTURES__ === 'undefined' ? '' : __PICTURES__;
let all: Record<string, string> | null = null;
let asked: Promise<void> | null = null;
/** Asked once. After a failure the next list tries again; a list works without pictures too. */
const read = () =>
  (asked ??= fileBeside(FILE)
    .then(b => b.text())
    .then(s => {
      all = JSON.parse(s);
    })
    .catch(() => {
      asked = null;
    }));
/** True once the pictures are there. */
export function usePictures() {
  const [ready, setReady] = useState(!!all);
  useEffect(() => {
    let here = true;
    if (!all) void read().then(() => here && setReady(!!all));
    return () => {
      here = false;
    };
  }, []);
  return ready;
}
/** The name beside it does the same, so a screen reader and the keyboard pass over the picture. Without one the place stays empty. */
export function Picture({ ex, onClick }: { ex: string; onClick: () => void }) {
  const data = all?.[ex] ?? all?.[baseId(ex)];
  return (
    <div class="mini" aria-hidden="true" onClick={onClick}>
      {data && <img src={`data:image/webp;base64,${data}`} alt="" />}
    </div>
  );
}
