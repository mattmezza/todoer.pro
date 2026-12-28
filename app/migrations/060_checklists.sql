CREATE TABLE checklists (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    items TEXT NOT NULL CHECK(json_valid(items) AND json_type(items) = 'array'),
    revision INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX checklists_by_user ON checklists(user_id, name COLLATE NOCASE, id);
