// Animated review page: plays tags one after another with their real timings, worn items on, and
// looping items on their own clock (as the app does). Writes one self-contained HTML file.
// Usage: node tools/anim.mjs <look> --tags studying,moment_mug,studying [--out file.html] [--scale 6]
//   <look> = comma-separated item ids, or "-" for bare Moyu.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Canvas } from './png.mjs';
import { blitScaled, composer, loadSprites } from './compose.mjs';

const args = process.argv.slice(2);
const opt = (/** @type {string} */ name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const file = opt('--out') ?? path.join(os.tmpdir(), 'moyus-desk-anim.html');
const K = Number(opt('--scale') ?? 6);
const tags = (opt('--tags') ?? '').split(',').filter(Boolean);
const look = args[0] === '-' || !args[0] ? [] : args[0].split(',');
if (!tags.length) throw new Error('usage: node tools/anim.mjs <look> --tags a,b,c');

const s = loadSprites();
const compose = composer(s);
const loops = look.map((id) => s.items[id]?.frames).filter(Boolean);
const loop = loops[0] ?? [1000]; // one looping item at most matters here (desk right)
const BG = [236, 233, 245, 255];

/** One PNG data URL per (sheet frame, loop frame). @type {Record<string, string>} */
const images = {};
/** @type {{ frame: number, ms: number, label: string }[]} */
const steps = [];
for (const tag of tags) {
  const t = s.json.tags[tag];
  if (!t) throw new Error(`no tag ${tag}`);
  for (let i = t.from; i <= t.to; i++) {
    steps.push({ frame: i, ms: t.durations[i - t.from], label: `${tag} ${i - t.from + 1}/${t.to - t.from + 1}` });
    for (let n = 0; n < loop.length; n++) {
      const key = `${i}:${n}`;
      if (images[key]) continue;
      const cell = compose(i, look, BG, n);
      const big = new Canvas(64 * K, 64 * K);
      blitScaled(big, cell, 0, 0, K);
      const tmp = path.join(os.tmpdir(), `moyus-anim-${process.pid}.png`);
      big.save(tmp);
      images[key] = 'data:image/png;base64,' + fs.readFileSync(tmp).toString('base64');
      fs.rmSync(tmp);
    }
  }
}

const html = `<!doctype html><meta charset="utf-8"><title>${tags.join(' → ')}</title>
<style>body{background:#ece9f5;font:14px system-ui;margin:24px}img{image-rendering:pixelated;display:block}</style>
<p>${look.join(', ') || 'bare'}: ${tags.join(' → ')} (loops forever) · <span id="t"></span></p><img id="i">
<script>
const images = ${JSON.stringify(images)}, steps = ${JSON.stringify(steps)}, loop = ${JSON.stringify(loop)};
const total = steps.reduce((a, b) => a + b.ms, 0), loopTotal = loop.reduce((a, b) => a + b, 0);
const img = document.getElementById('i'), label = document.getElementById('t');
const t0 = performance.now();
function at(list, t) { for (let k = 0; k < list.length; k++) { const ms = list[k].ms ?? list[k]; if (t < ms) return k; t -= ms; } return 0; }
function draw(now) {
  const t = now - t0, k = at(steps, t % total), n = at(loop, t % loopTotal);
  img.src = images[steps[k].frame + ':' + n];
  label.textContent = steps[k].label;
  requestAnimationFrame(draw);
}
requestAnimationFrame(draw);
</script>`;
fs.writeFileSync(file, html);
console.log('anim', steps.length, 'steps', file);
