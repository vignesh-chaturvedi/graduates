-- Seeker league: the Genesis Token a player's wallet holds (players.sgt_mint is already unique, so a
-- token counts for one wallet at a time), its member number, the result of the last mainnet check,
-- and when the .skr name was last looked up (names are cached for an hour).

ALTER TABLE players ADD COLUMN sgt_member INTEGER;
ALTER TABLE players ADD COLUMN sgt_status TEXT;          -- verified, none, moved (the token left this wallet)
ALTER TABLE players ADD COLUMN sgt_checked_at INTEGER;
ALTER TABLE players ADD COLUMN skr_checked_at INTEGER;
