# Moyu's Desk — Core Spec: Topics, Creation & Grading

Nov 21, 2026 · @Geyo

## Overview

The app works with whatever AI access the user already has: topics are made in the user's own chat app, and grading happens inside the app, in one batch, at exam time. This spec covers the core that everything else depends on: the topic file, how topics get created, how answers get graded, and how the app talks to model providers. Game design (triggers, rewards, shop, companion behaviour) is in the game-design spec.

The core loop: the user picks a topic → the companion studies and, from time to time, asks the user for help with an exercise → answers are stored → when the progress bar is full, the companion takes its exam → the stored answers are graded → pass or fail → reward points → cosmetics shop.

| Decision | Choice | Why |
| --- | --- | --- |
| Topic format | One JSON format; each exercise is graded `auto` (code) or `llm` (model) | Auto-only topics work offline and can be shared freely; open answers stay possible |
| Topic creation | In the user's own chat app (Claude, ChatGPT, any), driven by a prompt the app generates and a validator on import | The heavy, occasional task uses the subscription the user already pays for, with attachments |
| Grading | Always inside the app, batched at exam time | No copy-paste at exam time; one request per exam keeps cost and rate limits low |
| Model access | Sign in with ChatGPT, or one generic API-key slot for any OpenAI-compatible provider | Only OpenAI lets third-party apps use a consumer plan; everyone else needs a key |
| Fallback | Topics with open exercises play auto-only until a provider is connected | The app stays usable with no provider at all |
| Local models | Supported through the custom endpoint, never required | Not every user can run one |
| MCP server | Later, optional | Overkill for the core flows |

## Topic file format

A topic is one JSON file: metadata, short lesson summaries, and a list of exercises, each with its own grading mode and answer key. A topic whose exercises are all `auto` is marked **self-contained**: it needs no account, works offline and can be shared as is.

Top-level fields:

| Field | Content |
| --- | --- |
| `format`, `version` | `"moyus-desk/topic"`, `1`; lets later versions migrate old files. The pre-rename id `"desktop-student/topic"` is still read |
| `meta` | id, title, description, level, `uiLanguage` (language of instructions), `targetLanguage` (for language topics), tags, author, `createdWith` (e.g. Claude, ChatGPT), date, `sources` (what the material was based on) |
| `series` | optional `{ id, part, of }` when the material was split into several topics; the next part unlocks once the previous one is passed. `part` must be ≤ `of`; with `of` 1 the field is dropped (a plain topic) |
| `lessons` | id, title, 2–4 sentence summary. Summaries can quote answers, so they show only in the library and the results after the exam; during the cycle the companion shows just the lesson title it's "reading" |
| `exercises` | the list below; each points to a lesson |
| `session` | `exercisesPerCycle` (10–40, default 20, chosen at creation) and `passScore` (default 0.7). Dev builds only: the built-in "Dev quick check" topic uses 5 |

Exercise types:

| Type | Grading | Answer key |
| --- | --- | --- |
| `mcq` | auto | index or indexes of the correct choices; multi-select gets partial credit. Every mcq is shown with checkboxes, so the screen never tells how many choices are right |
| `true_false` | auto | boolean |
| `numeric` | auto | value, tolerance, optional unit; the answer counts with or without the unit; `.` or `,` is the decimal point and either may group digits in threes (`1,000` counts as 1 or 1000, whichever is right) |
| `short_text` | auto | accepted answers; flags for case and accents; optional `llmFallback` when no accepted answer matches |
| `cloze` | auto | accepted answers per blank; accents flag (on by default), case ignored |
| `ordering` | auto | correct order; partial credit by position |
| `matching` | auto | correct pairs |
| `open` | llm | reference answer, rubric (points with weights), word limit (maxWords) or, for answers in Chinese, Japanese or Korean, character limit (maxChars), pass mark |

Every exercise also has `id`, `lesson`, `prompt`, `difficulty` (1–3) and an `explanation` shown after grading.

A topic holds exactly one cycle of exercises. Most exercises also carry 1–2 `variants`: alternate versions (prompt, choices, answer key, explanation) that test the same point. After a failed exam the right answers have been shown, so retakes use variants instead of the originals.

Example with one auto and one open exercise:

