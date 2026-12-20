// Pictures for the README and the topic guide, taken from the running app.
// Usage: node tools/shots.mjs [name…]   (no names: all the PNGs, into docs/images/)
//        node tools/shots.mjs moyu       the README's GIF; needs ffmpeg and a profile never used before
//                                        (quit the app, delete its data folders, start it again)
//
// The app must be a release build on its own throwaway profile, with a debugging port. From app/:
//   shots.json: {"identifier":"dev.moyusdesk.shots"}
//   npx tauri build --no-bundle --config shots.json
//   $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--remote-debugging-port=9222'
//   & '.\src-tauri\target\release\moyus-desk.exe'
// Any other profile is refused. The app's clipboard and browser-opening calls are answered here, so
// your clipboard stays as it is and no browser tab opens.
// The keychain is shared with the installed app: never save a key or sign in from this build.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const PORT = 9222;
const PROFILE = 'dev.moyusdesk.shots';
const APP = fileURLToPath(new URL('..', import.meta.url));
const OUT = path.join(APP, '..', 'docs', 'images');
const PANEL = { width: 380, height: 460 };
/** Picture px per CSS px. */
const SCALE = 2;

const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));
/** @param {string} what @param {() => Promise<any>} fn */
async function until(what, fn) {
  for (let i = 0; i < 100; i++) {
    const v = await fn();
    if (v) return v;
    await sleep(100);
  }
  throw new Error(`timed out waiting for ${what}`);
}

/** One page of the app over the DevTools protocol. */
export class Page {
  /** @param {string} url */
  static async open(url) {
    const p = new Page();
    p.ws = new WebSocket(url);
    p.id = 0;
    /** @type {Map<number, { ok: (v: any) => void, no: (e: Error) => void }>} */
    p.calls = new Map();
    /** What the app reads when it asks for the clipboard. */
    p.clipboard = '';
    p.ws.onmessage = (m) => p.receive(JSON.parse(String(m.data)));
    await new Promise((ok, no) => ((p.ws.onopen = ok), (p.ws.onerror = () => no(new Error('no connection')))));
    return p;
  }
  /** @param {any} m */
  receive(m) {
    if (m.method === 'Fetch.requestPaused') return void this.answer(m.params).catch(console.error);
    const c = this.calls.get(m.id);
    if (!c) return;
    this.calls.delete(m.id);
    if (m.error) c.no(new Error(m.error.message));
    else c.ok(m.result);
  }
  /** @param {string} method @param {object} [params] @returns {Promise<any>} */
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((ok, no) => this.calls.set(id, { ok, no }));
  }
  /** Answers a held-back clipboard or opener call in place of the app's Rust side. @param {any} p */
  async answer(p) {
    const body = /read_text/.test(p.request.url) ? JSON.stringify(this.clipboard) : 'null';
    await this.send('Fetch.fulfillRequest', {
      requestId: p.requestId,
      responseCode: 200,
      responseHeaders: [
        { name: 'Content-Type', value: 'application/json' },
        { name: 'Tauri-Response', value: 'ok' },
        { name: 'Access-Control-Allow-Origin', value: '*' },
        { name: 'Access-Control-Allow-Headers', value: '*' },
        { name: 'Access-Control-Expose-Headers', value: '*' },
      ],
      body: Buffer.from(body).toString('base64'),
    });
  }
  /** Holds back clipboard and opener calls, and proves it. Call it before clicking in a panel. */
  async block() {
    await this.send('Fetch.enable', {
      patterns: ['clipboard-manager', 'opener'].map((n) => ({ urlPattern: `*ipc.localhost/plugin%3A${n}*` })),
    });
    this.clipboard = 'shots-check';
    if ((await this.invoke('plugin:clipboard-manager|read_text')) !== 'shots-check') throw new Error('the clipboard is not held back');
  }
  /** @param {string} expression */
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }
  /** @param {string} cmd @param {object} [args] */
  invoke(cmd, args = {}) {
    return this.eval(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
  }
  /** Real mouse click on the first visible element that matches and holds the text. @param {string} sel @param {string} [text] */
  async click(sel, text = '') {
    const at = await until(`${sel} "${text}"`, () =>
      this.eval(`(() => {
        const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find((e) => !e.disabled && e.textContent.includes(${JSON.stringify(text)}));
        if (!e) return null;
        e.scrollIntoView({ block: 'nearest' });
        const r = e.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      })()`));
    const button = { ...at, button: 'left', clickCount: 1 };
    await this.send('Input.dispatchMouseEvent', { ...button, type: 'mousePressed' });
    await this.send('Input.dispatchMouseEvent', { ...button, type: 'mouseReleased' });
    await sleep(250);
  }
  /** @param {string} label @param {string} text */
  async fill(label, text) {
    await this.click('label.row', label);
    await this.eval('document.activeElement.select()');
    await this.send('Input.insertText', { text });
  }
  /** @param {string} text */
  async has(text) {
    await until(`"${text}"`, () => this.eval(`document.body.innerText.includes(${JSON.stringify(text)})`));
  }
  /** PNG bytes; as tall as the panel's content needs, and at least the panel's own height. */
  async shot() {
    await this.eval('document.activeElement?.blur()');
    const h = await this.eval("document.querySelector('.panel').scrollHeight");
    await this.size(Math.max(PANEL.height, h));
    await sleep(300);
    const r = await this.send('Page.captureScreenshot', { format: 'png' });
    await this.size(PANEL.height);
    return Buffer.from(r.data, 'base64');
  }
  /** @param {number} height */
  size(height) {
    return this.send('Emulation.setDeviceMetricsOverride', { width: PANEL.width, height, deviceScaleFactor: SCALE, mobile: false });
  }
  close() {
    this.ws.close();
  }
}

