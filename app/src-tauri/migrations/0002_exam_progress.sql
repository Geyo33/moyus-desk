-- Slice 4: exam phase progress, reveal and seen marks, and the topic snapshot an exam was graded against.
ALTER TABLE exams ADD COLUMN exam_ms INTEGER NOT NULL DEFAULT 0;
ALTER TABLE exams ADD COLUMN revealed_at TEXT;
ALTER TABLE exams ADD COLUMN seen_at TEXT;
ALTER TABLE exams ADD COLUMN topic_json TEXT NOT NULL DEFAULT '';
