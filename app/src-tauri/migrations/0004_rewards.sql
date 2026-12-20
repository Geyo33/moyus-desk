-- M3 slice 1: points ledger links and milestone source.
ALTER TABLE wallet ADD COLUMN exam_id INTEGER;     -- the exam that paid; unique so it pays once
ALTER TABLE wallet ADD COLUMN item_id TEXT;        -- the item bought (slice 3)
CREATE UNIQUE INDEX wallet_exam ON wallet(exam_id);
ALTER TABLE milestones ADD COLUMN exam_id INTEGER; -- the exam that unlocked it; null for back-pay and days