/** The companion page, after checking that this is the throwaway profile. */
export async function connect() {
  const main = await page((u) => !u.includes('/panel'));
  const id = await main.invoke('plugin:app|identifier');
  if (id !== PROFILE) throw new Error(`refusing to touch the profile "${id}" (only ${PROFILE})`);
  return main;
}
/** @param {(url: string) => boolean} test */
export async function page(test) {
  const t = await until('a page of the app', async () => {
    const r = await fetch(`http://127.0.0.1:${PORT}/json`).catch(() => null);
    if (!r) throw new Error(`no app on port ${PORT} (see the top of this file)`);
    return (await r.json()).find((/** @type {any} */ t) => t.type === 'page' && t.url.includes('tauri.localhost') && test(t.url));
  });
  return Page.open(t.webSocketDebuggerUrl);
}

const read = (/** @type {string} */ f) => readFileSync(path.join(APP, f), 'utf8');
const sql = (/** @type {Page} */ main, /** @type {string} */ query) =>
  main.invoke('plugin:sql|execute', { db: 'sqlite:moyus-desk.db', query, values: [] });

/** A short valid topic without warnings, for the "ready to save" picture. */
function waterCycle() {
  /** @type {[string, string, any, string, string, any, string][]} */
  const rows = [
    ['l1', 'What drives the water cycle?', ['The Sun', 'The Moon', 'The wind', 'The tides'], 'Heat from the Sun turns water into vapour.',
      'Which water does the Sun heat the most?', ['The oceans', 'The rivers', 'The lakes', 'The groundwater'], 'Oceans cover most of the surface.'],
    ['l1', 'What is it called when liquid water turns into vapour?', ['Evaporation', 'Condensation', 'Infiltration', 'Runoff'], 'Warm water leaves the surface as a gas.',
      'What is it called when plants give off water vapour?', ['Transpiration', 'Respiration', 'Germination', 'Erosion'], 'Most of it leaves through the leaves.'],
    ['l1', 'Water vapour is a gas you can see.', true, 'Vapour is invisible; clouds are tiny drops.',
      'Salt stays in the sea when the water evaporates.', true, 'Only the water leaves, so rain is fresh water.'],
    ['l2', 'What are clouds made of?', ['Tiny drops of water or ice', 'Smoke', 'Dry air', 'Salt crystals'], 'The drops are so small that they float.',
      'What do drops need to form on?', ['Specks of dust', 'Beams of light', 'Sound waves', 'Magnets'], 'Vapour condenses on tiny particles in the air.'],
    ['l2', 'What happens to air as it rises?', ['It cools down', 'It warms up', 'It dries the soil', 'It turns into rock'], 'Cooler air holds less vapour, so drops form.',
      'Why do drops fall as rain?', ['They become too heavy', 'They become too cold to move', 'They lose their salt', 'The Moon pulls them'], 'Drops join until the air can no longer hold them up.'],
    ['l2', 'Snow is a kind of precipitation.', true, 'Rain, snow, sleet and hail all count.',
      'Dew falls from the clouds.', false, 'Dew forms directly on cold surfaces.'],
    ['l3', 'What is runoff?', ['Water flowing over the ground', 'Water kept in clouds', 'Water inside plants', 'Frozen water at the poles'], 'It ends up in streams, rivers and the sea.',
      'What is infiltration?', ['Water soaking into the soil', 'Ice breaking off a glacier', 'Fog over a lake', 'Waves on a beach'], 'It refills the water stored underground.'],
    ['l3', 'Where is most of the fresh water on Earth?', ['In ice sheets and glaciers', 'In garden ponds', 'In swimming pools', 'In water bottles'], 'About two thirds is frozen.',
      'What do we call a layer of rock that stores water?', ['An aquifer', 'A volcano', 'A dune', 'A crater'], 'Wells reach down into it.'],
    ['l3', 'Groundwater never moves.', false, 'It flows slowly, often towards rivers and the sea.',
      'Cities with a lot of concrete have more runoff.', true, 'Water cannot soak through concrete.'],
    ['l3', 'What fills a river when it has not rained for weeks?', ['Groundwater', 'Sea water', 'Morning fog', 'Melted sand'], 'Underground water seeps into the river bed.',
      'What often happens when soil is full and rain goes on?', ['A flood', 'A drought', 'An eclipse', 'An earthquake'], 'The extra water has nowhere to go.'],
  ];
  /** Version i of a question: the first choice is the right one, so it moves to place i. @param {number} i @param {string} prompt @param {any} a @param {string} explanation */
  const version = (i, prompt, a, explanation) => {
    if (typeof a === 'boolean') return { prompt, answer: { value: a }, explanation };
    const at = i % a.length;
    const choices = a.slice(1);
    choices.splice(at, 0, a[0]);
    return { prompt, choices, answer: { correct: [at] }, explanation };
  };
  return JSON.stringify({
    format: 'moyus-desk/topic',
    version: 1,
    meta: {
      title: 'The water cycle', description: 'How water moves between the sea, the sky and the ground.',
      level: 'Middle school', uiLanguage: 'en', targetLanguage: null, sources: ['general knowledge'],
    },
    session: { exercisesPerCycle: rows.length, passScore: 0.7 },
    lessons: [
      { id: 'l1', title: 'From the sea to the sky', summary: 'The Sun heats water, which rises as invisible vapour.' },
      { id: 'l2', title: 'Clouds and rain', summary: 'Rising air cools, vapour turns into drops, and drops fall.' },
      { id: 'l3', title: 'Back to the sea', summary: 'Water flows over the ground or soaks in, then returns to the sea.' },
    ],
    exercises: rows.map(([lesson, p, a, e, p2, a2, e2], i) => ({
      id: `ex-${String(i + 1).padStart(3, '0')}`, lesson, type: typeof a === 'boolean' ? 'true_false' : 'mcq', grading: 'auto', difficulty: 1,
      ...version(i, p, a, e), variants: [version(i + 1, p2, a2, e2)],
    })),
  });
}

