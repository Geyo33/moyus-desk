# Moyu's Desk — App Shell & Tech Stack

Nov 21, 2026 · @Geyo

## Overview

The app is a Tauri 2 desktop app: a small Rust core for everything that touches the operating system, and a TypeScript web UI for the companion and its panels. All data stays on the user's computer in one SQLite database; the only network traffic is to the model provider the user chose, the update check (weekly, or on a click) and the download of an update the user installs (§ Updates).

| Layer | Choice | Why |
| --- | --- | --- |
| App framework | Tauri 2 | Transparent, frameless, always-on-top windows; small installers (a few MB vs \~100 MB for Electron); Windows, macOS, Linux |
| OS-facing core | Rust | Idle time, fullscreen detection, keychain, file access, outgoing HTTP |
| UI | TypeScript + Svelte | Panels, menus, forms; Svelte, chosen for its small footprint in an always-running window |
| Companion rendering | PixiJS | Sprite sheets, layered cosmetics, smooth animation in a canvas |
| Pixel art | Generator script (Claude) now; Pixelorama if a human artist takes over | Layers come as PNG frames from any source; a build step makes the sprite sheet + JSON (tags, timings, per-frame anchors read from a marker layer) that PixiJS reads, and checks the palette. Aseprite is paid; Pixelorama is free but has no JSON export |
| Schemas | Zod | One definition for the topic file, the validator and the fix prompt |
| Storage | SQLite | One local file; progress, answers, points, inventory, settings |
| Secrets | OS keychain | Provider keys and sign-in tokens never sit in plain files. No name or email from the sign-in is kept |

## Architecture

The web UI holds the game and the screens; the Rust core does what a web page can't (watch activity, store secrets, make network calls without CORS limits, manage the window). Topics come in from the user's chat app by paste or file; model calls go out through the Rust HTTP client.

In short: the web UI (Svelte screens and the PixiJS companion) talks to the Rust core over Tauri IPC; the Rust core alone talks to the outside: the OS (idle time, fullscreen, window order), the keychain, the topics folder and the model providers.

- **Provider calls go through Rust.** Browsers block many direct API calls from a web page (CORS), and keys shouldn't live in the UI. The provider layer asks the Rust side to send the request; Rust reads the key from the keychain and makes the call with `reqwest` (not Tauri's http plugin: its fetch runs in the webview, which would need the key there). The key is stored together with its base URL, so it only ever goes to the URL it was saved with; the UI sends a relative path, never a URL (2026-12-04).
- **Activity ticks flow up.** Every second Rust samples idle time and fullscreen state, steps the companion back while a fullscreen app is in front, and emits a raw `activity-tick` (idle ms, fullscreen, stepped back, hidden). The game logic turns ticks into study time and decides when to ask.
- **One database.** Game state is written through Tauri's sql plugin (SQLite). The UI never keeps important state only in memory.

- **Sign in with ChatGPT runs in Rust.** Rust opens the system browser, catches the callback on a one-shot loopback listener (`127.0.0.1`, PKCE), exchanges and refreshes tokens, and keeps them in the keychain (split over several entries: Windows allows 1280 characters per entry). The UI only sees "signed in / not eligible / signed out". Details: Core Spec § Provider layer.