```json
{
  "format": "moyus-desk/topic",
  "version": 1,
  "meta": {
    "id": "8f0c2a6e-1b3d-4c55-9e1a-2f7b6d0c9a11",
    "title": "Spanish A2: preterite vs imperfect",
    "uiLanguage": "en",
    "targetLanguage": "es",
    "level": "A2",
    "createdWith": "Claude",
    "sources": ["User notes, chapter 3"]
  },
  "series": { "id": "spanish-a2-tenses", "part": 1, "of": 2 },
  "lessons": [
    { "id": "l1", "title": "When to use each tense", "summary": "Preterite for completed actions, imperfect for habits and descriptions." }
  ],
  "exercises": [
    {
      "id": "ex-001", "lesson": "l1", "type": "mcq", "grading": "auto", "difficulty": 1,
      "prompt": "Ayer yo ___ al cine.",
      "choices": ["iba", "fui", "voy"],
      "answer": { "correct": [1] },
      "explanation": "'Ayer' marks a single completed action: preterite.",
      "variants": [
        {
          "prompt": "El lunes pasado nosotros ___ a Madrid.",
          "choices": ["íbamos", "vamos", "fuimos"],
          "answer": { "correct": [2] },
          "explanation": "'El lunes pasado' marks one completed trip: preterite."
        }
      ]
    },
    {
      "id": "ex-002", "lesson": "l1", "type": "open", "grading": "llm", "difficulty": 3,
      "prompt": "Translate: 'When I was a child, I lived in Lyon. One day, I met my best friend.'",
      "maxWords": 40,
      "answer": {
        "reference": "Cuando era niño, vivía en Lyon. Un día, conocí a mi mejor amigo.",
        "rubric": [
          { "point": "Imperfect for the background (era, vivía)", "weight": 2 },
          { "point": "Preterite for the one-off event (conocí)", "weight": 2 },
          { "point": "Meaning preserved, minor spelling slips tolerated", "weight": 1 }
        ],
        "passMark": 0.6
      },
      "explanation": "Background description vs a single event."
    }
  ],
  "session": { "exercisesPerCycle": 20, "passScore": 0.7 }
}
```

Rules:

- **Answers stay plain text in the file the model writes.** Models can't encode reliably, so the app encodes answer keys, explanations and variants when it imports the file into its library, and exports shared files encoded. Opening a shared file then doesn't spoil the answers. A shared file is a `.moyu` file in the `moyus-desk/share` v1 format: a plain header (title, description, level, languages, sources, counts by type, part titles, works offline, a share id and a hash) that a future catalog can read without decoding, and the topic or series as base64 in `data`. Encoded, not encrypted: it only stops accidental spoilers. The app reads `data` alone, checks its hash and validates every topic.
- **Ids are stable.** Progress and stats point to exercise ids, so an edited topic keeps its history.
- **The schema is the single source of truth.** The Zod schema feeds the validator and the fix prompt. The creation prompt is hand-written (prompt v2, proven in tests) and kept in step with the schema by tests: same exercise types, same answer-key fields.
- **The app assigns topic and series ids.** Models can't be trusted to make unique ids, so `meta.id` and `series.id` are generated on import when missing or invalid. Exercise ids only need to be unique within the file.

## Topic creation flow

The app writes the prompt and checks the result; the user's chat app does the generation. The user never has to know the schema, and the same flow works with any provider that has a chat interface.

