-- M2 slice 2: model grading, waiting exams and retries.
ALTER TABLE exams ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE exams ADD COLUMN next_retry_at TEXT;
ALTER TABLE exams ADD COLUMN last_error TEXT;          -- an ErrorKind, never reply text
ALTER TABLE exam_items ADD COLUMN pending INTEGER NOT NULL DEFAULT 0;
ALTER TABLE exam_items ADD COLUMN passed INTEGER;      -- null on rows from before 0003: read as score >= 1
