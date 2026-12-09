-- On-chain state of each class (the oracle's open_class and settle_class) and the devnet SOL drip.

ALTER TABLE classes ADD COLUMN chain_opened INTEGER NOT NULL DEFAULT 0;   -- 1 once the class account matches the slate
ALTER TABLE classes ADD COLUMN chain_settled INTEGER NOT NULL DEFAULT 0;  -- 1 once outcomes match on chain, -1 on a mismatch
ALTER TABLE classes ADD COLUMN chain_error TEXT;

CREATE TABLE IF NOT EXISTS drips (
  wallet TEXT NOT NULL,
  day INTEGER NOT NULL,              -- UTC day number
  lamports INTEGER NOT NULL,
  sig TEXT,
  at INTEGER NOT NULL,
  ip TEXT,
  PRIMARY KEY (wallet, day)
);

CREATE INDEX IF NOT EXISTS drips_by_ip ON drips (ip, at);
