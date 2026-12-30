-- What the owner was already told about, so nothing is said twice.
CREATE TABLE IF NOT EXISTS app_content_planner__told (
  user_id TEXT NOT NULL, kind TEXT NOT NULL, item TEXT NOT NULL, at TEXT NOT NULL,
  PRIMARY KEY (user_id, kind, item)
);
