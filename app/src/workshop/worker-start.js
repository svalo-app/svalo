// The worker file itself: the page asks small questions, the app one large one.
import '../shared/older';
import { answers, judge } from './worker.js';

const answer = answers();
self.onmessage = async e => {
  let a;
  try {
    a = e.data.judge ? await judge(e.data.judge) : answer(e.data);
  } catch (x) {
    a = { error: String(x.message) };
  }
  self.postMessage(a);
};