Tauri plugins used: window-state, autostart, single-instance, sql, opener (key pages, sign-in browser), clipboard-manager (paste and copy on a click), dialog (open and save files), updater (release builds only). (deep-link was planned for the Sign in with ChatGPT callback; OpenAI requires a loopback redirect, so it isn't needed.) All are official ([plugin list](https://github.com/tauri-apps/plugins-workspace)).

## Local data

Everything lives in one SQLite file in the OS's app-data folder, except secrets (keychain) and sprite assets (bundled with the app). Each answer is written the moment it's given, so a crash or shutdown never loses progress.

**Crash log** (2026-12-09): `crash.log` in the same folder gets one line per Rust panic or uncaught frontend error: UTC time, app version, window, error kind and code locations (Rust `file:line`, bundle `file:line:col`). Never a message, topic text, answer, key or absolute path. 256 KB, then it moves to `crash.old.log`; at most 20 lines per run. Nothing is sent anywhere: someone reporting a bug can choose to attach the file.

| Table | Holds | Key columns |
| --- | --- | --- |
| `topics` | Imported topics, answer keys encoded | id, title, source (`builtin:<name>` or the file name in the topics folder), file\_hash, series\_id, series\_part, status (new / in progress / retake / completed), json, imported\_at |
| `cycles` | One row per study cycle, retake or replay | id, topic\_id, kind (first / retake / replay), started\_at, finished\_at |
| `cycle_items` | The exercises drawn for a cycle, in order | cycle\_id, exercise\_id, variant\_index, position, state (pending / shown / queued / answered; shown = on screen now), queued\_at |
| `answers` | The user's answers | cycle\_id, exercise\_id, variant\_index, answer\_json, answered\_at |
| `exams` | Grading result per cycle | cycle\_id, status (grading / waiting / done), score, passed, points, graded\_at; exam\_ms, revealed\_at, seen\_at, topic\_json (0002); attempts, next\_retry\_at, last\_error (error kind only) (0003) |
| `exam_items` | Per-exercise result | exam\_id, exercise\_id, score, feedback, points (credit per rubric point); pending (the model hasn't graded it yet), passed (its own pass: open items against passMark) (0003) |
| `wallet` | Points ledger (earned and spent) | id, delta, reason (exam / dev / buy), at; exam\_id (unique: an exam pays once), item\_id (0004) |
| `inventory` | Owned and equipped items | item\_id, owned\_at, equipped |
| `milestones` | Unlocked milestones | milestone\_id, unlocked\_at; exam\_id (the exam that unlocked it, null otherwise) (0004) |
| `activity_days` | Days the user helped, for the 7-day milestone | date |
| `import_draft` | A long topic waiting for its next reply on the Import screen (one row) | id (always 1), json (the replies merged so far, plain), updated\_at (0005) |
| `settings` | App settings | key, value |

- **Used variants are derived, not stored:** a variant counts as used if it appears in any `cycle_items` row for that topic.
- **Points are a ledger:** the balance is the sum of `wallet.delta`, so a bug can't silently overwrite it.
- **Schema migrations:** numbered SQL files run at startup.
- **Export / import of the whole profile** (planned): one file, for backups and moving to another computer.

## Window and desktop integration

The companion lives in one small, transparent, always-on-top window; panels open in a second window beside it. A tray icon keeps the app reachable when the companion is hidden.

Companion window:

- **Look:** frameless and transparent, with a rounded card behind the companion. Draggable anywhere on the card.
- **Size:** pixel art only looks crisp at a whole number of *physical* pixels per sprite pixel, so sizes are steps instead of free resizing. The scene is 192×108 sprite pixels with the character's 64×64 frame in the bottom-right corner, facing left (changed from 128×72 on 2026-12-06: Moyu smaller, more room for backgrounds). Settings offers every step whose scene is 240–700 CSS px wide, named Small, Medium, Large… with the window size: at 100 % 384 and 576 px wide; at 125 % 307, 461 and 614 px. The 240 minimum keeps a free left side of at least 160×135 CSS px for the question bubble; smaller windows wait for the compact mode. The saved size is CSS px per sprite px, so on a screen with other scaling the nearest step is used; default 2 (384 px wide at 100 %; Small at 125 %). The old ×3/×4 setting maps to size 2/3. Bubbles are at most 240 CSS px wide. Never cropped; a compact mode (character only, 64×64) comes later. The scene's corners are rounded in CSS like the window (radius 18 px minus the margin).
- **Progress chalkboard** (2026-12-08): the cycle and exam progress are drawn in the scene, not as HTML. Each background item has a scene-sized `board` part with `area` (writing rectangle, scene px) and `chalk` (`ink`, `dim`); `companion.json` has the default `board` (no room) and `chalkFont` (white glyph strip: digits, `/`, `%`, the exam `hourglass`, and 摸鱼 at 11 px). Draw order: `item:background`, `board`, `chalk`, then the rest. `src/lib/companion/chalk.ts` lays it out (mirrored in `tools/chalk.mjs` for review renders); the renderer tints the glyphs and draws the bar. A visually hidden line repeats the progress for screen readers.
- **Always on top:** on by default, can be turned off. When a fullscreen app on the same monitor is in front, the window steps back: it goes to the bottom of the z-order without taking focus, then returns to the top when fullscreen ends. An open panel follows the same z-order. Hiding instead looked the same in testing, so send-to-back stays (simpler).
- **Position:** remembered per monitor (window-state plugin). If that monitor is gone at launch, the window moves to the main screen.
- **Fullscreen detection** (tested with a window prototype): every second, check whether the foreground window covers its whole monitor and sits on the companion's monitor. A maximized window with a title bar never counts (it spills a few px past the edges, so on a monitor without a taskbar it covers it). Ignore the desktop, the taskbar and the app's own windows (keep the previous state while they are in front). `SHQueryUserNotificationState` is only a backup for exclusive D3D fullscreen and presentation mode: it reported only "busy" for YouTube, a Unity game and an SDL game. Only clearing always-on-top is not enough: it leaves the window above the fullscreen app.

Panel window (exercise, results, Wardrobe, library, import, settings, provider):

- **Placement:** opens next to the companion, on whichever side has more screen space; about 380 × 460 px.
- **One at a time:** opening a panel replaces the current one. Closing it never closes the companion.
- **Import:** steps Paste → Check → Save. Paste button, Ctrl+V, a dropped file or Open file…; problems listed by exercise id with a fix prompt to copy; a preview with no answers; the topic is saved as a new file in the topics folder (`.json` for the user's own topics; `.moyu`, encoded, for shared ones). Opened from the library (Import topic…) and the companion menu. A series is collected on one card (✓ / problems with Fix… / waiting per part), previewed as a whole and saved in one go; the library offers "Resume import (2 of 3)" while one waits. Shared files come in the same way and show "Shared topic"; the library's share icon saves a topic or a whole series as one `.moyu` file.
- **Library series card:** one card per series with a track (1 ✓ · 2 in progress · 3 🔒) and every part inside with its own buttons; a locked part says "Pass part K first", a missing one "Part K missing".
- **Library card layout** (2026-12-08): the bottom row holds only Study, Results and Unload. Top right: a share icon (topics and series cards, not single parts) and a ⋯ menu with the rare actions (Reset progress…, Remove from library…; later card actions go there too). ⋯ shows only when its menu has items; one menu open at a time, closed by a pick, an outside click, Escape or any library action; it opens upward when there's no room below.

Desktop integration:

| Feature | Behaviour | Default |
| --- | --- | --- |
| Tray icon | Menu: show/hide companion, Help me study, do-not-disturb, settings, quit. The tooltip says what Moyu is doing | On |
| Close button | Hides the companion to the tray; quitting is in the tray menu | — |
| Launch at startup | autostart plugin; asked in first launch, toggle in Settings (release builds only) | Off |
| Single instance | Opening the app again just shows the companion | On |
| OS notifications (planned) | A question while the companion is hidden | Off |
| Keyboard shortcut (planned) | Global shortcut for Help me study | None set |
| Updates | Signed in-app updates, installed only on a click (§ Updates) | Check weekly |

## Updates

Moyu finds and installs its own updates, but only with the person's knowledge and only on a click (2026-12-20).

- **Source:** `latest.json` on the public repo's latest GitHub release. The request holds no version, id or other user value; its User-Agent names the updater plugin only.
- **Being told first:** no automatic check runs until the person has confirmed the Welcome tick, changed the tick in Settings, or answered a one-time bubble: "I'll look for updates once a week. OK?" [OK] [Turn off]. The bubble is for people who never saw the Welcome tick (they came from 0.1.0, or started a topic another way) and waits until nothing else uses its place.
- **When:** 7 days after the last check that worked, looked at 30 s after start and then every hour. A failed automatic check is silent and tried again after 24 h or at the next start. "Check now" in Settings always checks and says what happened.
- **Showing it:** the menu gets "Update to 0.2.1…", which opens Settings. There: version, link to the release notes, Install and restart. No bubble and no OS notification. A found version is remembered across restarts.
- **Installing:** looks again, downloads, verifies the signature, then starts the installer, which shows a progress bar only and starts Moyu again. Refused while an exercise, Import, Create or Provider is open or an exam runs, at the click and again after the download. The companion's position is saved first. App data isn't touched.
- **Safety:** updates are signed, and the signature names its version (`requireSignedVersion`), so an old installer can't be offered as a new one. Versions are plain `1.2.3`.
- **Who does what:** Rust (`updates.rs`) checks, downloads and installs; the companion window (`lib/update/updates.ts`) decides when, and keeps the state in one `settings` row. Dev builds never check.

**Licenses:** Settings also shows the version, a link to the source, and Licenses: `THIRD-PARTY-NOTICES.txt`, bundled with the app, written by `npm run notices` from the Rust and npm packages that ship. A test fails when the packages change and the file doesn't.

## First launch

The first launch gets the companion studying within a minute, without requiring any AI setup: a built-in sample topic works offline, and connecting a provider is offered but skippable. Moyu keeps its name (it isn't renamable).

1. **Meet the companion.** Moyu introduces itself in four bubbles, each with one button: hello; it will raise its hand to ask for help ("really an exercise for you", hand raised); after a while it takes an exam built from the answers and a pass earns ★ for its wardrobe; "what should I study first?" [Pick a topic].
2. **Welcome view** (panel, three steps, Next/Back):
   1. **A first topic.** One card per built-in sample (a series is one card for its part 1), plus *Make my own with an AI chat…* (Create view) and *Import a file…* (Import view). A topic saved there comes back to Welcome, selected, on step 2.
   2. **AI grading (optional).** Sign in with ChatGPT or an API key (the Provider view, with a way back), or *Skip for now*. The screen says it's only needed for written answers, and what is sent (exercise texts and answers, nothing about the user).
   3. **Preferences.** Launch at startup (off by default; release builds only), how often it asks (15 active minutes by default), weekly update checks (on by default).
3. **First exercise right away.** *Start studying* starts the topic, closes the panel, and the companion asks its first question at once instead of waiting for the timer.

Who sees it: a stored `onboarded` setting, set at *Start studying*. On a database that already holds topics, rounds, exams or points, it is set silently on first run, so people who install a newer version over an old one never see the flow (they get the updates question instead, § Updates). Quitting before the end starts the flow again at the next launch; closing the panel mid-flow brings back the last bubble. Starting a topic from the library during the intro also ends it. Once done, it never plays again (a later launch with no topic shows no bubble).

Built-in sample topics:

- **General knowledge** and **Spanish basics** (10 exercises each, auto types only, with variants, offline).
- **Chinese conversation (B1)**: 20 exercises, 2 open. Without a provider it plays the other 18 (auto-only mode); its card says so.
- **The Solar System**: a 3-part series (10 auto exercises each) with the usual unlock rule and the series milestone.
- **First points:** the first exam ever passed earns a one-time +30 ★ bonus on top of its points (game-design spec § Rewards), so a first sample pass buys a cheap item, which is how the user discovers the shop.

## Exercise panel

Every exercise type is answered inside the 380 × 460 px panel, fully usable with the keyboard; the panel shows the lesson title, the prompt, the answer control, and Submit / Later / Skip.

| Type | How the user answers | Keyboard |
| --- | --- | --- |
| `mcq` | Always checkboxes, so the screen never tells how many choices are right | 1–9 toggle, Enter to submit |
| `true_false` | Two large buttons that select; Submit sends | T / F select, Enter to submit |
| `numeric` | Number field with the unit shown beside it | Type, Enter |
| `short_text` | One-line text field | Type, Enter |
| `cloze` | The sentence with inline fields for each blank | Tab between blanks; Enter goes to the next empty blank, and submits once all are filled |
| `ordering` | Cards with ↑/↓ buttons (no drag) | ↑/↓ move focus, Alt+↑/↓ moves the focused card |
| `matching` | Two columns; pick a left item then a right item to link them (same number on both); picking a linked item unlinks it | Arrows + Enter |
| `open` | Multi-line text box with a live word count against the limit | Ctrl+Enter to submit |

- **Accents and special characters:** language topics show a small row of the target language's accented letters under text fields, since many keyboards can't type them easily.
- **Long prompts:** the panel scrolls; prompts over \~600 characters are flagged as a warning at import.
- **No feedback on submit:** the panel closes and the companion plays its "Noted" animation, as the game-design spec says.

## History and stats

Planned, not built yet: a "Progress" panel shows what the companion has studied and how it did, built entirely from the local tables; nothing is sent anywhere.

- **Exam history:** date, topic, kind (first, retake, replay), score, pass or fail, points. Opening an exam shows its results screen again.
- **Per topic:** status, best score, number of attempts, and the exercises missed most often (useful when picking what to restudy).
- **Overall:** exams passed, current points, items owned, milestones unlocked, days helped.
- **Series:** progress through the parts, shown as a simple track (part 1 ✓, part 2 in progress, part 3 locked).

## Platform notes and risks

The biggest risks are the art workload of layered cosmetics and Linux on Wayland; the rest are known costs (code signing) or are contained behind an interface.

| Risk | Why it matters | Mitigation |
| --- | --- | --- |
| Cosmetics × animation frames | Drawing every item for every frame of 8 animations multiplies the art work | Each animation frame stores anchor points (head, body) in its JSON; every item is one static sprite placed on an anchor or desk spot. Outfit sleeves are a per-frame grey mask from the generator, recoloured once per outfit |
| Linux on Wayland | No common way to read idle time; always-on-top and window positioning are limited | Ship Windows first, macOS and Linux later; on Wayland fall back to a plain timer and skip "pause" detection |
| Fullscreen detection | No cross-platform API; needs per-OS code in Rust | Start with Windows; if detection fails, the daily cap and do-not-disturb still protect the user |
| Transparent window on macOS | Tauri needs its macOS private-API option for transparency, which rules out the Mac App Store | Distribute directly (download or Homebrew), not through the App Store |
| Code signing | Unsigned apps trigger SmartScreen (Windows) and Gatekeeper (macOS) warnings | Windows releases are unsigned for now, and the README explains the warnings. The target is SignPath's free plan for open-source projects; no paid certificate. An Apple Developer account only when macOS ships |
| Sign in with ChatGPT is a preview | Terms or flow may change | It's one implementation of the provider interface; API keys keep working if it changes |
| Prompt quality across chat apps | Different models follow the topic prompt differently | Strict validator + fix prompts; test the prompt on Claude, ChatGPT and Gemini before each release |

## Windows installer and releases

**Installer** (2026-12-09): NSIS only, per-user (no admin), WebView2 bootstrapper embedded (it still downloads the runtime, only on machines without it); installer about 6 MB. It isn't signed (SmartScreen: "More info → Run anyway"). Installing a newer version over an older one offers "Uninstall before installing" (the default: runs the old uninstaller, whose "Delete the application data" box must stay unticked) or "Do not uninstall" (installs over the top, the simpler choice). Both close a running app after asking and keep the install folder and all data, but uninstalling first also turns off starting with Windows. Uninstall keeps the data folders unless that box is ticked, and never touches keychain entries.

**Releases** (2026-12-20): pushing a `v1.2.3` tag makes GitHub build the installer from the public code and run every check. A second job, the only one that can use the update key, signs the installer for the updater and makes a draft release with `MoyusDesk_<version>_x64-setup.exe`, `latest.json` and that version's notes from `CHANGELOG.md`. A person tries the draft, then publishes it. A bad release is fixed by a higher version; people who already updated don't go back.