/** Opens a panel view and waits for it. @param {Page} main @param {string} view @param {string} heading */
async function open(main, view, heading) {
  await main.invoke('open_panel', { view });
  await sleep(700); // an open panel reloads, even on the same view
  const panel = await page((u) => u.includes(`/panel?view=${view}`));
  await panel.block();
  await panel.size(PANEL.height);
  await panel.has(heading);
  await sleep(400);
  return panel;
}

/** @param {Page} main */
async function createForm(main) {
  await sql(main, "delete from settings where key in ('pendingCreate', 'createForm')");
  const p = await open(main, 'create', 'Create a topic');
  await p.fill('Subject', 'The water cycle');
  await p.fill('Level', 'middle school');
  await p.fill('Explain in', 'English');
  return p;
}
/** The Import view with nothing waiting; `text` is what the Paste button gets. @param {Page} main @param {string} text */
async function importing(main, text) {
  await sql(main, "delete from settings where key = 'pendingCreate'");
  await sql(main, 'delete from import_draft');
  const p = await open(main, 'import', 'Extra text is fine');
  if (text) {
    p.clipboard = text;
    await p.click('button', 'Paste from clipboard');
  }
  return p;
}
/** @param {Page} p @param {string} [text] */
async function take(p, text) {
  if (text) await p.has(text);
  const png = await p.shot();
  p.close();
  return png;
}
/** Cuts the empty space at the bottom, leaving a margin. @param {Buffer} png */
function trim(png) {
  const src = PNG.sync.read(png);
  const row = (/** @type {number} */ y) => src.data.subarray(y * src.width * 4, (y + 1) * src.width * 4);
  let last = src.height - 1;
  while (last > 0 && row(last).equals(row(src.height - 1))) last--;
  const out = new PNG({ width: src.width, height: Math.min(src.height, last + 1 + 16 * SCALE) });
  PNG.bitblt(src, out, 0, 0, out.width, out.height, 0, 0);
  return PNG.sync.write(out);
}

