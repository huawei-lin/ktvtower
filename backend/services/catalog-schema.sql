-- Read-optimized Cloudflare D1 schema for KTV Tower's curated YouTube catalog.
-- Online Worker requests only execute bounded SELECTs (0 rows_written online).
-- Offline sync and periodic verification update this database in batches.

CREATE TABLE IF NOT EXISTS songs (
  id INTEGER PRIMARY KEY,
  vid TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  edition TEXT NOT NULL CHECK (edition IN ('karaoke', 'original')),
  mv INTEGER NOT NULL DEFAULT 0 CHECK (mv IN (0, 1)),
  hd INTEGER NOT NULL DEFAULT 0,
  prio INTEGER NOT NULL DEFAULT 0,
  verified_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS song_keys (
  k TEXT NOT NULL,
  ed INTEGER NOT NULL DEFAULT 0 CHECK (ed IN (0, 1)),
  prio INTEGER NOT NULL,
  song_id INTEGER NOT NULL,
  PRIMARY KEY (k, song_id)
);

-- Covering index for edition-balanced exact (k = ? AND ed = ?) and bounded prefix lookups.
CREATE INDEX IF NOT EXISTS idx_song_keys_k_ed_prio ON song_keys (k, ed, prio DESC, song_id);
CREATE INDEX IF NOT EXISTS idx_song_keys_song ON song_keys (song_id);
CREATE INDEX IF NOT EXISTS idx_songs_verified ON songs (verified_at);
