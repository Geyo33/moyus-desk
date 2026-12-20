<script lang="ts">
  // Companion window: the 192×108 scene with the character bottom right. The free left side holds
  // the question bubble, the progress bar and the menu (HTML over the canvas).
  import { onMount } from 'svelte';
  import { Application } from 'pixi.js';
  import { invoke } from '@tauri-apps/api/core';
  import { installCrashLog } from '$lib/crashlog';
  import { emitTo, listen } from '@tauri-apps/api/event';
  import { getCurrentWindow, PhysicalSize } from '@tauri-apps/api/window';
  import { Companion, loadSprites } from '$lib/companion/renderer';
  import { AnimDirector, baseTag, faceAction, isTwin } from '$lib/companion/animation';
  import { hitFace, hitRect, toSprite } from '$lib/companion/hit';
  import { SLOTS, dressPlan, type ItemInfo, type Slot } from '$lib/companion/items';
  import type { Worn } from '$lib/shop/shop';
  import { previewLength, type SheetTag } from '$lib/companion/frames';
  import { CHAR_X, SCENE_H, SCENE_W, charFrameCss, exceededDragThreshold, pickStep, windowLayout } from '$lib/companion/scene';
  import { SizeKeeper } from '$lib/companion/sizeKeeper';
  import { playBoop, playChime } from '$lib/companion/chime';
  import Bubble from '$lib/companion/Bubble.svelte';
  import ResultBubble from '$lib/companion/ResultBubble.svelte';
  import WaitingBubble from '$lib/companion/WaitingBubble.svelte';
  import IntroBubble from '$lib/companion/IntroBubble.svelte';
  import UpdateBubble from '$lib/companion/UpdateBubble.svelte';
  import { Updates } from '$lib/update/updates';
  import { tauriUpdateApi } from '$lib/update/tauriUpdateApi';
  import { UPDATE_FIRST_LOOK_MS, UPDATE_LOOK_MS } from '$lib/config';
  import { Onboarding, type IntroStatus } from '$lib/study/onboarding';
  import { loadPresets, type Preset } from '$lib/providers/presets';
  import { providerFor } from '$lib/providers/registry';
  import { tauriSender } from '$lib/providers/tauriSender';
  import { errorText, providerError } from '$lib/providers/errors';
  import { ProviderError, type LLMProvider } from '$lib/providers/types';
  import { gradeBatch } from '$lib/grading/run';
  import { compareBatch } from '$lib/grading/batchCheck';
  import type { GradeBatch } from '$lib/grading/request';
  import { companionState } from '$lib/study/companionState';
  import ProgressBar from '$lib/companion/ProgressBar.svelte';
  import { boardLabel, type BoardContent } from '$lib/companion/chalk';
  import CompanionMenu from '$lib/companion/CompanionMenu.svelte';
  import { openDb } from '$lib/db/db';
  import { DEFAULT_SETTINGS, loadSettings, saveSetting, type Settings } from '$lib/settings';
  import { StudyController, type Port } from '$lib/study/controller';
  import { bubbleSpotFree, dndLabel, EMPTY_STATUS, failureNotice, studyLabel, type CompanionStatus } from '$lib/study/status';
  import type { TickInput } from '$lib/study/trigger';
  import { EV, type ExerciseAction, type LibraryAction, type PanelView, type ResultsAction, type UpdateAction, type UpdateStatus, type WardrobeAction, type WelcomeAction } from '$lib/panel/protocol';
  import type { TopicFile } from '$lib/topics/library';
  import type { AutoType } from '$lib/topics/schema';

  // Uncaught errors go to the crash log (kind and code locations only).
  installCrashLog((kind, frames) => void invoke('log_crash', { kind, frames }).catch(() => {}));

  let settings = $state<Settings>({ ...DEFAULT_SETTINGS });
  let dpr = $state(window.devicePixelRatio || 1);
  let menuOpen = $state(false);
  let status = $state<CompanionStatus>(EMPTY_STATUS);
  /** Dev bar: study time toward the next ask, updated every tick. */
  let studyTime = $state<{ studyMs: number; intervalMs: number } | null>(null);
  /** Short message in the free left area (e.g. cycle done). */
  let notice = $state('');
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  const dev = import.meta.env.DEV;
  let controller: StudyController | undefined;
  /** The first-launch flow; its intro bubble shows while `intro` is set. */
  let onboarding: Onboarding | undefined;
  let intro = $state<IntroStatus>(null);
  /** The first launch isn't over, also while the panel shows Welcome. */
  let introRunning = $state(true);
  let updates: Updates | undefined;
  let updateStatus = $state<UpdateStatus | null>(null);
  /** Provider presets (static/providers/presets.json); empty if they failed to load. */
  let presets: Preset[] = [];

  // The panel window renders; this window owns the study state and talks to it by events.
  const port: Port = {
    openPanel: (view) => invoke('open_panel', { view }),
    closePanel: () => invoke('close_panel'),
    send: (data) => emitTo('panel', EV.data, data),
    listTopicFiles: () => invoke<TopicFile[]>('list_topic_files'),
    openTopicsFolder: () => invoke('open_topics_folder'),
    focusPanel: () => invoke('focus_panel'),
    isPanelOpen: () => invoke<boolean>('panel_is_open'),
    playChime: async () => {
      await playChime();
    },
    setTrayStatus: (text) => invoke('set_tray_status', { text }),
    showCompanion: () => invoke('show_companion'),
  };

  function showNotice(text: string) {
    notice = text;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => (notice = ''), 4000);
  }

  function setMenu(open: boolean) {
    menuOpen = open;
    controller?.setMenuOpen(open);
  }

  /** Menu and tray commands. A failure shows a short notice (and goes to the console); the companion never crashes on them. */
  function run(f: (c: StudyController) => Promise<unknown>) {
    setMenu(false);
    if (controller)
      f(controller).catch((e) => {
        console.error(e);
        showNotice(failureNotice(e));
      });
  }

  const NOTICES: Record<string, string> = {
    done: 'All done. The exam comes soon',
    exam: 'Taking the exam…',
    completed: 'Topic done. Replay it or pick another',
    waiting: 'Waiting for results',
  };
  const helpMeStudy = () =>
    run(async (c) => {
      const notice = NOTICES[await c.helpMeStudy()];
      if (notice) showNotice(notice);
    });

  /** Clock for the timed states (noted, passed/failed). */
  let nowMs = $state(Date.now());
  /** The card's corner radius (CSS px, as in `.card` below). */
  const CARD_RADIUS = 18;
  // The intro's second bubble ("I'll raise my hand") shows the raised hand.
  const stateName = $derived(intro?.bubble === 2 ? 'asking' : companionState(status.state, nowMs));
  /** What the chalkboard says: a running exam, else the cycle count, else nothing. */
  const boardContent = $derived<BoardContent>(
    status.exam
      ? { kind: 'exam', pct: status.exam.pct }
      : status.progress
        ? { kind: 'cycle', answered: status.progress.answered, total: status.progress.total }
        : null,
  );
  /** Picks the animation tag from the state; see animation.ts. */
  const director = new AnimDirector();
  /** The director's clock: monotonic, so a system clock change can't stretch a pose or a moment. */
  const animNow = () => performance.now();
  /** The tag playing now, for the debug tag. */
  let playingTag = $state('');

  /** Queue badge's top-left in Moyu's frame: x of the desk's left edge, y of the top of the head (hats start at x 14). */
  const BADGE_AT = { x: 1, y: 10 };
  /** Widest a bubble gets, in CSS px. */
  const BUBBLE_MAX_W = 240;

  let error = $state('');
  const scene = $derived(pickStep(settings.size, dpr));
  const win = $derived(windowLayout(settings.size, dpr));
  /** CSS px per sprite px, and the free left side's width. */
  const px = $derived(scene.cssW / SCENE_W);
  const leftW = $derived(CHAR_X * px);
  /** Moyu's frame in CSS px (for the queue badge). */
  const frame = $derived(charFrameCss(px, win.marginCss));
  /** Bubbles stay readable-width on the wide left side of big sizes. */
  const bubbleW = $derived(Math.min(leftW - 14, BUBBLE_MAX_W));
  /** The one-time updates question, when nothing else needs its place. */
  const askUpdates = $derived(!!updateStatus?.ask && !introRunning && bubbleSpotFree(status));
  const dnd = $derived(dndLabel(status.dndUntil, new Date()));

  let host: HTMLDivElement;
  let app: Application | undefined;
  let companion: Companion | undefined;
  /** What Moyu wears (saved + Wardrobe try-on), from the controller; applied once the sprites load. */
  let worn: Worn = {};
  /** items.json from the sprite build. */
  let knownItems: Record<string, ItemInfo> = {};
  /** `tried`: a Wardrobe try-on just put an item in this slot (a desk action item then plays its moment once). */
  function dress(w: Worn, tried?: Slot) {
    worn = w;
    if (!companion) return;
    const plan = dressPlan(w, knownItems);
    for (const slot of SLOTS) if (companion.worn()[slot] !== (plan[slot] ?? undefined)) companion.wear(slot, plan[slot]);
    drive(director.setDeskMoment(plan.deskAction ? (knownItems[plan.deskAction].moment ?? null) : null, animNow()));
    if (tried === 'deskAction' && plan.deskAction) drive(director.itemClick());
  }
  /** Animation tags from the sprite build, for the dev Play menu. */
  let tagNames = $state<string[]>([]);
  let sheetTags: Record<string, SheetTag> = {};

  /** Animation errors already logged (the ticker would repeat one every frame). */
  const animErrorsLogged = new Set<string>();
  /** Logs each distinct animation error once and starts the state afresh, so Moyu never freezes. */
  function animFailed(e: unknown) {
    const msg = String(e);
    if (!animErrorsLogged.has(msg)) console.error('animation:', e);
    animErrorsLogged.add(msg);
    try {
      const tag = director.resync(animNow()) ?? baseTag(stateName);
      // not restarted when already playing: an error every frame would pin it to frame 0
      if (companion && companion.tag !== tag) companion.play(tag);
    } catch {
      // the base tag itself is broken: keep showing the current frame
    }
  }
  function drive(tag: string | null) {
    if (!tag || !companion) return;
    try {
      // a goofy twin swaps in and out on the same frame, so nothing jumps
      companion.play(tag, isTwin(tag, companion.tag));
    } catch (e) {
      animFailed(e);
    }
  }
  // Physical size: keeps the canvas on whole physical pixels at any display scaling.
  const sizeKeeper = new SizeKeeper((w, h) =>
    getCurrentWindow().setSize(new PhysicalSize(w, h)).catch(console.error),
  );

  function layout() {
    if (!app || !companion) return;
    const { phys, cssW, cssH } = scene;
    app.renderer.resize(SCENE_W * phys, SCENE_H * phys, 1);
    app.canvas.style.width = `${cssW}px`;
    app.canvas.style.height = `${cssH}px`;
    app.stage.scale.set(phys);
    sizeKeeper.want(win.physW, win.physH);
  }

  function applySettings(s: Settings) {
    settings = s;
    controller?.setSettings(s);
    invoke('set_always_on_top', { on: s.alwaysOnTop }).catch(console.error);
  }

  /** Called from the status callback. The animation follows stateName (effect below). */
  function onStatus(s: CompanionStatus) {
    status = s;
  }

  // Press + move past a few px = drag (moves the window); press + release in place = click (menu).
  let pressAt: { x: number; y: number } | null = null;
  function onPointerDown(e: PointerEvent) {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button, .menu, .bubble')) return;
    pressAt = { x: e.screenX, y: e.screenY };
  }
  function onPointerMove(e: PointerEvent) {
    if (pressAt && exceededDragThreshold(pressAt, { x: e.screenX, y: e.screenY })) {
      pressAt = null;
      setMenu(false);
      // Through Rust, not startDragging(): it works around a tao bug that can stop all drags.
      invoke('start_drag').catch(console.error);
    }
  }
  /**
   * A click: with the menu open it only closes it; on the face it boops or wakes; on the desk action
   * item it plays its moment (where a face click would boop); elsewhere the menu.
   */
  function onPointerUp(e: PointerEvent) {
    if (!pressAt) return;
    pressAt = null;
    if (menuOpen) return setMenu(false);
    if (!onFace(e)) {
      if (onDeskItem(e) && director.itemClickable()) return drive(director.itemClick());
      return setMenu(true);
    }
    const action = faceAction(stateName);
    if (action === 'menu') return setMenu(true);
    if (action === 'boop') drive(director.faceClick());
    else {
      director.faceClick();
      controller?.wakeUp().catch(console.error);
    }
    if (settings.boopSound) playBoop().catch(console.error);
  }

  function onDeskItem(e: PointerEvent): boolean {
    if (!companion) return false;
    return hitRect(toSprite(e.clientX, e.clientY, win.marginCss, win.marginCss, px), companion.deskItemRect());
  }

  function onFace(e: PointerEvent): boolean {
    if (!companion) return false;
    const p = toSprite(e.clientX, e.clientY, win.marginCss, win.marginCss, px);
    return hitFace(p, companion.current.face, companion.itemHits());
  }

  function openView(view: string) {
    if (view === 'settings') run((c) => c.openSettings());
    else if (view === 'provider') run((c) => c.openProvider());
    else if (view === 'library') run((c) => c.openLibrary());
  }

  function hide() {
    setMenu(false);
    invoke('hide_to_tray').catch(console.error);
  }

  /** Dev: does the chime play while hidden and with no click since launch? Result in the terminal. */
  function chimeTest() {
    hide();
    setTimeout(async () => {
      const state = await playChime().catch((e) => `error ${e}`);
      invoke('dev_log', { msg: `chime: ${state}` }).catch(console.error);
    }, 5000);
  }

  /**
   * Dev: grade tests/fixtures/grading-batch-1.json with the connected provider, compare with the
   * expected table, and save the raw replies and the report in the app data `dev` folder.
   */
  async function gradeTestBatch() {
    setMenu(false);
    showNotice('Batch: grading…');
    const raw: string[] = [];
    const stamp = new Date().toISOString().replace(/[^0-9]/g, '').slice(0, 14);
    try {
      const p = providerFor(settings.provider, presets, tauriSender);
      if (!p) throw providerError('not_configured');
      // Keeps each reply's text (the call and its retry) for the reply file.
      const rec: LLMProvider = {
        id: p.id,
        complete: async (req) => {
          const t = await p.complete(req);
          raw.push(t);
          return t;
        },
      };
      const batch = JSON.parse(await invoke<string>('dev_read_test_batch')) as GradeBatch;
      const report = compareBatch(await gradeBatch(rec, batch));
      const name = `batch-report-${stamp}.txt`;
      await invoke<string>('dev_save_text', { name, text: report.text });
      // The file name only: the full path holds the Windows user name.
      invoke('dev_log', { msg: `batch report: <app data>/dev/${name}` }).catch(console.error);
      showNotice(`Batch: matched ${report.matched}/${report.total}${report.hardCases ? '' : ', hard cases failed'}`);
    } catch (e) {
      showNotice(`Batch failed: ${e instanceof ProviderError ? errorText(e.kind) : String(e)}`);
    } finally {
      if (raw.length) {
        invoke('dev_save_text', { name: `batch-reply-${stamp}.json`, text: JSON.stringify(raw, null, 2) }).catch(console.error);
      }
    }
  }

  function onTrayAction(a: string) {
    if (a === 'help') helpMeStudy();
    else if (a === 'dnd-hour') run((c) => c.setDnd('hour'));
    else if (a === 'dnd-tomorrow') run((c) => c.setDnd('tomorrow'));
    else if (a === 'dnd-off') run((c) => c.setDnd('off'));
  }

  const menuOn = {
    help: helpMeStudy,
    queue: () => run((c) => c.openQueue()),
    topics: () => openView('library'),
    importTopic: () => run((c) => c.openImport()),
    createTopic: () => run((c) => c.openCreate()),
    dnd: (k: 'hour' | 'tomorrow' | 'off') => run((c) => c.setDnd(k)),
    settings: () => openView('settings'),
    update: () => openView('settings'),
    provider: () => openView('provider'),
    hide,
    tryType: (t: AutoType) => run((c) => c.tryType(t)),
    chimeTest,
    wardrobe: () => run((c) => c.openWardrobe()),
    play: (tag: string) => {
      drive(director.preview(tag, animNow(), previewLength(sheetTags, tag)));
      setMenu(false);
    },
    momentNow: () => {
      director.momentNow(animNow());
      setMenu(false);
    },
    gradeBatch: () => {
      gradeTestBatch().catch(console.error);
    },
    addPoints: () => run(async (c) => showNotice(`Balance: ${await c.devAddPoints()} ★`)),
    replayIntro: () => {
      setMenu(false);
      onboarding?.replay().catch(console.error);
    },
  };

  onMount(() => {
    let destroyed = false;
    (async () => {
      try {
        const db = await openDb();
        const s = await loadSettings(db);
        applySettings(s);
        // Without presets no provider can be built: exams then wait with "connect a provider".
        try {
          presets = await loadPresets();
        } catch (e) {
          console.error(e);
        }
        const c = new StudyController(db, port, {
          dev,
          onError: showNotice,
          onStatus,
          onDress: dress,
          onStudyTime: dev ? (d) => (studyTime = d) : undefined,
          provider: () => providerFor(settings.provider, presets, tauriSender),
          onTopicStarted: (source) => void onboarding?.onTopicStarted(source).catch(console.error),
        });
        c.setSettings(s);
        await c.start();
        controller = c;
        const up = new Updates(db, {
          api: tauriUpdateApi(dev),
          now: () => Date.now(),
          whenFree: (f) => c.whenFree(f),
          onStatus: (st) => {
            updateStatus = st;
            emitTo('panel', EV.updateStatus, st).catch(console.error);
          },
        });
        // Moyu works without updates: a failure here never stops the launch.
        await up.start().catch(() => console.error('updates failed'));
        updates = up;
        const ob = new Onboarding(db, {
          controller: c,
          openPanel: (view, back) => invoke('open_panel', { view, back }),
          closePanel: () => invoke('close_panel'),
          send: (data) => emitTo('panel', EV.data, data),
          hasProvider: () => settings.provider !== null,
          askIntervalMin: () => settings.askIntervalMin,
          saveAskInterval: async (min) => applySettings({ ...settings, askIntervalMin: await saveSetting(db, 'askIntervalMin', min) }),
          updates: () => up.status(),
          saveUpdates: (weekly) => up.answer(weekly),
          onStatus: (st) => {
            intro = st;
            introRunning = ob.running;
          },
        });
        await ob.start();
        onboarding = ob;
        introRunning = ob.running;
        const sprites = await loadSprites();
        app = new Application();
        await app.init({ width: SCENE_W, height: SCENE_H, backgroundAlpha: 0, resolution: 1, antialias: false, roundPixels: true });
        if (destroyed) return;
        host.appendChild(app.canvas);
        companion = new Companion(sprites);
        knownItems = sprites.items;
        dress(worn);
        sheetTags = sprites.sheet.tags;
        tagNames = Object.keys(sheetTags);
        companion.onFrame = (c) => (playingTag = c.tag);
        companion.onEnd = (tag) => drive(director.onEnd(tag, animNow()));
        companion.view.position.set(CHAR_X, SCENE_H - 64); // right half, sitting on the bottom edge
        app.stage.addChild(companion.view);
        // Frames change every 90 ms or more: about 30 fps shows them all and halves the GPU work.
        // 31, not 30: Pixi rounds the gap down to whole ms, so 30 would skip to every 3rd 60 Hz frame.
        app.ticker.maxFPS = 31;
        // One throw here would stop Pixi's ticker for good (Moyu frozen): caught, logged once.
        app.ticker.add((t) => {
          try {
            companion?.update(t.deltaMS);
            drive(director.tick(animNow()));
          } catch (e) {
            animFailed(e);
          }
        });
        drive(director.setState(stateName, animNow()));
        companion.setBoard(boardContent);
        layout();
      } catch (e) {
        error = String(e);
        console.error(e);
      }
    })();

    const onResize = () => (dpr = window.devicePixelRatio || 1);
    window.addEventListener('resize', onResize);
    // A popup menu closes when the companion loses focus (click elsewhere on the desktop).
    const onBlur = () => setMenu(false);
    window.addEventListener('blur', onBlur);
    const unlisten = [
      // Moving to a monitor with other scaling doesn't reliably fire 'resize' in WebView2.
      getCurrentWindow().onScaleChanged((e) => (dpr = e.payload.scaleFactor)),
      // Windows resizes the window on a scaling change, sometimes after we did: put our size back.
      getCurrentWindow().onResized((e) => sizeKeeper.resized(e.payload.width, e.payload.height)),
      listen<Settings>('settings-changed', (e) => applySettings(e.payload)),
      listen<string>('open-view', (e) => openView(e.payload)),
      listen('provider-saved', () => controller?.providerSaved().catch(console.error)),
      listen<string>('tray-action', (e) => onTrayAction(e.payload)),
      listen<TickInput>('activity-tick', (e) => controller?.onTick(e.payload).catch(console.error)),
      listen<{ view: PanelView }>(EV.ready, (e) =>
        (e.payload.view === 'welcome' ? onboarding?.onPanelReady() : controller?.onPanelReady(e.payload.view))?.catch(console.error),
      ),
      listen<WelcomeAction>(EV.welcome, (e) => onboarding?.onAction(e.payload).catch(console.error)),
      listen<ExerciseAction>(EV.exercise, (e) => controller?.onExerciseAction(e.payload).catch(console.error)),
      listen<LibraryAction>(EV.library, (e) => controller?.onLibraryAction(e.payload).catch(console.error)),
      listen<ResultsAction>(EV.results, (e) => controller?.onResultsAction(e.payload).catch(console.error)),
      listen<UpdateAction>(EV.updateAction, (e) => updates?.onAction(e.payload).catch(() => console.error('updates failed'))),
      listen<WardrobeAction>(EV.wardrobe, (e) => controller?.onWardrobeAction(e.payload).catch(console.error)),
      listen(EV.closed, () => {
        controller?.onPanelClosed().catch(console.error);
        onboarding?.onPanelClosed().catch(console.error);
      }),
    ];
    const clock = setInterval(() => (nowMs = Date.now()), 500);
    const lookForUpdates = () => void updates?.tick().catch(() => console.error('updates failed'));
    const firstLook = setTimeout(lookForUpdates, UPDATE_FIRST_LOOK_MS);
    const looks = setInterval(lookForUpdates, UPDATE_LOOK_MS);
    return () => {
      destroyed = true;
      clearInterval(clock);
      clearTimeout(firstLook);
      clearInterval(looks);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('blur', onBlur);
      clearTimeout(noticeTimer);
      unlisten.forEach((p) => p.then((f) => f()));
      app?.destroy(true);
    };
  });

  // The companion's animation follows its state.
  // Before the sprites load, the director isn't told yet: onMount gives it the state once the companion exists.
  $effect(() => {
    const s = stateName;
    if (companion) drive(director.setState(s, animNow()));
  });

  // The chalkboard follows the progress (onMount writes it once the companion exists).
  $effect(() => {
    const b = boardContent;
    companion?.setBoard(b);
  });

  // Re-layout when the scale setting or the display scaling changes.
  $effect(() => {
    void scene;
    void win;
    layout();
  });
