-- When the address followed its double opt-in link.
--
-- `verified = 1` says that someone confirmed, not when. Proving a consent (Art. 7 (1) GDPR)
-- needs the time, so the confirmation now writes it. Rows confirmed before this column
-- existed, and addresses imported from the old list, stay NULL on purpose: a time filled
-- in afterwards would be an invented proof.
ALTER TABLE subscribers ADD COLUMN confirmed_at TEXT;
