-- Graduation recorder: tokens that graduated from a Solana launchpad bonding curve,
-- their first-hour evidence snapshots, and CoinGecko credit usage.

CREATE TABLE IF NOT EXISTS graduates (
  mint TEXT PRIMARY KEY,
  symbol TEXT,
  name TEXT,
  pool TEXT,
  from_pool TEXT,
  dex TEXT,
  graduated_at INTEGER NOT NULL,
  detected_at INTEGER NOT NULL,
  detected_via TEXT NOT NULL,
  is_nsfw INTEGER,
  gt_verified INTEGER,
  image_url TEXT,
  hidden INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS graduates_by_time ON graduates (graduated_at);

CREATE TABLE IF NOT EXISTS snapshots (
  mint TEXT NOT NULL,
  kind TEXT NOT NULL,
  taken_at INTEGER NOT NULL,
  pool TEXT,
  price_usd REAL,
  liquidity_usd REAL,
  fdv_usd REAL,
  gt_score REAL,
  gt_details TEXT,
  holders INTEGER,
  top10_pct REAL,
  dev_pct REAL,
  mint_auth TEXT,
  freeze_auth TEXT,
  is_honeypot TEXT,
  buys_h1 INTEGER,
  sells_h1 INTEGER,
  buyers_h1 INTEGER,
  sellers_h1 INTEGER,
  unique_h1 INTEGER,
  volume_h1 REAL,
  price_change_h1 REAL,
  raw_info TEXT,
  raw_pool TEXT,
  PRIMARY KEY (mint, kind)
);

CREATE INDEX IF NOT EXISTS snapshots_by_time ON snapshots (taken_at);

CREATE TABLE IF NOT EXISTS usage (
  day TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  calls INTEGER NOT NULL DEFAULT 0,
  credits REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (day, endpoint)
);

CREATE TABLE IF NOT EXISTS recorder_log (
  at INTEGER NOT NULL,
  level TEXT NOT NULL,
  message TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS recorder_log_by_time ON recorder_log (at);
