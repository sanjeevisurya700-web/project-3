CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS files (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  original_name TEXT NOT NULL,
  content       BYTEA NOT NULL,   -- the original upload; kept in Postgres so hosts with ephemeral disks work
  size_bytes    BIGINT NOT NULL,
  row_count     INTEGER NOT NULL,
  col_count     INTEGER NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS files_user_idx ON files(user_id, created_at DESC);

-- Every saved or exported cleaning pipeline. The newest row is the file's active pipeline.
CREATE TABLE IF NOT EXISTS cleaning_operations (
  id              SERIAL PRIMARY KEY,
  file_id         UUID NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ops             JSONB NOT NULL,
  rows_before     INTEGER NOT NULL,
  rows_after      INTEGER NOT NULL,
  cols_after      INTEGER NOT NULL,
  exported_format TEXT,            -- NULL = saved only; 'csv' / 'xlsx' = downloaded
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ops_file_idx ON cleaning_operations(file_id, created_at DESC);

-- Visual workflow (nodes + connections). `ops` keeps the main path as a plain step list.
ALTER TABLE cleaning_operations ADD COLUMN IF NOT EXISTS graph JSONB;
