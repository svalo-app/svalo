/** Plates on one side, from the inside out. */
export type Load = number[];
export interface BarSet {
  kg: number;
  bar: number;
  /** Somebody's own combination. */
  load?: Load;
}
/** Plate weight to how many of them go on one side. */
export type Plates = Record<number, number>;
export const USUAL_PLATES: Plates;
export const loadsFor: (kg: number, have?: Plates, most?: number, lying?: number, bigFirst?: boolean) => Load[];
export const swap: (from: Load, to: Load) => { off: Load; on: Load; stay: Load; bySides: boolean };
export const near: (kg: number, bar: number, have?: Plates, most?: number) => { below: number | null; above: number | null };
export const plan: (o: {
  now?: Load;
  bar?: number;
  sets: BarSet[];
  plates?: Plates;
  floor?: boolean;
  fullSize?: number;
  most?: number;
  bigFirst?: boolean;
}) => { loads: (Load | null)[]; cost: number };
