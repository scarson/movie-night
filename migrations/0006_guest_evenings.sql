-- Evenings for two people without accounts. No row here names anyone: a phone is
-- known by the hash of a random key it holds, and a person only once they sign in
-- and keep the evening.

CREATE TABLE guest_evenings (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  code_expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,     -- unreadable after this; the row goes too unless someone kept it
  ended_at TEXT,                -- someone left before there was a film
  result TEXT,                  -- EveningResult JSON, written once
  reveal_at TEXT                -- when both phones show it
);
CREATE INDEX idx_guest_evenings_expires ON guest_evenings(expires_at);

-- The primary key and the CHECK are what limit an evening to two people.
CREATE TABLE guest_seats (
  evening_id TEXT NOT NULL REFERENCES guest_evenings(id) ON DELETE CASCADE,
  seat INTEGER NOT NULL CHECK (seat IN (1, 2)),
  key_hash TEXT NOT NULL UNIQUE,
  answers TEXT,                 -- EveningAnswers JSON, erased when the film is chosen
  answered_at TEXT,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,  -- set when a signed-in person keeps it
  PRIMARY KEY (evening_id, seat)
);
CREATE INDEX idx_guest_seats_user ON guest_seats(user_id) WHERE user_id IS NOT NULL;

-- One row per hour, so the count of evenings started never depends on anything
-- a caller can choose.
CREATE TABLE guest_usage (
  hour TEXT PRIMARY KEY,        -- e.g. 2026-12-27T19
  started INTEGER NOT NULL
);
