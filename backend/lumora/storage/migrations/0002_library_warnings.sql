-- Ingestion can succeed with caveats (e.g. pages that need OCR). Kept apart from `error`.
ALTER TABLE library_docs ADD COLUMN warnings TEXT;
ALTER TABLE library_docs ADD COLUMN original_name TEXT;
