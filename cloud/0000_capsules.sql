CREATE TABLE IF NOT EXISTS capsules (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(id)=32 AND id NOT GLOB '*[^a-f0-9]*'),
  iv TEXT NOT NULL CHECK (length(iv)=16),
  salt TEXT NOT NULL CHECK (length(salt)=24),
  cipher_bytes INTEGER NOT NULL CHECK (cipher_bytes BETWEEN 16 AND 3145728),
  created_ms INTEGER NOT NULL,
  delete_hash TEXT CHECK (length(delete_hash)=64 AND delete_hash NOT GLOB '*[^a-f0-9]*')
) STRICT;

CREATE TABLE IF NOT EXISTS capsule_chunks (
  capsule_id TEXT NOT NULL REFERENCES capsules(id) ON DELETE CASCADE,
  part INTEGER NOT NULL CHECK (part BETWEEN 0 AND 5),
  payload TEXT NOT NULL CHECK (length(payload) BETWEEN 1 AND 800000),
  PRIMARY KEY (capsule_id, part)
) STRICT;

CREATE INDEX IF NOT EXISTS capsule_sizes ON capsules(cipher_bytes);