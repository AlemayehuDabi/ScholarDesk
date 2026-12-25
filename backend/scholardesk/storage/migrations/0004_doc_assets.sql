-- D-024: pictures used by written documents (image blocks point at these by id). The bytes live next to the
-- library originals as content-addressed files (asset-<sha256>.<ext>), so the vault encrypts them too.
CREATE TABLE doc_assets (
  id TEXT PRIMARY KEY, doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  sha256 TEXT NOT NULL, mime TEXT NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL,
  file_path TEXT NOT NULL, name TEXT, created_at TEXT NOT NULL);
CREATE INDEX doc_assets_doc ON doc_assets(doc_id);
