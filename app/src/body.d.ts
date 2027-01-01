declare module '*/body-viewer/src/colors.js' {
  export const SCALES: Record<string, { name: string; hint: string; stops: string[] }>;
  export const REST: string;
  export const heat: (scale: string, v: number, steps?: boolean, turned?: boolean) => number[];
  /** turned: more work is brighter instead of redder. */
  export const stopsOf: (scale: string, turned?: boolean) => string[];
  export const STRONGER: { up: Record<string, [string, string]>; steady: string; lower: string };
  export const css: (c: number[]) => string;
}
declare module '*/body-viewer/src/model.js' {
  export type Model = {
    attribution: string;
    structures: { cell: number; id: string }[];
    patches: { cell: number; covering: string }[];
    /** seen: which triangles the movements of the app can show. */
    parts: { seen?: Uint8Array; lod: string; vertices: number; vbuf: Uint8Array }[];
    /** Metres in one step of the numbers in vbuf, where each point has 20 bytes and begins with x, y and z. */
    scale: number;
  };
  /** Points of the body in a pose: every n-th of them, or those with these numbers. */
  export const skin: (
    model: Model,
    part: Model['parts'][number],
    pose: unknown,
    world: unknown,
    every?: number | number[],
  ) => { p: number[]; n: number[]; cell: number }[];
  export const readModel: (b: ArrayBuffer, fibres?: ArrayBuffer) => Model;
}
declare module '*/body-viewer/src/renderer.js' {
  export const STYLES: [string, string][];
  export class Renderer {
    style: number;
    look: string;
    ink: string;
    /** How muscles that work under others are shown, a key of HIDDEN in hidden.js. Counts from the next paint on. */
    deep: string;
    constructor(cv: HTMLCanvasElement, model: unknown);
    yaw: number;
    pitch: number;
    span: number;
    wide: number;
    center: number[];
    pad: number[];
    bg: number[];
    detail: boolean;
    /** When it drew the last picture, in milliseconds of the page. */
    last: number;
    onframe: ((f: { at: number; cpu: number; gpu: number; sharpness: number }) => void) | null;
    /** The finer body for a close look is ready, which takes a moment. */
    onfiner: (() => void) | null;
    /** Set while the finer surface is being made. */
    refining: (() => void) | null | undefined;
    /** Whether the last picture was near enough for it. */
    near: boolean;
    /** Turns the body round its own middle. */
    turn(degrees: number): void;
    /** sharp: in full sharpness, also while it moves. */
    draw(sharp?: boolean): void;
    tilt(degrees: number): void;
    /** Moves the view up the body by this many pixels. */
    lift(dy: number): void;
    /** The last finger has left the picture. */
    rest(): void;
    pan(dx: number, dy: number): void;
    /** Towards a point of the picture, or its middle. */
    zoom(factor: number, x?: number, y?: number): void;
    pick(x: number, y: number): number;
    project(p: number[]): [number, number];
    /** Metres in a pixel at the middle of the view, and the directions right and up. */
    view(): { k: number; x: number[]; y: number[] };
    /** The camera of the picture being drawn. */
    cam: unknown;
    camera(): unknown;
    gl: WebGL2RenderingContext;
    /** The upright axis through the body, x and z. */
    stand?: number[];
    /** Draws room, floor, body and the line round the selection into a part of the canvas: x, y, width and height in dots. */
    scene(style: number, box: [number, number, number, number]): void;
    edge(...a: unknown[]): void;
    /** One line about the graphics chip, its limits, the sharpness and the style. */
    report(): string;
  }
}
declare module '*/body-viewer/src/player.js' {
  export class Player {
    constructor(r: unknown, model: unknown, muscles: unknown);
    setBody(model: unknown): void;
    model: import('*/body-viewer/src/model.js').Model;
    /** The pose it stands in. */
    pose: unknown;
    /** The skeleton, and where each part of it is now, in metres. */
    sk: { index: Map<string, number> };
    world: { P: number[][] };
    map: {
      groupOf(cell: number): string | null;
      helper(cell: number): { id: string; name: string; of: string; line: string; share: number } | null;
      cells(load: Record<string, number>, side?: string, other?: Record<string, number>): Map<number, number>;
    };
    paint(
      effort: Record<string, number>,
      o: {
        scale: string;
        turned?: boolean;
        selected?: string | null;
        cell?: number | null;
        side?: string | undefined;
        other?: Record<string, number> | undefined;
        /** false: the colours mean something else than how hard a muscle worked. */
        work?: boolean;
      },
    ): void;
    /** The cell of the muscle over or under this one at a point of the canvas, or -1. */
    otherAt(x: number, y: number, cell: number): number;
    locate(group: string, side: string, cell?: number | null): { center: number[]; normal: number[]; size: number };
    /** Standing still at t of the way to the turning point. */
    show(ex: unknown, t: number): void;
    /** Moving: u is the share of the repetition's time, more than 1 is the next one. */
    play(ex: unknown, u: number): void;
    /** Seconds of one repetition. */
    length(ex: unknown): number;
  }
}
declare module '*/body-viewer/src/controls.js' {
  export const controls: (
    cv: HTMLCanvasElement,
    r: unknown,
    o: {
      changed(moved: boolean, turned?: boolean): void;
      tap(x: number, y: number, twice: boolean): void;
      reset(): void;
      following(): boolean;
    },
  ) => void;
}
declare module '*/body-viewer/src/exercises.js' {
  export const pick: (
    data: unknown,
    id: string,
    variant?: string,
  ) => {
    view: { yaw: number; y: number; z?: number; span: number };
    phases: string[];
    cues: string[];
    load: Record<string, number>;
    side?: string;
    loadOther?: Record<string, number>;
    seconds?: number;
  };
}
declare module '*/body-viewer/src/frame.js' {
  /** Holds the camera on a movement until `free` is set. */
  export class Framing {
    constructor(r: unknown, ex: unknown, body: string, o?: { still?: boolean });
    free: boolean;
    /** The first view again. from: glides there. */
    start(from?: boolean): void;
    /** Before each picture. reps: repetitions shown since the start. True while the camera is on its way. */
    update(reps?: number): boolean;
  }
  /** Pixels, or null for a movement whose outermost points are not known. */
  export const heightFor: (
    ex: unknown,
    body: string,
    box: { W: number; pad: number[]; low?: number; high?: number },
  ) => number | null;
}
declare module '*/body-viewer/src/label.js' {
  export const label: (
    box: HTMLElement,
    onClear: () => void,
  ) => {
    set(title: string, detail: string, more?: string): void;
    place(at: number[] | null, size?: number, room?: { top?: number; bottom?: number; right?: number }): void;
    turned(): void;
  };
}
declare module '*/body-viewer/src/limit.js' {
  export interface Limit {
    play(now: number): boolean;
    draw(now: number): boolean;
    readonly now: { screen: number; every: number };
  }
  export function limit(r: object, o?: { most?: number; least?: number; load?: number }): Limit;
}
declare module '*/body-viewer/src/meter.js' {
  export const meter: (
    box: HTMLElement,
    r: unknown,
  ) => {
    on(yes: boolean): void;
    /** Pictures a second and the longest wait between two, or fps: null when nothing is drawn. */
    read(): { fps: number | null; worst?: number };
  };
}