1. **Set up.** The user clicks "Create topic" and fills a short form: subject, level, language of instructions, target language if any, exercises per cycle (10–40, default 20), pass score (default 70%), and whether they'll attach their own material. Open answers are always offered, off by default, with a note: without a provider, open exercises are left out of cycles until one is connected. The form's pass score and exercises per cycle are applied when the topic is saved, whatever the model wrote. The Create and Import screens use everyday words (2026-12-20, after feedback from the first users): the prompt is "the instructions", a reply "the answer", the fix prompt "the fix request", open answers "written answers"; a line above the form says how it works, and the steps say what's normal to see.
2. **Prompt.** The app builds the full prompt (role, rules, compact schema, one example, the form's choices), copies it to the clipboard and opens the chosen chat site in the default browser (Claude, ChatGPT, Gemini, Mistral, DeepSeek, or a custom URL), with a note to turn on the model's thinking or reasoning mode (without it, test files had wrong answer keys).
3. **Coverage check.** The model first lists the learning points in the material and says whether they fit in one topic of the chosen size. If not, it proposes a split into parts. It also lists facts in the material that look wrong or outdated. It waits only when it proposed a split or listed such facts; once the user answers in the chat, it writes one file per part, one reply at a time.
4. **Generate.** The user attaches material if they have any (a PDF, notes, a book chapter). Each reply holds a short answer plan in plain text (one line per exercise, used by the model to check for repeats), then one JSON code block.
5. **Import.** The user pastes the whole reply: a "Paste from clipboard" button or Ctrl+V on the Import screen. Dropping or opening a file also works. The app never reads the clipboard on its own (no offer on focus): the clipboard can hold passwords or private text. A long file sent over several replies (`"continues": true`) is kept as a draft until its last reply is pasted, then merged. The app pulls out the JSON blocks and strips code fences, so surrounding text doesn't matter. Parts of a split are collected in one Import (one part per reply, or several in one paste; each part fixed on its own; kept as a draft between replies) and saved together, with one app-made series id, only once every part is valid.
6. **Validate.** The validator checks structure (the schema) and content: unique ids, correct indexes in range, a rubric on every `open` exercise and its variants, lessons that exist, each variant shaped like its exercise's type. Errors block the import; small issues only warn: fewer variants than asked, a correct answer repeated across exercises or variants, an mcq prompt that hints how many choices are right ("select every", "plusieurs réponses"), a short\_text answer longer than a short phrase.
7. **Fix if needed.** On errors, the app builds a "fix" prompt listing each problem by exercise id and copies it. The user pastes it into the same chat and imports again.
8. **Preview and save.** The app shows the title, counts by type, and a sample question (no answers). On confirm, it saves the topic to the library with the answer keys encoded.

Prompt guidelines:

- **Split rather than cram.** Each part should cover its learning points properly with the chosen number of exercises. The model proposes the split; the user confirms it in the chat.
- **Ask for variants.** 1–2 variants on most exercises, testing exactly the same point with a new prompt, other items and a different answer (another sentence, other numbers); retakes are built from them. For open exercises a variant has its own reference and rubric.
- **Ground the exercises in the material when attached.** The prompt tells the model to use only the attached content and to record it in `meta.sources`.
- **Ask for variety by default:** mostly auto types, open exercises only where they add something (writing, translating, explaining).
- **Long replies:** with variants, a 40-exercise topic is a long file. The prompt can ask for it in two replies, and the import merges them.

Other ways in:

- **Shared topics.** Import a `.moyu` file someone else made (Share… on a library topic or series card makes one); it goes through the same validation. The share id (`meta.id`, or the series id) tells a copy already in the library ("Already in your library") from another version of it (Replace, which keeps progress, or Keep both). Shared topics stay encoded in the topics folder. Self-contained topics get a "works offline" badge.
- **In-app creation (planned, optional).** When a provider is connected, the same prompt could be sent directly, and the result would go through the same validator. Attaching documents in-app is out of scope for v1.

## Grading

Answers are collected during the study cycle and graded together when the exam starts: auto exercises in code, every open exercise of the exam in a single model request. If the request fails, the exam waits and retries. Without a provider, open exercises never enter a cycle.

In short: an exam has two grading routes, auto exercises graded in code and open exercises graded by the model in one request, and both feed one weighted score.

Auto exercises never wait on a provider; open answers wait and retry until they are graded.

Auto grading:

- **Text normalisation:** trim, collapse spaces, drop final punctuation (. ! ? and full-width 。！？，), treat ' and ’ alike, ignore case by default. Accents count by default; an exercise can relax this where exact spelling doesn't matter.
- **Partial credit:** multi-select, ordering, matching and multi-blank cloze score the share that is right.
- **Fallback:** a `short_text` with `llmFallback` that matches no accepted answer joins the model batch instead of being marked wrong.

Model grading:

- **One request per exam.** For each open exercise it sends the prompt, reference answer, rubric point texts and the user's answer, plus the topic's uiLanguage, targetLanguage and level. It never sends rubric weights, pass marks or the source material. Empty answers are not sent; they score 0. The prompt is in [Grading Prompt](grading-prompt.md) (v3; v2 was tested on Claude Opus 5.5 and on gpt-6.2-sol through Sign in with ChatGPT; v3 only changed the app name).
- **Strict output:** `{"results": [{ id, notes, points, feedback }]}`. The model gives a credit per rubric point in `points` (0, 0.5 or 1) and no score; `notes` is a short per-point check the app drops; feedback is 1–2 sentences in the instruction language. Low temperature, structured output or JSON mode where the provider supports it.
- **Checks:** every id comes back exactly once; each `points` array matches its rubric length (an all-zero array of the wrong length counts as all zeros); other values round to 0, 0.5 or 1. One automatic retry on an invalid reply, then the exam is marked "waiting for results".
- **Size:** about 10k tokens in and 2k out for 15 open answers. That's a fraction of a cent on cheap models and fits free tiers.

Score and failure handling:

- **Scores.** An open exercise scores the sum of credit × weight over the sum of weights of its rubric points; the app computes it. It counts as passed when it reaches its passMark; a missed one gets a variant in the retake. Exam score = weighted average of exercise scores (weight = difficulty). Pass if it reaches the pass score.
- **Nothing is lost.** Answers are written to the database as soon as they're given. A failed grading request (offline, rate limit, provider down) keeps the exam in a "waiting for results" state, retries with backoff (1, 2, 5, 15, 30 min, then hourly, while the app runs), and offers a manual retry. A refused key, an unknown model, an empty account or no provider stop the automatic retries until you retry or save a provider. An empty answer isn't sent: it scores 0 with the feedback "No answer was given." The companion gets a waiting animation.
- **No provider:** topics with open exercises play in auto-only mode. Open exercises are left out of the cycle and a banner offers to connect a provider. A `short_text` with `llmFallback` is graded on its accepted answers only. A topic made only of open exercises can't be started until a provider is connected.

## Provider layer

Two connection types cover every user: Sign in with ChatGPT, and one generic API-key slot for any OpenAI-compatible provider. The rest of the app only talks to a small `LLMProvider` interface and never knows which one is behind it.

| Connection | For | Cost to the user | Notes |
| --- | --- | --- | --- |
| Sign in with ChatGPT | ChatGPT Plus and Pro users | Included in their plan | Preview; open-source and locally run apps self-serve, no approval. A paid or hosted version needs OpenAI's interest form. Free accounts are refused |
| API key, preset | Everyone else | Pay per use, or a free tier | Presets: OpenAI, Anthropic (through its OpenAI-compatible endpoint; native adapter dropped 2026-12-04), Google Gemini, DeepSeek, OpenRouter, Groq, Mistral, Kimi Platform, Qwen (Alibaba ModelStudio) |
| API key, custom URL | Advanced users | Varies | Any OpenAI-compatible endpoint, including local Ollama or LM Studio |

Interface (sketch):

```ts
interface LLMProvider {
  id: string;
  complete(req: {
    system: string;
    messages: { role: "user" | "assistant"; content: string }[];
    jsonSchema?: object; // used when the provider supports structured output
    temperature?: number;
  }): Promise<string>;
  listModels?(): Promise<string[]>;
}
// Test connection is one shared function over complete(): testConnection(provider).
```

- **Presets live in a data file,** not code: base URL, a model docs link (no default model: names go stale, the user picks one), JSON-mode support, a free-tier note and a data-use note. Free-tier models and limits change often, so the file can be updated without a new app release.
- **Keys are stored in the OS keychain,** never in plain config files, together with the base URL they belong to: saving another URL drops the key.
- **"Test connection"** grades one built-in sample answer, so the user knows right away if the setup works for grading.
- **Data notice:** some free tiers (e.g. Gemini's) may use prompts for training. The settings screen says so next to those presets.
- **What leaves the machine:** the grading request (exercise texts and the user's answers, see "Model grading"); the calls that set grading up (model list, connection test, and the sign-in for Sign in with ChatGPT), which hold nothing of the user's (the test sends a built-in sample); and the update check and download, which hold nothing about the user (App Shell § Updates). Never the user's name, email or other topics. Before the first grading request the app says plainly what is sent and to whom.

Sign in with ChatGPT (tested with a free and a Plus account, 2026-11-26):

- **Plans:** Plus and Pro only. A free account gets through consent, then the first token exchange returns `invalid_grant` and the retry shows "a required permission is unavailable for this workspace and plan". The app reads an `invalid_grant` at the exchange as "plan not eligible" without sending the user back to the browser: it shows "Sign in with ChatGPT needs a Plus or Pro plan.", offers the API-key slot, auto-only mode or Try again, and doesn't loop (2026-12-05).
- **Sign-in:** system browser to `auth.openai.com`, PKCE S256, state and nonce; callback on a one-shot loopback listener at `http://127.0.0.1:<port>/auth/callback` run by Rust (not a deep link; port 1455, else any free port). Every sign-in uses `client_id=dynamic_agent_client`; the issued `oaiapp_…` id is per account, so it is kept only with that account's tokens (for refresh and revoke). Reusing one account's id for another fails in the browser with `3p_login_workspace_scope_denied` (seen 2026-12-05). Scope `openid profile email offline_access resource.invoke chatgpt.tokens.use.direct`; plan usage works only if the granted scope includes `chatgpt.tokens.use.direct`.
- **Tokens:** access token 1 h, refresh token 30 days and rotating; refreshes run one at a time. Stored in the OS keychain with the issued client id and host id, split over several entries (Windows allows 1280 characters per entry). A refused refresh signs the user out (error kind `signed_out`). The app keeps no name or email from the id token. Sign-out revokes the token.
- **Requests:** `POST /v1/responses` with `store: false` and `stream: true`; the prompt goes in `instructions`; `temperature`, `max_output_tokens`, `metadata` and `previous_response_id` are refused, so the adapter drops them. Success is `response.completed` only. Usage errors (`subscription_sharing_usage_limit_exceeded`, `…_unavailable`) put the exam in "waiting for results" with "Your ChatGPT plan's usage limit is reached" (error kind `usage_limit`); automatic retries stop until the user acts.
- **Models:** `GET /v1/models` returns `{models: [{slug, display_name, visibility, supported_in_api, …}]}`, not the API's `{data: [{id}]}`. Keep `visibility: "list"` and `supported_in_api` models. Default: the first listed (gpt-6.2-sol on 2026-11-26).
- **Grading quality:** gpt-6.2-sol on a Plus plan passes the grading prompt's bar in 3 runs (2026-11-26), about 36 s per 16-item batch, without JSON mode.

Using a subscription inside the app, by provider (as of November 2026):

| Provider | Plan usable in a third-party app? | What's left |
| --- | --- | --- |
| ChatGPT | Yes, via Sign in with ChatGPT (Plus and Pro) | Also an API key |
| Claude | No: third-party apps can't offer Claude.ai login or use plan credentials | API key; topic creation still uses the plan in the chat app |
| Kimi | No: membership key limited to approved coding tools | Kimi Platform API key |
| GLM (Z.ai) | No: Coding Plan forbids use from your own apps | Z.ai API key |
| Qwen | No: free OAuth tier ended Apr 15, 2026 | ModelStudio API key, OpenRouter |
| DeepSeek | No consumer plan for API use | Pay-as-you-go, about $0.30 / $1.20 per million tokens in / out (V4.1 Flash), half price off-peak (December 2026) |
| Gemini | No plan login | Free API tier with limits; Google may use free-tier prompts to improve its products (December 2026) |

Sources:

- [Claude Code legal and compliance (third-party login policy)](https://code.claude.com/docs/en/legal-and-compliance)
- [Sign in with ChatGPT for open-source apps (OpenAI Cookbook)](https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt)
- [ChatGPT plan usage for open-source and locally hosted apps](https://developers.openai.com/siwc/token-sharing-open-source.md)
- [Using your ChatGPT plan in other apps (OpenAI Help)](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites)
- [Kimi Code benefits](https://www.kimi.com/code/docs/en/benefits.html)
- [Z.ai subscription terms](https://docs.z.ai/legal-agreement/subscription-terms)
- [Qwen Code README (free tier discontinued)](https://github.com/QwenLM/qwen-code)
- [DeepSeek API models and pricing](https://api-docs.deepseek.com/quick_start/pricing)
- [Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing)

## Later

Not in v1:

- **MCP server** for Claude Desktop (topic import and grading from the chat). Packaged as a one-click desktop extension, it wouldn't need the app running.
- **Attaching documents in-app** for in-app topic creation.
- **A place to share topics** (gallery or marketplace).
- **Sync** between computers.
