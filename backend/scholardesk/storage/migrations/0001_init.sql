-- ScholarDesk initial schema (IMPLEMENTATION.md §5 + DECISIONS D-002).
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL);

-- library (global, deduplicated by sha256; collections are project-scoped)
CREATE TABLE collections (
  id TEXT PRIMARY KEY, project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE library_docs (
  id TEXT PRIMARY KEY, title TEXT, file_path TEXT, mime TEXT, pages INTEGER,
  sha256 TEXT UNIQUE, status TEXT NOT NULL DEFAULT 'queued',   -- queued|parsing|ocr|embedding|ready|error
  error TEXT, csl_json TEXT, source TEXT NOT NULL DEFAULT 'upload', created_at TEXT NOT NULL);
CREATE TABLE collection_docs (
  collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  doc_id TEXT NOT NULL REFERENCES library_docs(id) ON DELETE CASCADE,
  PRIMARY KEY (collection_id, doc_id));
CREATE TABLE chunks (
  id TEXT PRIMARY KEY, doc_id TEXT NOT NULL REFERENCES library_docs(id) ON DELETE CASCADE,
  ordinal INTEGER NOT NULL, text TEXT NOT NULL,
  page_start INTEGER, page_end INTEGER, slide INTEGER, heading_path TEXT,
  bbox_json TEXT, token_count INTEGER);
CREATE INDEX chunks_doc ON chunks(doc_id, ordinal);
CREATE VIRTUAL TABLE chunks_fts USING fts5(text, content='chunks', content_rowid='rowid');
CREATE TRIGGER chunks_ai AFTER INSERT ON chunks BEGIN
  INSERT INTO chunks_fts(rowid, text) VALUES (new.rowid, new.text);
END;
CREATE TRIGGER chunks_ad AFTER DELETE ON chunks BEGIN
  INSERT INTO chunks_fts(chunks_fts, rowid, text) VALUES ('delete', old.rowid, old.text);
END;
CREATE TRIGGER chunks_au AFTER UPDATE OF text ON chunks BEGIN
  INSERT INTO chunks_fts(chunks_fts, rowid, text) VALUES ('delete', old.rowid, old.text);
  INSERT INTO chunks_fts(rowid, text) VALUES (new.rowid, new.text);
END;

-- reader
CREATE TABLE annotations (
  id TEXT PRIMARY KEY, doc_id TEXT NOT NULL REFERENCES library_docs(id) ON DELETE CASCADE,
  page INTEGER, rects_json TEXT, quote TEXT, note TEXT, color TEXT, created_at TEXT NOT NULL);

-- authored documents
CREATE TABLE documents (
  id TEXT PRIMARY KEY, project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, title TEXT NOT NULL, head_version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL);
CREATE TABLE doc_versions (
  doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE, version INTEGER NOT NULL,
  json TEXT NOT NULL, ops_json TEXT, author TEXT, created_at TEXT NOT NULL,
  PRIMARY KEY (doc_id, version));
CREATE TABLE doc_branches (
  doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE, name TEXT NOT NULL,
  version INTEGER NOT NULL, PRIMARY KEY (doc_id, name));

-- chat
CREATE TABLE chats (
  id TEXT PRIMARY KEY, project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  scope_json TEXT, mode TEXT NOT NULL DEFAULT 'free', title TEXT, created_at TEXT NOT NULL);
CREATE TABLE messages (
  id TEXT PRIMARY KEY, chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  role TEXT NOT NULL, content TEXT NOT NULL, citations_json TEXT, created_at TEXT NOT NULL);

-- study
CREATE TABLE decks (
  id TEXT PRIMARY KEY, project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL, source_doc_ids TEXT);
CREATE TABLE cards (
  id TEXT PRIMARY KEY, deck_id TEXT NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
  front TEXT NOT NULL, back TEXT NOT NULL, source_json TEXT, fsrs_state_json TEXT,
  due_at TEXT, tags TEXT);
CREATE INDEX cards_due ON cards(deck_id, due_at);
CREATE TABLE reviews (
  id TEXT PRIMARY KEY, card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL, reviewed_at TEXT NOT NULL);
CREATE TABLE quizzes (
  id TEXT PRIMARY KEY, project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, questions_json TEXT NOT NULL, time_limit_s INTEGER, created_at TEXT NOT NULL);
CREATE TABLE attempts (
  id TEXT PRIMARY KEY, quiz_id TEXT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  answers_json TEXT, score REAL, topic_scores_json TEXT, started_at TEXT, finished_at TEXT);
CREATE TABLE study_plans (
  id TEXT PRIMARY KEY, project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  exam_date TEXT, plan_json TEXT);

-- research
CREATE TABLE matrices (
  id TEXT PRIMARY KEY, project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  columns_json TEXT, rows_json TEXT);
CREATE TABLE fetch_queue (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, payload_json TEXT, status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL);

-- misc
CREATE TABLE assistants (id TEXT PRIMARY KEY, name TEXT NOT NULL, system_prompt TEXT);
CREATE TABLE jobs (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, status TEXT NOT NULL, progress REAL DEFAULT 0,
  result_json TEXT, error TEXT, created_at TEXT, finished_at TEXT);
