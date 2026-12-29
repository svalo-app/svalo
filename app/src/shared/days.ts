// Days and times as files and other programs write them, always in the time of the phone. running/rule.ts has a dayOf of its own, because it may import nothing.
const two = (n: number) => String(n).padStart(2, '0');
/** "2026-12-27" */
export const isoDay = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
/** "18:05" */
export const isoMinute = (d: Date) => `${two(d.getHours())}:${two(d.getMinutes())}`;
/** "18:05:09" */
export const isoTime = (d: Date) => `${isoMinute(d)}:${two(d.getSeconds())}`;
