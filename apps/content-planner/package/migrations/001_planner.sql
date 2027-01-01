-- Content Planner: the app's own tables only.
CREATE TABLE IF NOT EXISTS app_content_planner__platforms (
  id TEXT NOT NULL, user_id TEXT NOT NULL, name TEXT NOT NULL, url TEXT NOT NULL, compose_url TEXT,
  allows_program TEXT NOT NULL DEFAULT 'unknown', rule_note TEXT NOT NULL DEFAULT '', rule_source TEXT NOT NULL DEFAULT '',
  formats TEXT NOT NULL DEFAULT '{}', steps TEXT NOT NULL DEFAULT '', checked_at TEXT, position INTEGER NOT NULL DEFAULT 0, removed_at TEXT, updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, id)
);
CREATE TABLE IF NOT EXISTS app_content_planner__accounts (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, platform_id TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'profile', name TEXT NOT NULL,
  handle TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '', checked_at TEXT, signed_in_as TEXT NOT NULL DEFAULT '', signed_out_at TEXT, paused_at TEXT, strategy TEXT NOT NULL DEFAULT '{}',
  import_key TEXT, position INTEGER NOT NULL DEFAULT 0, removed_at TEXT, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS app_content_planner__posts (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, account_id TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '',
  format TEXT NOT NULL DEFAULT 'text', media TEXT NOT NULL DEFAULT '[]', media_key TEXT NOT NULL DEFAULT '', day TEXT, time TEXT, zone TEXT NOT NULL DEFAULT 'UTC',
  status TEXT NOT NULL DEFAULT 'draft', revision INTEGER NOT NULL DEFAULT 1, approved_revision INTEGER, approved_at TEXT,
  link TEXT, published_at TEXT, link_check TEXT NOT NULL DEFAULT '', link_checked_at TEXT, problem TEXT NOT NULL DEFAULT '', problem_kind TEXT NOT NULL DEFAULT '', topic TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '',
  sent_to TEXT NOT NULL DEFAULT '', poster TEXT, tidied_at TEXT, reminded_at TEXT, import_key TEXT, removed_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS app_content_planner__events (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, post_id TEXT NOT NULL, revision INTEGER NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '', at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS app_content_planner__notes (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, account_id TEXT, body TEXT NOT NULL, source TEXT NOT NULL DEFAULT '', import_key TEXT,
  removed_at TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS app_content_planner__settings (user_id TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS app_content_planner__posts_day ON app_content_planner__posts (user_id, day, time);
CREATE UNIQUE INDEX IF NOT EXISTS app_content_planner__posts_import ON app_content_planner__posts (user_id, import_key);
CREATE UNIQUE INDEX IF NOT EXISTS app_content_planner__accounts_import ON app_content_planner__accounts (user_id, import_key);
CREATE UNIQUE INDEX IF NOT EXISTS app_content_planner__notes_import ON app_content_planner__notes (user_id, import_key);
CREATE INDEX IF NOT EXISTS app_content_planner__events_post ON app_content_planner__events (user_id, post_id, at);