/** Wears an item from the Wardrobe, buying it first if needed. @param {Page} p @param {string} slot @param {string} name */
async function wear(p, slot, name) {
  await p.click('nav button', slot);
  const state = () => p.eval(`[...document.querySelectorAll('.card')].find((c) => c.textContent.includes(${JSON.stringify(name)}))?.querySelector('.act')?.textContent.trim() ?? ''`);
  const press = async () => {
    await p.eval(`[...document.querySelectorAll('.card')].find((c) => c.textContent.includes(${JSON.stringify(name)})).querySelector('.act').id = 'press'`);
    await p.click('#press');
    await p.eval("document.querySelector('#press')?.removeAttribute('id')");
    await sleep(400);
  };
  for (let i = 0; i < 4 && (await state()) !== 'Worn'; i++) await press();
  if ((await state()) !== 'Worn') throw new Error(`couldn't wear ${name}`);
}

/** A plain picture to place windows on. @param {number} width @param {number} height */
function backdrop(width, height) {
  const out = new PNG({ width, height });
  for (let i = 0; i < out.data.length; i += 4) out.data.set([223, 232, 245, 255], i);
  return out;
}
/** Draws src on out at k px per px. @param {PNG} out @param {PNG} src @param {number} k @param {number} ox @param {number} oy */
function place(out, src, k, ox, oy) {
  for (let y = 0; y < src.height * k; y++)
    for (let x = 0; x < src.width * k; x++) {
      const s = (Math.floor(y / k) * src.width + Math.floor(x / k)) * 4;
      const d = ((y + oy) * out.width + x + ox) * 4;
      const a = src.data[s + 3] / 255;
      for (let c = 0; c < 3; c++) out.data[d + c] = Math.round(src.data[s + c] * a + out.data[d + c] * (1 - a));
    }
}