</script>

<main
  class="card"
  onpointerdown={onPointerDown}
  onpointermove={onPointerMove}
  onpointerup={onPointerUp}
>
  <!-- Rounded like the window, on the same centre (the card's 18 px minus the margin). -->
  <div class="scene" style="left:{win.marginCss}px;top:{win.marginCss}px;border-radius:{Math.max(0, CARD_RADIUS - win.marginCss)}px" bind:this={host}></div>
  <button class="close" title="Hide to tray" onclick={hide}>×</button>
  {#if dev && settings.debugTag}<div class="tag">{stateName} · {playingTag}</div>{/if}
  {#if status.queued > 0}
    <div
      class="badge"
      title="{status.queued} queued"
      style="left:{frame.left + BADGE_AT.x * px}px;top:{frame.top + BADGE_AT.y * px}px"
    >
      {status.queued}
    </div>
  {/if}
  {#if intro && !status.bubble && !status.result && !status.waiting && !menuOpen}
    <div class="left top" style="left:{win.marginCss + 4}px;top:{win.marginCss + 4}px;width:{bubbleW}px">
      <IntroBubble step={intro.bubble} onnext={() => onboarding?.bubbleNext().catch(console.error)} />
    </div>
  {/if}
  {#if status.bubble && !menuOpen}
    <div class="left top" style="left:{win.marginCss + 4}px;top:{win.marginCss + 4}px;width:{bubbleW}px">
      <Bubble lessonTitle={status.bubble.lessonTitle} onaction={(k) => run((c) => c.bubbleAction(k))} />
    </div>
  {/if}
  {#if askUpdates && !menuOpen}
    <div class="left top" style="left:{win.marginCss + 4}px;top:{win.marginCss + 4}px;width:{bubbleW}px">
      <UpdateBubble onanswer={(weekly) => updates?.answer(weekly).catch(() => console.error('updates failed'))} />
    </div>
  {/if}
  {#if status.result && !status.bubble && !menuOpen}
    <div class="left top" style="left:{win.marginCss + 4}px;top:{win.marginCss + 4}px;width:{bubbleW}px">
      <ResultBubble passed={status.result.passed} score={status.result.score} points={status.result.points} bonus={status.result.bonus} unlocked={status.result.unlocked} onopen={() => run((c) => c.openResults())} />
    </div>
  {/if}
  {#if status.waiting && !status.bubble && !status.result && !menuOpen}
    <div class="left top" style="left:{win.marginCss + 4}px;top:{win.marginCss + 4}px;width:{bubbleW}px">
      <WaitingBubble
        waiting={status.waiting}
        {nowMs}
        onretry={() => run((c) => c.retryGrading())}
        onprovider={() => openView('provider')}
      />
    </div>
  {/if}
  <!-- The progress is drawn on the chalkboard in the scene; this says it for screen readers. -->
  <p class="sr-only" aria-live="polite">{boardLabel(boardContent)}</p>
  {#if dev && settings.debugTag && studyTime}
    <div class="left bottom dev" style="left:{win.marginCss + 6}px;bottom:{win.marginCss + 24}px;width:{leftW - 16}px">
      <ProgressBar
        answered={studyTime.studyMs}
        total={studyTime.intervalMs}
        label={studyLabel(studyTime.studyMs, studyTime.intervalMs)}
      />
    </div>
  {/if}
  {#if menuOpen}
    <CompanionMenu queued={status.queued} dndLabel={dnd} {dev} wardrobeDot={status.wardrobeNew} update={updateStatus?.found ?? null} tags={tagNames} on={menuOn} />
  {/if}
  <!-- Over a bubble the notice goes low, so the bubble's buttons stay free. -->
  {#if notice && !menuOpen}<div class="notice" class:low={!!(status.bubble || status.result || status.waiting || intro || askUpdates)}>{notice}</div>{/if}
  {#if error}<div class="error">{error}</div>{/if}
</main>

<style>
  .card {
    position: absolute;
    inset: 0;
    box-sizing: border-box;
    border-radius: 18px;
    background: rgba(250, 247, 255, 0.94);
    /* Drawn as a shadow, not a border, so it takes no layout space. */
    box-shadow: inset 0 0 0 1px rgba(43, 33, 64, 0.18);
    font: 12px/1.3 'Segoe UI', system-ui, sans-serif;
    color: #2b2140;
    user-select: none;
    cursor: grab;
    overflow: hidden;
  }
  .scene {
    position: absolute;
    overflow: hidden;
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .scene :global(canvas) {
    display: block;
    image-rendering: pixelated;
  }
  .left {
    position: absolute;
  }
  .dev {
    opacity: 0.7;
  }
  .close {
    position: absolute;
    top: 6px;
    right: 8px;
    width: 22px;
    height: 22px;
    border: none;
    border-radius: 50%;
    background: transparent;
    color: #2b2140;
    font-size: 16px;
    line-height: 1;
    cursor: pointer;
    opacity: 0.45;
  }
  .close:hover {
    opacity: 1;
    background: rgba(43, 33, 64, 0.08);
  }
  .tag {
    position: absolute;
    top: 6px;
    right: 36px;
    padding: 1px 6px;
    border-radius: 6px;
    background: rgba(43, 33, 64, 0.75);
    color: white;
    font-size: 11px;
  }
  .badge {
    position: absolute;
    min-width: 18px;
    height: 18px;
    padding: 0 4px;
    box-sizing: border-box;
    border-radius: 9px;
    background: #d0505b;
    color: white;
    font-size: 11px;
    font-weight: 600;
    line-height: 18px;
    text-align: center;
  }
  .notice {
    position: absolute;
    z-index: 1;
    left: 16px;
    top: 40px;
    max-width: 150px;
    padding: 6px 10px;
    border-radius: 10px;
    background: white;
    box-shadow: 0 2px 10px rgba(43, 33, 64, 0.2);
  }
  .notice.low {
    top: auto;
    bottom: 16px;
  }
  .error {
    position: absolute;
    left: 10px;
    bottom: 6px;
    right: 10px;
    color: #b0303a;
    font-size: 11px;
  }
</style>
