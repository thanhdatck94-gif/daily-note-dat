CREATE TABLE knowledge_topics (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE
);

INSERT INTO knowledge_topics (name) VALUES ('AutoCAD'), ('IT'), ('Cơ khí'), ('Điện – Tự động hóa');

CREATE TABLE knowledge_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  topic_id INTEGER NOT NULL REFERENCES knowledge_topics(id),
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '',
  pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_knowledge_notes_topic ON knowledge_notes(topic_id, pinned, updated_at);

CREATE TABLE knowledge_attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  note_id INTEGER NOT NULL REFERENCES knowledge_notes(id),
  name TEXT NOT NULL,
  url TEXT,
  object_key TEXT UNIQUE,
  content_type TEXT,
  size INTEGER,
  CHECK ((url IS NULL) <> (object_key IS NULL))
);

CREATE INDEX idx_knowledge_attachments_note ON knowledge_attachments(note_id);
