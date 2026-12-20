-- M5: the one-time first-pass bonus (reason 'first_pass_bonus'), at most one row per profile.
ALTER TABLE wallet ADD COLUMN bonus_exam_id INTEGER; -- the exam a bonus row belongs to
CREATE UNIQUE INDEX wallet_first_pass_bonus ON wallet(reason) WHERE reason = 'first_pass_bonus';
-- Profiles that already passed an exam never get it: mark it used with a zero row.
INSERT INTO wallet (delta, reason, at)
  SELECT 0, 'first_pass_bonus', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE EXISTS (SELECT 1 FROM wallet WHERE exam_id IS NOT NULL);
