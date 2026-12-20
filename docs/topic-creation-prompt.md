# Moyu's Desk — Topic Creation Prompt (v2.1)

Nov 21, 2026 · @Geyo

The prompt the app generates when a user creates a topic. Values in `{{DOUBLE_BRACES}}` are filled from the create-topic form; to test the prompt by hand, replace them yourself.

## How to test it

To check the prompt after a change, copy it from below, replace the settings block with your values, paste it into a new chat with your material attached, confirm the coverage check, then check the JSON with the list at the end. Run the same four tests in each chat app you want to check.

| Test | Material | Exercises | What it checks |
| --- | --- | --- | --- |
| 1 | One book chapter | 20 | Normal case: valid file, good variants |
| 2 | Same chapter | 40 | Long output: does it stay valid and complete? |
| 3 | Several chapters, too much for one topic | 20 | Split proposal and one file per part |
| 4 | No material, subject only (e.g. "Spanish A2: preterite vs imperfect") | 20 | Model works from its own knowledge; language topic, accents, open exercises |

Note the results: what failed, and which rule in the prompt should change.

## The prompt

Version 2.1, about 1,700 words. Step 1 is a plain-text coverage check; it waits for your answer only when it proposes a split or lists doubtful facts in the material. Step 2 writes, in each reply, a short answer plan and then one JSON code block. The app takes the JSON block out of the pasted reply. Run it with the model's thinking or reasoning mode on: without it, ChatGPT made real answer-key errors.

The app's file `app/src/lib/topics/creation-prompt-v2.txt` is the source; this block is a copy, kept equal by hand.

