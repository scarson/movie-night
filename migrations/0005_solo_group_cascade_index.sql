-- Account deletion removes the user's __solo__ group, and movie_sessions cascades
-- from groups. Without an index on the child column that cascade scans every
-- session in the app.
CREATE INDEX IF NOT EXISTS idx_movie_sessions_group ON movie_sessions(group_id);
