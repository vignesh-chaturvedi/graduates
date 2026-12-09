-- Push notifications: each player's time zone, a queue of pushes, and when each class's pushes
-- were queued. The token, channels and quiet hours already live on players (0002).

ALTER TABLE players ADD COLUMN tz TEXT;            -- IANA time zone, for quiet hours
ALTER TABLE players ADD COLUMN push_at INTEGER;    -- when the push token was last registered

ALTER TABLE classes ADD COLUMN push_queued_at INTEGER;      -- the class push (with the earlier class's results)
ALTER TABLE classes ADD COLUMN reminder_queued_at INTEGER;  -- the lock reminder, 6 hours after opening

CREATE TABLE IF NOT EXISTS push_queue (
  id INTEGER PRIMARY KEY,
  wallet TEXT NOT NULL,
  kind TEXT NOT NULL,                     -- class, results, reminder, prize, test
  ref INTEGER NOT NULL,                   -- class id; for a test push, when it was asked for
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  url TEXT NOT NULL,                      -- the app path the push opens
  channel TEXT NOT NULL,                  -- Android notification channel
  created_at INTEGER NOT NULL,
  due_at INTEGER NOT NULL,                -- moved later when it falls in quiet hours
  expires_at INTEGER NOT NULL,            -- never sent after this
  status TEXT NOT NULL DEFAULT 'queued',  -- queued, sent, ok, error, skipped, expired, no_receipt
  attempts INTEGER NOT NULL DEFAULT 0,
  sent_at INTEGER,
  token TEXT,                             -- the token it went to
  ticket TEXT,                            -- Expo push ticket id, for the receipt
  receipt_at INTEGER,                     -- last receipt check
  error TEXT,
  UNIQUE (wallet, kind, ref)
);

CREATE INDEX IF NOT EXISTS push_due ON push_queue (status, due_at);
CREATE INDEX IF NOT EXISTS push_by_wallet ON push_queue (wallet, sent_at);
CREATE INDEX IF NOT EXISTS players_with_push ON players (push_token) WHERE push_token IS NOT NULL;
