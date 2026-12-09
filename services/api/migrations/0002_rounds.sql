-- Classes of five graduates, practice cards, players, sessions, nonces, locks and scores.

CREATE TABLE IF NOT EXISTS classes (
  id INTEGER PRIMARY KEY,
  opens_at INTEGER NOT NULL,
  locks_at INTEGER NOT NULL,
  settles_at INTEGER NOT NULL,
  status TEXT NOT NULL,              -- scheduled, open, settled, skipped
  slate_hash TEXT,
  house_threshold REAL NOT NULL,
  rules_version INTEGER NOT NULL,
  tier INTEGER,                      -- which filter tier filled the slate
  candidates INTEGER,
  built_at INTEGER NOT NULL,
  opened_at INTEGER,
  settled_at INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER,
  note TEXT,
  open_sig TEXT,
  settle_sig TEXT,
  chain_attempt_at INTEGER
);

CREATE INDEX IF NOT EXISTS classes_by_status ON classes (status, opens_at);

CREATE TABLE IF NOT EXISTS class_cards (
  class_id INTEGER NOT NULL,
  position INTEGER NOT NULL,         -- 0 to 4, the order players see
  mint TEXT NOT NULL,
  pool TEXT NOT NULL,
  dex TEXT,
  symbol TEXT,
  name TEXT,
  image_url TEXT,
  graduated_at INTEGER NOT NULL,
  gt_score REAL,
  house_call TEXT NOT NULL,          -- S or R
  evidence TEXT,                     -- JSON, frozen at T0
  p0 REAL,
  liq0 REAL,
  p_end REAL,
  liq_end REAL,
  removed_usd REAL,
  outcome TEXT,                      -- S, R or V
  reason TEXT,
  moon INTEGER,
  min_ratio REAL,
  end_ratio REAL,
  removed_ratio REAL,
  path TEXT,                         -- JSON price path for the reveal
  PRIMARY KEY (class_id, position)
);

CREATE INDEX IF NOT EXISTS class_cards_by_mint ON class_cards (mint);

CREATE TABLE IF NOT EXISTS practice_cards (
  mint TEXT PRIMARY KEY,
  pool TEXT NOT NULL,
  dex TEXT,
  symbol TEXT,
  name TEXT,
  image_url TEXT,
  graduated_at INTEGER NOT NULL,
  start_at INTEGER NOT NULL,         -- the first-hour snapshot, which is T0 for practice
  gt_score REAL,
  house_call TEXT NOT NULL,
  evidence TEXT NOT NULL,
  p0 REAL,
  liq0 REAL,
  p_end REAL,
  liq_end REAL,
  removed_usd REAL,
  outcome TEXT,
  reason TEXT,
  moon INTEGER,
  min_ratio REAL,
  end_ratio REAL,
  removed_ratio REAL,
  path TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER,
  settled_at INTEGER
);

CREATE INDEX IF NOT EXISTS practice_by_settled ON practice_cards (settled_at);

CREATE TABLE IF NOT EXISTS players (
  wallet TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER,
  skr_name TEXT,
  sgt_mint TEXT UNIQUE,
  sgt_verified_at INTEGER,
  tz_offset_min INTEGER,
  quiet_from INTEGER,
  quiet_to INTEGER,
  push_token TEXT,
  channels TEXT,
  deleted_at INTEGER
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  wallet TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS sessions_by_wallet ON sessions (wallet);

CREATE TABLE IF NOT EXISTS nonces (
  nonce TEXT PRIMARY KEY,
  wallet TEXT,
  purpose TEXT NOT NULL,             -- signin, lock, claim
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  ip TEXT
);

CREATE INDEX IF NOT EXISTS nonces_by_ip ON nonces (ip, created_at);

CREATE TABLE IF NOT EXISTS locks (
  class_id INTEGER NOT NULL,
  wallet TEXT NOT NULL,
  calls TEXT NOT NULL,               -- five letters, S or R, in card order
  message TEXT NOT NULL,
  signature TEXT NOT NULL,           -- base58
  lock_hash TEXT NOT NULL,           -- SHA-256 of the message, hex; what a seal writes on chain
  locked_at INTEGER NOT NULL,
  multiplier REAL NOT NULL,
  seal_sig TEXT,
  seal_cluster TEXT,
  sealed_at INTEGER,
  PRIMARY KEY (class_id, wallet)
);

CREATE INDEX IF NOT EXISTS locks_by_wallet ON locks (wallet, locked_at);

CREATE TABLE IF NOT EXISTS scores (
  class_id INTEGER NOT NULL,
  wallet TEXT NOT NULL,
  correct INTEGER NOT NULL,
  house_correct INTEGER NOT NULL,
  vs_house INTEGER NOT NULL,         -- 1 beat the House, 0 tie, -1 the House did better
  perfect INTEGER NOT NULL,
  multiplier REAL NOT NULL,
  streak_days INTEGER NOT NULL,
  points INTEGER NOT NULL,
  scored_at INTEGER NOT NULL,
  PRIMARY KEY (class_id, wallet)
);

CREATE INDEX IF NOT EXISTS scores_by_wallet ON scores (wallet, class_id);
