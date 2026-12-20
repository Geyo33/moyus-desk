# Moyu's Desk — Game Design Spec

Nov 21, 2026 · @Geyo

## Overview

The companion studies one topic at a time and asks for help at natural pauses; after one cycle of exercises it takes an exam, graded on the user's answers. A pass earns points for cosmetics, while a fail earns nothing and leads to a retake built from variants of the missed exercises. Topics, creation, grading and providers are covered in the core spec.

| Decision | Choice |
| --- | --- |
| When it asks | After enough active computer time, at a natural pause; never over fullscreen apps |
| Pull mode | Clicking the companion gives an exercise right away |
| Cycle size | One topic = one cycle: 20 exercises by default, 10–40, set at creation |
| Feedback | None before the exam; answers and explanations come with the results |
| Pass score | 70% by default, weighted by difficulty |
| Fail | No reward; a retake made of variants of the missed exercises |
| Self-grading | None; without a provider, open exercises are left out |
| Rewards | Points scaled by score, milestone unlocks, layered cosmetic slots |
| Topics | One active at a time; a library keeps each topic's progress |

In short: asks (push) and clicks on the companion (pull) both draw exercises from the cycle; after the last one comes the exam; a pass ends the cycle with points, a fail starts a retake of variants of the missed exercises, and the retake ends with its own exam.

Push and pull both feed the same cycle; only a pass ends it, and a fail restarts it as a shorter retake.

## Asking for help

The companion earns the right to ask through active computer time, then waits for a natural pause, so it rarely cuts into focused work. Users who want to go faster can always ask for the next exercise themselves.

Trigger (push):

1. **Build up study time.** A timer runs only while the user is active: input in the last 60 seconds, read from the OS's "seconds since last input". No keystroke or click monitoring, so no special permissions (Windows, macOS, Linux on X11; Wayland needs a fallback).
2. **Become ready.** Once study time reaches the interval (default 15 active minutes, adjustable in settings), the companion is ready to ask.
3. **Wait for a pause.** It asks when input stops for a few seconds after a burst of activity, usually the end of a sentence or a task.
4. **Hold back when it should.** Never while a fullscreen app runs (games, video, presentations), during do-not-disturb, or once the daily cap is reached (default 40 pushes a day; pull mode has no cap).

Pull: clicking the companion and choosing "Help me study" gives the next exercise right away, at any time.

The question bubble offers three choices:

| Choice | What happens |
| --- | --- |
| Help now | The exercise panel opens next to the companion |
| Later | The exercise waits in a queue (up to 3); the companion shows a small badge; while the queue is full, it stops asking |
| Skip | The exercise goes back into the cycle and comes up again later |

Do-not-disturb: "for 1 hour" or "until tomorrow" from the companion's menu. A bubble left unanswered for 2 minutes moves to the queue on its own.

## Study cycle and exam

A cycle goes through every exercise of the topic once, in random order; the exam starts automatically when the last one is answered. Nothing is graded or revealed before then.

