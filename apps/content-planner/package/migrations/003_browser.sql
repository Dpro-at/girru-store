-- The browser the owner signs in with for one account. No row: the usual one from the settings.
CREATE TABLE IF NOT EXISTS app_content_planner__browsers (
  user_id TEXT NOT NULL, account_id TEXT NOT NULL, browser TEXT NOT NULL, name TEXT NOT NULL,
  PRIMARY KEY (user_id, account_id)
);
