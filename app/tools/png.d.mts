// Types for png.mjs, so tests and checked tool modules can import it.
export type RGBA = number[];

export class Canvas {
  constructor(w: number, h: number);
  w: number;
  h: number;
  data: Uint8Array;
  inside(x: number, y: number): boolean;
  get(x: number, y: number): RGBA;
  set(x: number, y: number, c: RGBA | null | undefined): void;
  clear(x: number, y: number): void;
  draw(src: Canvas, ox?: number, oy?: number): void;
  save(file: string): void;
  toPng(): Buffer;
  static fromPng(buf: Uint8Array): Canvas;
  static load(file: string): Canvas;
}

export class Mask {
  constructor(w: number, h: number);
  w: number;
  h: number;
  m: Uint8Array;
  has(x: number, y: number): boolean;
  add(x: number, y: number): void;
  remove(x: number, y: number): void;
  ellipse(cx: number, cy: number, rx: number, ry: number): this;
  rect(x0: number, y0: number, x1: number, y1: number): this;
  capsule(ax: number, ay: number, bx: number, by: number, r: number): this;
  taper(ax: number, ay: number, ra: number, bx: number, by: number, rb: number): this;
  polygon(pts: number[][]): this;
  isEdge(x: number, y: number): boolean;
  forEach(fn: (x: number, y: number) => void): void;
  paint(canvas: Canvas, outline: RGBA | null, fill: (x: number, y: number) => RGBA): void;
}