```text
You are creating a study topic for "Moyu's Desk", a desktop app where a small companion studies a subject and regularly asks the user to help with an exercise. At the end, the user's answers are graded as the companion's exam. Your job: turn the subject below (and the attached material, if any) into one or more topic files in the exact JSON format described in this message.

=== SETTINGS ===
Subject: {{SUBJECT}}
Level: {{LEVEL}}
Language for prompts, lessons and explanations: {{UI_LANGUAGE}}
Target language (language-learning topics only, otherwise "none"): {{TARGET_LANGUAGE}}
Exercises per topic file: {{EXERCISE_COUNT}}
Pass score: {{PASS_SCORE}}
Open-answer exercises allowed: {{OPEN_ALLOWED}}
Material attached: {{MATERIAL}}

=== STEP 1: COVERAGE CHECK (plain text, no JSON) ===
1. List the learning points this topic must cover, numbered. If material is attached, take them only from the material. Otherwise use your own knowledge of the subject at this level.
2. If material is attached, list every fact in it that looks wrong or out of date (for example a law, figure or rule that has changed since). If there are none, write "No doubtful facts."
3. Decide whether {{EXERCISE_COUNT}} exercises can test every learning point properly: at least one exercise per point, two for the important ones.
4. If they can, write "One topic file is enough."
   If they can't, propose a split into parts. Each part is one topic file with {{EXERCISE_COUNT}} exercises. Give every learning point to exactly one part: if the material treats the same point in several places, it still goes into one part only. Show which learning points go into each part.
5. Stop and wait for my answer only if you proposed a split or listed doubtful facts. I will confirm the split and say, for each doubtful fact, whether to keep it as the material says, correct it, or leave it out. Otherwise continue with step 2 in the same reply.

=== STEP 2: GENERATE (right away when step 1 needs no answer; otherwise after my answer) ===
- Each reply holds one topic file. First write an answer plan in plain text: one line per exercise with its id, the learning point it tests, its correct answer, and the correct answers of its variants. Check the plan against the "No repeats" and "Variants" rules and fix it before writing any JSON.
- Then write the topic file as a single JSON code block (three backticks followed by json), directly in the chat. Never create a file, artifact or canvas, never send the same JSON twice, and write nothing after the code block except the "next" line below.
- If there are several parts, write part 1 and wait until I say "next" before writing part 2, and so on. End each part that has another after it with this line after the code block, with N the next part's number: Say "next" for part N.
- If a file would be too long for one reply, stop after a complete exercise, close the exercises array, add "continues": true as the last top-level key, and close the object so the block is valid JSON. I will say "next" and you will send the remaining exercises in the same format, with the same meta. End that reply with this line after the code block: Say "next" for the rest of this part.

=== FILE FORMAT ===
{
  "format": "moyus-desk/topic",
  "version": 1,
  "meta": {
    "title": "short title",
    "description": "one sentence",
    "level": "{{LEVEL}}",
    "uiLanguage": "ISO 639-1 code, e.g. en",
    "targetLanguage": "ISO 639-1 code, or null",
    "tags": ["2-5 tags"],
    "createdWith": "your model name",
    "sources": ["short description of the material, or 'general knowledge'"]
  },
  "series": { "part": 1, "of": 3 },
  "lessons": [
    { "id": "l1", "title": "...", "summary": "2-4 sentences: what this lesson teaches" }
  ],
  "exercises": [ ... ],
  "session": { "exercisesPerCycle": {{EXERCISE_COUNT}}, "passScore": {{PASS_SCORE}} }
}
Include "series" only when the material is split into parts. Do not include any "id" in meta or series: the app creates them.

Every exercise has these fields:
  "id": "ex-001", "ex-002", ... (unique, in order)
  "lesson": id of the lesson it belongs to
  "type": one of the types below
  "grading": "auto" for every type except "open", which is "llm"
  "difficulty": 1, 2 or 3
  "prompt": the question or instruction, self-contained, at most 600 characters
  "answer": the answer key, shaped by type (below)
  "explanation": 1-2 sentences on why the answer is right
  "variants": 0-2 alternate versions (see rules)

Types and their answer keys:
  mcq        "choices": [3-4 strings], "answer": { "correct": [0-based indexes of every correct choice] }
  true_false "answer": { "value": true or false }
  numeric    "answer": { "value": number, "tolerance": number, "unit": "string or null" }
  short_text "answer": { "accepted": [every acceptable answer], "caseSensitive": false, "accents": true or false }
  cloze      prompt contains one "___" per blank; "answer": { "blanks": [[accepted answers for blank 1], [for blank 2], ...], "accents": true or false }
  ordering   "answer": { "order": [items in the correct order] }   (the app shuffles them)
  matching   "answer": { "pairs": [[left, right], ...] }   (the app shuffles the right side)
  open       "maxWords": number, or "maxChars": number when the answer is written in Chinese, Japanese or Korean; "answer": { "reference": "a model answer", "rubric": [{ "point": "what a good answer does", "weight": 1-3 }], "passMark": 0.5-0.7 }

A variant always has the same type as its exercise. It has the same fields except id, lesson, type, grading, difficulty and variants: so "prompt", "answer", "explanation", plus "choices" for mcq or "maxWords"/"maxChars" for open.

=== RULES ===
Content
- Exactly {{EXERCISE_COUNT}} exercises per file. Every learning point from step 1 assigned to this file is tested at least once.
- If material is attached, use only facts it contains. Never add outside facts. For doubtful facts, do what I said in my answer to step 1.
- Prompts must make sense on their own: the user will not see the material. If an exercise needs a passage, quote it in the prompt. Never mention the material in prompts, choices or explanations (no "according to the course", "in the document", "selon le cours"). You may use facts from figures and tables, but describe them in words: the user can't see them.
- Write prompts, lessons and explanations in {{UI_LANGUAGE}}. Content being learned (words, sentences to translate) is in {{TARGET_LANGUAGE}} when it applies.
Types
- Mix types. Use mostly mcq, true_false, numeric, short_text and cloze; add ordering and matching where they fit naturally.
- numeric: use it for every answer that is a number, a year or a count. Give a tolerance that accepts rounding but not a wrong method. The app accepts the number with or without its unit. Ask only for numbers worth remembering at this level, not details such as a study's sample size or a number the material mentions in passing.
- true_false: one claim per statement. Never join two facts ("and", "because", "which") so that one half could be true and the other false.
- short_text: only for a word or a short phrase (at most about 4 words, or 8 characters in Chinese or Japanese). Translating or writing a whole sentence is "open" when open answers are allowed; otherwise turn it into an mcq.
- ordering: only when exactly one order is correct. For sentences, try the other orders: if any is also grammatical (time phrases and adverbs often move), use mcq instead. Items must not give away their position (no "First", "Then", "Finally", no numbers, no subjects listed in order in the prompt).
- open: only if open answers are allowed, only where writing, translating or explaining is the actual skill, and for at most 20% of exercises. If open answers are not allowed, use no "open" exercises at all. Give 2-4 rubric points that a grader can check one by one.
- mcq: plausible wrong choices, never "all of the above"; vary the position of the correct choice. Use the same neutral wording whether one or several choices are correct ("Which of these...?"); never say or hint how many are correct (no "select every", "choose all", "plusieurs réponses possibles").
- No give-aways: the prompt, the choices and the matching items must not contain or reveal the answer. Don't list the items you then ask to count; don't put the same name or abbreviation on both sides of a matching pair.
- Difficulty: about 40% level 1, 40% level 2, 20% level 3.
No repeats
- No two exercises, variants included, may have the same correct answer, ask for the same form (for example the same verb with the same person), or reuse the same example sentence.
- In a series, this also covers the parts already written.
Answer keys
- Double-check every answer key. A wrong key is the worst possible error.
- A wrong choice must be wrong in standard usage, not only missing from the material. When the language allows several correct forms (two spellings, two synonyms, two constructions), accept all of them, or choose another example that has only one correct form.
- cloze and short_text: list every word or form that makes the answer correct (synonyms, with and without article, standard alternative spellings). If too many fit, rewrite the sentence so that only a few do. List only forms that are actually correct. The app ignores letter case, extra spaces, final punctuation and the apostrophe style, so don't list variants of those. Set "accents": true when accents are part of what is learned.
Variants
- Give 1-2 variants to at least 70% of exercises.
- A variant tests exactly the same learning point as its exercise, with another example and a different correct answer: another sentence, other numbers, another word, other items. Asking another fact from the same lesson does not count; neither does reordering the choices or rephrasing the same question. A matching variant may reuse the prompt text, but not the items.
- If material is attached, a variant may use a new example, but its answer must follow from what the material teaches. Never take an answer from facts outside it, such as a study result it doesn't give; if no variant can be made that way, give fewer variants.
- Each variant has its own answer key and explanation.

Start with step 1 now.
```

