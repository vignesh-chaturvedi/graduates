-- Seals the app never confirmed. Once a class locks no seal can land, so the Worker reads each
-- unconfirmed lock's seal account once and records the seal if it is there.

ALTER TABLE locks ADD COLUMN seal_checked INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS locks_seal_unchecked ON locks (class_id) WHERE seal_checked = 0 AND sealed_at IS NULL;
