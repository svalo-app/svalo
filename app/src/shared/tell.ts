// The button on every screen that opens a report. What it takes along is in src/feedback, which registers here, so that no screen depends on it.

let take: (() => void) | null = null;
let fault: (e: unknown) => void = () => {};
export const onTell = (open: () => void, note: (e: unknown) => void) => {
  take = open;
  fault = note;
};
export const tell = () => take?.();
export const canTell = () => !!take;
export const noteFault = (e: unknown) => fault(e);
