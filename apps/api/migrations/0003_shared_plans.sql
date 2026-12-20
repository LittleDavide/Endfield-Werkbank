CREATE TABLE shared_plan (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  revision TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  payload TEXT NOT NULL CHECK (json_valid(payload) AND length(CAST(payload AS BLOB)) <= 1500000)
) STRICT, WITHOUT ROWID;