/** Moyu (scaled up with sharp pixels) beside the panel, on a plain backdrop. @param {Buffer} moyu @param {Buffer} panel */
function sideBySide(moyu, panel) {
  const [m, p] = [PNG.sync.read(moyu), PNG.sync.read(panel)];
  const gap = 24;
  const out = backdrop(m.width * SCALE + p.width + gap * 3, p.height + gap * 2);
  place(out, m, SCALE, gap, out.height - gap - m.height * SCALE);
  place(out, p, 1, gap * 2 + m.width * SCALE, gap);
  return PNG.sync.write(out);
}

const FPS = 12;
/**
 * The first question, from the hand going up to Moyu studying again, as a GIF. Both windows are
 * captured as they are and placed on a plain backdrop, at their real pixel size.
 * @param {Page} main @param {string} file
 */
async function film(main, file) {
  if (!(await main.eval("document.body.innerText.includes(\"Hi! I'm Moyu.\")"))) throw new Error('moyu needs a profile never used before');
  // No luck in the draw while noLuck is on: the round then starts with the topic's first exercise.
  await main.send('Page.enable');
  await main.send('Page.addScriptToEvaluateOnNewDocument', { source: 'const luck = Math.random; Math.random = () => (window.noLuck ? 0.5 : luck());' });
  await main.send('Page.reload');
  await sleep(2500);
  for (const b of ['Hi Moyu!', 'Next', 'Sounds good', 'Pick a topic']) await main.click('button', b);
  const welcome = await page((u) => u.includes('view=welcome'));
  await welcome.block();
  await welcome.click('label.card', 'General knowledge');
  await welcome.click('button', 'Next');
  await welcome.click('button', 'Skip for now');
  await welcome.has('Start studying');
  // This copy never looks for updates.
  await welcome.click('label', 'Check for updates every week');

  /** @type {{ at: number, moyu: Buffer, panel: Buffer | null }[]} */
  const frames = [];
  /** @type {Page | null} */
  let panel = null;
  let filming = true;
  const grab = async (/** @type {Page} */ p) => Buffer.from((await p.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true })).data, 'base64');
  await main.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
  const camera = (async () => {
    while (filming) {
      const at = Date.now();
      const p = panel;
      const [moyu, side] = await Promise.all([grab(main), p ? grab(p).catch(() => null) : null]);
      frames.push({ at, moyu, panel: side });
      await sleep(Math.max(0, 1000 / FPS - (Date.now() - at)));
    }
  })();

  await sleep(1200);
  await main.eval('window.noLuck = true');
  await welcome.click('button', 'Start studying');
  welcome.close();
  await main.has('Can you help me?');
  await sleep(1900);
  await main.click('button', 'Help now');
  const ex = await page((u) => u.includes('view=exercise'));
  await ex.block();
  await ex.has('Submit');
  await main.eval('window.noLuck = false');
  await ex.send('Emulation.setDeviceMetricsOverride', { width: 330, height: 360, deviceScaleFactor: 0, mobile: false });
  panel = ex;
  await sleep(2400);
  await ex.click('label', 'Asia');
  await sleep(1300);
  panel = null;
  await ex.click('button', 'Submit');
  ex.close();
  await sleep(5000);
  filming = false;
  await camera;

  const dir = mkdtempSync(path.join(os.tmpdir(), 'moyu-film-'));
  try {
    const ticks = Math.floor(((frames.at(-1)?.at ?? 0) - frames[0].at) / (1000 / FPS));
    for (let i = 0, f = 0; i <= ticks; i++) {
      while (frames[f + 1] && frames[f + 1].at - frames[0].at <= (i * 1000) / FPS) f++;
      writeFileSync(path.join(dir, `${String(i).padStart(4, '0')}.png`), scene(frames[f].moyu, frames[f].panel));
    }
    const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', path.join(dir, '%04d.png'),
      '-vf', 'split[a][b];[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', file]);
    if (r.status !== 0) throw new Error(`ffmpeg: ${r.error ?? r.stderr}`);
  } finally {
    rmSync(dir, { recursive: true });
  }
}