## Fix prompt

Sent in the same chat when the validator finds errors; the app fills `{{ERRORS}}` with one line per problem. For testing, write the lines yourself.

```text
The topic file you sent has errors. Fix only these, keep everything else the same, and send the complete corrected file again as a single JSON code block with no text before or after it.

{{ERRORS}}
```

Example error lines:

```text
- ex-007: answer.correct is [3] but there are only 3 choices (indexes 0-2).
- ex-012: type "open" has no rubric.
- ex-015, variant 1: same correct answer as the original exercise.
- File has 18 exercises; 20 were asked.
```

## What to check in the output

The app's validator finds the errors in the file itself when you import it. The rest needs a person: is it right, and is it a good topic?

Coverage check:

- [ ] The learning points match the material (nothing invented, nothing big missing)
- [ ] With too much material, it proposes a split instead of cramming
- [ ] Facts in the material that look wrong or outdated are listed, and it waits for your answer
- [ ] It waits for your OK only when it proposes a split; with one file it writes the JSON right away

File:

- [ ] An answer plan, then valid JSON in one code block, with nothing after it
- [ ] Exactly the number of exercises asked
- [ ] No `id` in meta or series; `series` only when split
- [ ] A mix of types and difficulties close to the rules
- [ ] No `open` exercises when they weren't allowed

Quality (spot-check 10 exercises):

- [ ] Every answer key is right
- [ ] Prompts make sense without the material
- [ ] Variants test the same point with a different answer, not a reworded copy
- [ ] No correct answer repeated across exercises or variants, or across the parts of a series
- [ ] Each variant retests the same point as its exercise, with other items
- [ ] No prompt mentions the material, hints how many choices are correct, or gives the answer away
- [ ] Cloze and short\_text keys list every correct form and no wrong one; no correct form is used as a wrong choice
- [ ] Short\_text is only a word or short phrase; whole sentences are open or mcq
- [ ] Ordering exercises have exactly one valid order, and the items don't give it away
- [ ] `short_text` lists all reasonable forms; accents set for language topics
- [ ] Rubrics on open exercises can be checked point by point

When something fails, change the rule in the prompt that should have prevented it and note the change in this doc, as below.

## Changes in v1

Made on 2026-11-21 after Claude Opus 5.5 runs 1 (20 exercises) and 2 (40 exercises). Both files were valid with every answer key correct.

