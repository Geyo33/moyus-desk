// Tiny pixel canvas + PNG read/write (pngjs). No anti-aliasing anywhere.
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

export class Canvas {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.data = new Uint8Array(w * h * 4);
  }
  inside(x, y) {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }
  get(x, y) {
    if (!this.inside(x, y)) return [0, 0, 0, 0];
    const i = (y * this.w + x) * 4;
    return [this.data[i], this.data[i + 1], this.data[i + 2], this.data[i + 3]];
  }
  set(x, y, c) {
    x = Math.round(x);
    y = Math.round(y);
    if (!this.inside(x, y) || !c) return;
    const i = (y * this.w + x) * 4;
    this.data.set(c, i);
  }
  clear(x, y) {
    this.set(x, y, [0, 0, 0, 0]);
  }
  /** Copy another canvas on top (alpha 0 skipped, everything else opaque). */
  draw(src, ox = 0, oy = 0) {
    for (let y = 0; y < src.h; y++)
      for (let x = 0; x < src.w; x++) {
        const c = src.get(x, y);
        if (c[3] > 0) this.set(x + ox, y + oy, c);
      }
  }
  /** PNG file bytes. */
  toPng() {
    const png = new PNG({ width: this.w, height: this.h });
    png.data = Buffer.from(this.data);
    return PNG.sync.write(png);
  }
  /** A canvas from PNG file bytes. */
  static fromPng(buf) {
    const png = PNG.sync.read(buf);
    const c = new Canvas(png.width, png.height);
    c.data = new Uint8Array(png.data);
    return c;
  }
  save(file) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const png = new PNG({ width: this.w, height: this.h });
    png.data = Buffer.from(this.data);
    fs.writeFileSync(file, PNG.sync.write(png));
  }
  static load(file) {
    const png = PNG.sync.read(fs.readFileSync(file));
    const c = new Canvas(png.width, png.height);
    c.data = new Uint8Array(png.data);
    return c;
  }
}

/** A boolean shape on the grid. Shapes are combined, then painted with fill + outline. */
export class Mask {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.m = new Uint8Array(w * h);
  }
  has(x, y) {
    return x >= 0 && y >= 0 && x < this.w && y < this.h && this.m[y * this.w + x] === 1;
  }
  add(x, y) {
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.m[y * this.w + x] = 1;
  }
  remove(x, y) {
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.m[y * this.w + x] = 0;
  }
  ellipse(cx, cy, rx, ry) {
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.add(x, y);
      }
    return this;
  }
  rect(x0, y0, x1, y1) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.add(x, y);
    return this;
  }
  capsule(ax, ay, bx, by, r) {
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        const px = x + 0.5, py = y + 0.5;
        const vx = bx - ax, vy = by - ay;
        const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1)));
        const dx = px - (ax + t * vx), dy = py - (ay + t * vy);
        if (dx * dx + dy * dy <= r * r) this.add(x, y);
      }
    return this;
  }
  /** Capsule whose radius goes from ra (at a) to rb (at b): limbs that taper. */
  taper(ax, ay, ra, bx, by, rb) {
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        const px = x + 0.5, py = y + 0.5;
        const vx = bx - ax, vy = by - ay;
        const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1)));
        const dx = px - (ax + t * vx), dy = py - (ay + t * vy);
        const r = ra + (rb - ra) * t;
        if (dx * dx + dy * dy <= r * r) this.add(x, y);
      }
    return this;
  }
  polygon(pts) {
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        let inside = false;
        const px = x + 0.5, py = y + 0.5;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const [xi, yi] = pts[i], [xj, yj] = pts[j];
          if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
        }
        if (inside) this.add(x, y);
      }
    return this;
  }
  /** Mask pixel touching the outside (4-neighbourhood) = edge. */
  isEdge(x, y) {
    return this.has(x, y) && (!this.has(x - 1, y) || !this.has(x + 1, y) || !this.has(x, y - 1) || !this.has(x, y + 1));
  }
  forEach(fn) {
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) if (this.has(x, y)) fn(x, y);
  }
  /** Paint: fill(x, y) picks the colour of inner pixels; edge pixels get `outline`. */
  paint(canvas, outline, fill) {
    this.forEach((x, y) => canvas.set(x, y, this.isEdge(x, y) ? outline : fill(x, y)));
  }
}