/** One GIF frame: Moyu bottom left, the panel (if open) beside it. @param {Buffer} moyu @param {Buffer | null} panel */
function scene(moyu, panel) {
  const out = backdrop(838, 478);
  const m = PNG.sync.read(moyu);
  place(out, m, 1, 4, out.height - 4 - m.height);
  if (panel) {
    const p = PNG.sync.read(panel);
    place(out, p, 1, out.width - 10 - p.width, out.height - 14 - p.height);
  }
  return PNG.sync.write(out);
}

/** @type {Record<string, (main: Page) => Promise<Buffer>>} */
const SHOTS = {
  'create-form': async (main) => take(await createForm(main)),
  'create-steps': async (main) => {
    const p = await createForm(main);
    await p.click('button.primary', 'Copy instructions');
    return take(p, 'opened in your browser');
  },
  'import-paste': async (main) => take(await importing(main, '')),
  'import-next': async (main) => take(await importing(main, read('tests/fixtures/long-topic-reply1.md')), 'Answer 1 received'),
  'import-problems': async (main) => {
    const t = JSON.parse(read('src/lib/topics/samples/general-knowledge.json'));
    t.exercises.find((/** @type {any} */ e) => e.type === 'true_false').answer.value = 'maybe';
    return take(await importing(main, JSON.stringify(t)), '1 problem');
  },
  'import-ready': async (main) => {
    const p = await importing(main, waterCycle());
    await p.has('Save to library');
    if (await p.eval("!!document.querySelector('.warn')")) throw new Error('the sample topic has warnings');
    return take(p);
  },
  wardrobe: async (main) => {
    // The same balance on every run.
    await sql(main, "delete from wallet where reason = 'dev'");
    await sql(main, "insert into wallet (delta, reason, at) values (1230, 'dev', '2026-01-01T00:00:00.000Z')");
    const p = await open(main, 'wardrobe', 'Wardrobe');
    if (await p.eval("document.body.innerText.includes('Put back')")) await p.click('footer button', 'Put back');
    await wear(p, 'Room', 'Cozy bedroom');
    await wear(p, 'Hair', 'Long ponytail');
    await wear(p, 'Outfit', 'Knit sweater');
    await wear(p, 'Desk left', 'Desk lamp');
    await wear(p, 'Desk right', 'Mug');
    await p.click('nav button', 'Head');
    await p.has('Headphones');
    const panel = await take(p);
    // Only Moyu: no speech bubble over the desk.
    await main.eval("document.head.insertAdjacentHTML('beforeend', '<style id=shots>.left { display: none }</style>')");
    await main.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
    const moyu = await main.send('Page.captureScreenshot', { format: 'png' });
    await main.eval("document.querySelector('#shots').remove()");
    return sideBySide(Buffer.from(moyu.data, 'base64'), panel);
  },
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const names = process.argv.slice(2);
  const unknown = names.filter((n) => n !== 'moyu' && !SHOTS[n]);
  if (unknown.length) throw new Error(`no such picture: ${unknown.join(', ')} (there are moyu, ${Object.keys(SHOTS).join(', ')})`);
  const main = await connect();
  for (const n of names.length ? names : Object.keys(SHOTS)) {
    const file = path.join(OUT, n === 'moyu' ? 'moyu.gif' : `${n}.png`);
    if (n === 'moyu') await film(main, file);
    else {
      const png = await SHOTS[n](main);
      writeFileSync(file, n === 'wardrobe' ? png : trim(png));
    }
    console.log(`${path.basename(file)} ${Math.round(statSync(file).size / 1024)} KB`);
  }
  main.close();
}
