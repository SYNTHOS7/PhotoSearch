CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS photos (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  object_key TEXT NOT NULL,
  thumb_key TEXT,
  status TEXT NOT NULL DEFAULT 'queued',
  error TEXT,
  caption TEXT,
  tags TEXT[] NOT NULL DEFAULT '{}',
  taken_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  caption_tsv tsvector GENERATED ALWAYS AS (
    to_tsvector('english', coalesce(caption, '') || ' ' || array_to_string(tags, ' '))
  ) STORED
);

CREATE TABLE IF NOT EXISTS photo_embeddings (
  photo_id BIGINT PRIMARY KEY REFERENCES photos(id) ON DELETE CASCADE,
  embedding vector(512) NOT NULL,
  model_version TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_photos_user_created ON photos (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_photos_caption_tsv ON photos USING GIN (caption_tsv);
CREATE INDEX IF NOT EXISTS idx_photo_embeddings_hnsw ON photo_embeddings USING hnsw (embedding vector_cosine_ops);