- **Cycle size:** the topic's `exercisesPerCycle` (20 by default, 10–40, chosen when the topic is created). A chalkboard on legs at the bottom left of the scene shows answered / total in chalk with a bar under it; during the exam it shows an hourglass and the percentage; with no topic it says 摸鱼. Each room draws its own board; with no room a plain slate shows (2026-12-08).
- **Order:** shuffled, with easier exercises a bit more likely early in the cycle.
- **During the cycle:** the companion acknowledges each answer ("Thanks, noted!") without saying whether it's right. Answers are saved immediately.
- **Exam:** an exam phase the companion works through (6 s per exercise, or 1 s with the setting "Short exam", off by default; bar "Exam n%"), counted only while the companion can be seen (not hidden, not behind fullscreen, menu closed; being away doesn't pause it), resumed after a quit. Grades are saved when it starts; the result shows when it ends. Results arrive at once for auto-only topics, or after the batch request for topics with open exercises (then the companion waits after the phase).
- **Results screen:** score, pass or fail, and every exercise with the user's answer, the right answer, the explanation and, for open answers, the model's feedback.
- **Pass:** score ≥ the topic's pass score (70% by default). The topic is marked completed and can be replayed; a replay uses variants where they exist. A failed replay leads to a retake like any fail: only a pass completes a topic.

## Retakes and series

A failed exam leads to a shorter retake cycle made of variants of the missed exercises, because the original answers were just shown on the results screen. A retake is graded like any exam.

Building a retake:

1. **Missed exercises:** every exercise that scored below its pass mark (auto exercises below 1, open exercises below their `passMark`). Each comes back as one of its unused variants.
2. **Padding:** if fewer than 5 were missed, add variants of correctly answered exercises until the retake has 5.
3. **No variant left:** the original exercise comes back.
4. **Pass score:** same as the full exam. A pass completes the topic and earns the normal reward. A failed retake leads to another retake, built the same way.

Series: when the creation step split the material into parts, the parts appear as one series in the library. Part 2 unlocks once part 1 has been passed at least once (any exam), and so on; a part never locks again once it has been opened, even after a replay or a reset. A part whose previous part is missing (file gone and never studied) or can't be studied (file with errors, or only open exercises with no provider) is open, so nobody gets stuck. Finishing every part of a series is a milestone (see rewards).

## Rewards and shop

Only a passed exam earns points, in proportion to the score and the amount of work; milestones unlock items that can't be bought. Everything in the shop is cosmetic.

Points:

- **Pass:** score × number of exercises graded × 5, rounded. A 20-exercise topic passed at 85% earns 85 points.
- **Perfect score:** +25%, rounded down (a perfect 10-exercise exam earns 62).
- **Retake pass:** same formula on the retake's exercises, whatever round it follows (a retake after a failed replay pays too).
- **Replay of a completed topic:** no points; replays are for practice only.
- **Fail:** nothing.
- **First-pass bonus:** +30 ★, once per profile, on the first exam that ever pays points (any topic), so a first sample pass buys a cheap item. Shown beside the exam's points in the result bubble and the Results view ("+30 ★ first pass"). Profiles that had passed an exam before this rule came in (2026-12-09) don't get it.
- **When:** at reveal (when the result is shown), once per exam. The result bubble shows "+85 ★"; the Results view shows each exam's points. The balance is the sum of the ledger.

Milestones (each unlocks an exclusive item, owned at once, not worn):

- First exam passed (graduation cap)
- First perfect score (on an exam that paid points: first round or retake, not a replay)
- 5, 10 and 25 exams passed (counting exams that paid points: first rounds and retakes, not replays)
- Helped on 7 different days (local dates with an answered exercise)
- A whole series completed: every part passed in a round that paid points (book stack, desk left)

An unlock at exam time adds "New: Grad cap!" to the result bubble. Exams passed before points existed are paid once, and their milestones granted, at the next launch.

The companion's sprite is built from layers, so every item fits one slot:

| Slot | Examples (first art set, 2026-12-07) |
| --- | --- |
| Head | Beanie, baseball cap, headphones, grad cap. Under a hat the hair switches to a flatter version; headphones keep the full hair |
| Hair | Short crop, bob, fluffy side part, long ponytail (a masculine- and a feminine-looking style per tier) |
| Face | Round glasses, square glasses, heart stickers, star glasses |
| Outfit | T-shirt, knit sweater, school blazer |
| Desk left | Pencil cup, desk lamp, desk plant |
| Desk right | Desk cat (grey and silver tabby, milestone), mug; each with an idle loop and a moment |
| Room | Worn-out student room, cozy bedroom, night library |

Prices follow the tiers: Simple 50–80 (basic casual look), Nice 150–250 (cozy student look), Fancy 350–500 (milestone items only, never sold). Rooms sit at the top of their tier. Ideas without art yet show in one "More items soon" box per slot.

Shop and wardrobe are one **Wardrobe** view, opened from the companion's menu (2026-12-06): owned and unowned items side by side, try-on on Moyu, Goals for milestone items. Owned items can be swapped freely.

## Companion

The companion has 9 animation states for v1, each tied to a moment in the cycle, plus a few reactions to clicks and dragging.

| State | When | Animation idea |
| --- | --- | --- |
| Studying | Default during a cycle | Calm reading loop, with moments now and then: turns a page, looks up with the everyday squint, scratches the side of the head cross-eyed with a `?`, twirls the pencil (2026-12-07); a worn desk right item adds its own moment (1 in 3). A moment every 15–45 s |
| Drowsy | No input for 1 minute while studying (study time stops building) | Keeps reading with heavy lids over wall-eyed pupils, slow breathing; any input snaps back to studying |
| Dozing | User idle for 5+ minutes (while studying or idle) | Nods off sitting up, z’s float up. Stays asleep through your input until you click its face, a question comes due, or after about a minute of your activity; wakes with a start |
| Asking | Question bubble is up | Raises hand, speech bubble |
| Noted | Right after an answer | Nods, writes it down |
| Exam | Exam starts | Nervous, writing fast |
| Waiting | Grading in progress or retrying | Taps on the desk, now and then glances at an envelope on it; the waiting bubble says why |
| Passed | Exam passed | Celebrates, holds up a rolled diploma, sparkles |
| Failed | Exam failed | Slumps with a sad mouth, then pats its cheeks and sits back up |

Interactions:

- **Click on the face:** a boop (surprised wobble, a giggle, then the idle look for about 5 s) with a soft pop (setting "Sound on face click", on by default). While dozing it wakes it; during asking, noted and the exam result it opens the menu instead. With the menu open, a click only closes it.
- **Click elsewhere:** opens the menu (Help me study, queue, topics, Wardrobe, do-not-disturb, settings).
- **Drag:** the window moves; the companion looks surprised while held.
- **No active topic:** the companion idles and its bubble invites the user to pick or create one.

Topics: one topic is active at a time. The library lists every topic with its status (new, in progress, retake, completed) and series parts. Switching topic keeps each topic's progress and queue. **Unload** leaves no active topic (progress kept). **Reset** (after a confirm) deletes a topic's round in progress for a clean start; past exam results are kept.

### Character and base design

The companion is a named character with its own personality: a small warm-grey, human-shaped chibi with no hair, clothes or accessories, so every cosmetic shows clearly on it. It looks genderless, so users can picture it however they like through hair and outfits.

| Decision | Choice |
| --- | --- |
| Base body | Warm grey, human-shaped chibi (big head, small slim body, thin arms); slightly square head, smooth (no ears, tuft or antenna); warm grey shading and a dark warm outline so it reads on any wallpaper |
| Face | Googly eyes with a squint (pupils pointing different ways) everyday; heavy lazy lids for dozing; the ω mouth in every expression, opening like a cat mouth (one exception: a small frown while it slumps after a failed exam). Funny, a bit dumb, cute |
| Gender | Genderless; hair items cover feminine and masculine looks |
| View | 3/4 view, drawn directly facing left (no mirroring at export or runtime); light from the top left. The turn shows in the face sitting left of centre. The near arm (screen right) is in front and joined at the shoulder with no outline; the far arm comes from behind the torso. The desk shows its top, front and right side |
| Pose | Always seated at the desk; the desk hides the legs, so outfits cover the upper body |
| Size | 64×64 canvas per frame (character about 40 px tall), placed in the bottom-right corner of a 192×108 scene; shown at a whole number of physical px per sprite px (size steps in `app-shell.md`). A compact mode showing only the 64×64 character comes later |
| Palette | One fixed palette of 26 colours shared by the base and every cosmetic: outline, white (eye whites), skin, 3 warm greys, blush, 4 woods, 2 papers, 12 accents, and the chalkboard green with its dim chalk (added 2026-12-08). Source of truth in the art code, exported as .gpl and .hex |
| Layers | Hands on their own layer above the held item; at most two head angles in v1 (upright, tilted) |
| Layer groups | Sheet groups torso, head (head + face), desk, front (hands and held props), sleeves (mask), fx, with item spots between them. Draw order (back → front): background → hair back → torso → outfit → head → face item → bangs → head item → desk → desk decor → desk action → hands → sleeves → fx, so a raised hand passes in front of a hat. A background cosmetic fills the whole scene (192×108 since 2026-12-06) behind everything; the free left side, which the companion faces, holds room props and the question bubble |
| Anchors | A hidden anchors layer with one marker pixel per anchor per frame (#FF00FF head = crown, #FFFF00 body = torso top centre, #00FFFF hand, reserved). Desk items stand on two fixed desk spots instead. Each cosmetic has its own pivot pixel; the renderer puts the pivot on the anchor, so a cosmetic is drawn once and follows every frame |
| Who draws | Claude, in code (a generator script), for now. A human artist can take over later in Pixelorama with the same layers, palette and anchor format |
| Name | **Moyu** (摸鱼, "touch fish": slacking off). The joke: a slacker named for slacking who keeps asking you for study help. Genderless, easy in English and French. The app is **Moyu's Desk** (desk = the school desk and the desktop). Chosen 2026-11-26 |
| Language | English for the companion's lines and the UI; localization later |
| Vibe | Cozy lo-fi, cute, clumsy and comedic |

The personality shows mostly through animation and bubble lines. Starting ideas for clumsy moments:

- Studying: knocks the coffee over, quietly puts it back
- Noted: writes so hard the pencil snaps
- Dragged: flails; something falls off the desk
- Exam: sweat drop, eraser crumbs everywhere
- Failed: face-down on the book, then a determined sniff
- Passed: jumps in the chair, wobbles, nearly falls

Still open:

- Base variants that add personality without ears or a tuft (eye shape, blush, an idle quirk)
- A character sheet: voice, quirks and catchphrases for bubble lines

## Numbers to tune in playtesting

These are starting values, kept in one config file so they can change without touching the logic.

| Setting | Start value | User can change it? |
| --- | --- | --- |
| Active-time interval before asking | 15 min | Yes (1–60 min; was 10–60 until 2026-12-09) |
| "Active" window | input in the last 60 s | No |
| Pause that triggers the bubble | 3–5 s without input after activity | No |
| Pushes per day | 40 (was 8; raised 2026-11-23) | Yes (1–60, or no daily limit since 2026-12-09) |
| Queue size | 3 | No |
| Bubble timeout before it moves to the queue | 2 min | No |
| Exercises per cycle | 20 (10–40) | At topic creation |
| Pass score | 70% | Per topic |
| Minimum retake size | 5 | No |
| Exam phase length | 6 s per exercise | Short exam: 1 s (added 2026-12-09) |
| Points per exercise at 100% | 5 | No |
| Perfect-score bonus | +25% | No |
| Replay reward | None | No |
| Idle time before dozing | 5 min | No |
