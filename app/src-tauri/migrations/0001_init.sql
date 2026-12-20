-- M1 schema: every table from docs/app-shell.md § Local data.
-- Timestamps are ISO-8601 text; booleans are 0/1 integers.

CREATE TABLE topics (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  source TEXT NOT NULL UNIQUE,          -- 'builtin:<name>' or file name in the topics folder
  file_hash TEXT,
  series_id TEXT,
  series_part INTEGER,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'in_progress', 'retake', 'completed')),
  json TEXT NOT NULL,                   -- topic JSON, base64-encoded
  imported_at TEXT NOT NULL
);

CREATE TABLE cycles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  topic_id TEXT NOT NULL REFERENCES topics(id),
  kind TEXT NOT NULL CHECK (kind IN ('first', 'retake', 'replay')),
  started_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE INDEX cycles_topic ON cycles(topic_id);

CREATE TABLE cycle_items (
  cycle_id INTEGER NOT NULL REFERENCES cycles(id),
  exercise_id TEXT NOT NULL,
  variant_index INTEGER NOT NULL DEFAULT 0,   -- 0 = original, 1..n = variants
  position INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'shown', 'queued', 'answered')),
  queued_at TEXT,
  PRIMARY KEY (cycle_id, exercise_id)
);

CREATE TABLE answers (
  cycle_id INTEGER NOT NULL REFERENCES cycles(id),
  exercise_id TEXT NOT NULL,
  variant_index INTEGER NOT NULL,
  answer_json TEXT NOT NULL,
  answered_at TEXT NOT NULL,
  PRIMARY KEY (cycle_id, exercise_id)
);

CREATE TABLE exams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cycle_id INTEGER NOT NULL UNIQUE REFERENCES cycles(id),
  status TEXT NOT NULL CHECK (status IN ('grading', 'waiting', 'done')),
  score REAL,
  passed INTEGER,
  points INTEGER,                       -- null until M3
  graded_at TEXT
);

CREATE TABLE exam_items (
  exam_id INTEGER NOT NULL REFERENCES exams(id),
  exercise_id TEXT NOT NULL,
  score REAL NOT NULL,
  feedback TEXT,
  points TEXT,                          -- JSON array of credits per rubric point (open answers, M2)
  PRIMARY KEY (exam_id, exercise_id)
);

CREATE TABLE wallet (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  delta INTEGER NOT NULL,
  reason TEXT NOT NULL,
  at TEXT NOT NULL
);

CREATE TABLE inventory (
  item_id TEXT PRIMARY KEY,
  owned_at TEXT NOT NULL,
  equipped INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE milestones (
  milestone_id TEXT PRIMARY KEY,
  unlocked_at TEXT NOT NULL
);

CREATE TABLE activity_days (
  date TEXT PRIMARY KEY
);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