| Problem seen | Rule added |
| --- | --- |
| Run 2 created a downloadable file and also pasted the code block | Write the JSON in the chat only; no file, artifact or canvas; never send it twice |
| An ordering exercise had two valid orders (« Je ne devrais pas… » / « Je devrais ne pas… ») | Ordering only when exactly one order is correct; items must not reveal their position |
| The same answer appeared in two exercises (e.g. passerions in ex-003 and ex-006) | No repeated correct answer or form across exercises and variants |

Watching, no change yet: run 2's difficulty mix was 35/35/30 instead of 40/40/20.

## Changes in v2

Made on 2026-11-22 after the v1 runs in ChatGPT (GPT-6): runs 1–2 with thinking off, runs 3–4 with thinking on (medium), plus Claude runs 3–4. Format stays version 1; the only additions are `maxChars` for open answers in Chinese, Japanese or Korean and an `accents` flag on cloze keys.

| Problem seen | Rule added or changed |
| --- | --- |
| An mcq exercise had a true\_false variant (Claude run 3) | A variant always has the same type as its exercise |
| "Select every…", "plusieurs réponses possibles" told the user how many choices were right | Same neutral wording for single and multiple answers; never hint the count |
| The same point came back in several parts of a series (both models, run 3) | No-repeat rule covers earlier parts; every learning point goes to exactly one part |
| Cloze blanks rejected a second valid word (tiers/bénéficiaire, 尽管, essayerais) | List every correct form, or rewrite so only a few fit |
| "Selon le cours" everywhere; possibly outdated facts kept silently (course from about 2010) | Step 1 lists doubtful facts and waits for the user; prompts never mention the material |
| A year was asked as short\_text | Numbers, years and counts use numeric |
| Ordering exercises had a second valid order (Chinese, both models) | For sentences, try the other orders; if one is also grammatical, use mcq |
| "Il payerait" marked wrong, though correct French | A wrong choice must be wrong in standard usage, not only absent from the material |
| Answers repeated many times (ferions ×3, 一边…一边 in an exercise and both variants) | An answer plan before the JSON, checked against the no-repeat and variant rules |
| "acheterais" accepted as a correct spelling | List only forms that are actually correct |
| Variants tested another fact of the lesson; matching variants reused the same verbs | A variant retests exactly the same point with other items; matching may reuse only the prompt text |
| Answers given away (listing three documents, then asking how many) | No give-aways in prompts, choices or matching items |
| Sentence translations as short\_text missed natural answers despite 15–18 listed forms | short\_text only for a word or short phrase; sentences are open, or mcq |
| "50–80 Chinese characters" with maxWords 120 | `maxChars` for open answers in Chinese, Japanese or Korean |
| Accepted lists repeated each answer with and without 。 or with ' and ’ | The app ignores case, extra spaces, final punctuation and apostrophe style; the prompt says so |

Model advice: with thinking off, ChatGPT made real answer-key errors; with thinking on it matched Claude on format and flow, with a few more repeats. The app recommends the thinking or reasoning mode when it hands the prompt over.

v2 tested on 2026-11-22 in Claude Opus 5.5 only (both models had performed at the same level): test 1 (conditionnel, 20 exercises) and test 4 (Chinese, open allowed). Both files valid, difficulty 8/8/4, variants 90% and 100%, every answer key right, no repeated answers, no mention of the material, every variant on the same point, sentence-level ordering replaced by dialogue lines with one valid order, maxChars and the cloze accents flag used. Small leftovers: a multi-select mcq says "Which of these forms are…" while single ones say "Which is…" (the verb gives the count away); one distractor stands out ("jusqu'à midi" among "7 h"); one time-expression variant drifts from 差 to a plain clock time.

## Changes in v2.1

Made on 2026-12-08 after making a real series (Memory from OpenStax *Psychology 2e*, Claude Opus 5.5). Format unchanged.

| Problem seen | Rule added or changed |
| --- | --- |
| A variant's answer came from outside the material (Loftus and Palmer: "bumped") | With material attached, a variant may use a new example, but its answer must follow from what the material teaches; otherwise fewer variants |
| Six variants tested another fact of the lesson | No change: the v2 rule already says so; watch |
| An explanation pointed at a figure ("an arrow") | Facts from figures and tables are fine, described in words: the user can't see them |
| A true/false statement held two claims | One claim per statement |
| Low-value trivia numerics | Ask only for numbers worth remembering at this level |
| The Create view didn't say to type "next" | A reply with more to come ends with a line: Say "next" for part N (or for the rest of this part) |

v2.1 has not been through the four tests above yet.
