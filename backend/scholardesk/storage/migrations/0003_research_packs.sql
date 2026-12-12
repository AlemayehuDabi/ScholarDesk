-- Phase 8: fetch queue results, matrices metadata, extracted references, lazily cached knowledge-pack chunks.
ALTER TABLE fetch_queue ADD COLUMN error TEXT;
ALTER TABLE fetch_queue ADD COLUMN result_json TEXT;
ALTER TABLE fetch_queue ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE fetch_queue ADD COLUMN updated_at TEXT;

ALTER TABLE matrices ADD COLUMN name TEXT;
ALTER TABLE matrices ADD COLUMN created_at TEXT;

-- References found in a paper's bibliography (or added by hand): entries in the user's library without a file.
CREATE TABLE refs (
  id TEXT PRIMARY KEY, project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  csl_json TEXT NOT NULL, source_doc_id TEXT REFERENCES library_docs(id) ON DELETE SET NULL,
  raw TEXT, doc_id TEXT REFERENCES library_docs(id) ON DELETE SET NULL, created_at TEXT NOT NULL);
CREATE INDEX refs_source ON refs(source_doc_id);

-- Sections of knowledge-pack articles that were actually retrieved, with their embedding (cached so the
-- same question is instant the second time). Never filled in bulk.
CREATE TABLE pack_chunks (
  id TEXT PRIMARY KEY, pack_id TEXT NOT NULL, path TEXT NOT NULL, ordinal INTEGER NOT NULL,
  title TEXT, heading TEXT, text TEXT NOT NULL, model TEXT NOT NULL, embedding BLOB NOT NULL);
CREATE UNIQUE INDEX pack_chunks_key ON pack_chunks(pack_id, path, ordinal, model);
