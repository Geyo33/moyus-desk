-- M4 slice 1: a long topic waiting for its next reply (one at a time).
CREATE TABLE import_draft (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  json TEXT NOT NULL,          -- Draft (importer.ts), plain JSON: the user's own reply, not yet a library topic
  updated_at TEXT NOT NULL
);
