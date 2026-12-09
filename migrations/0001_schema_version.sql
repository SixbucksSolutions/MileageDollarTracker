-- Records which version of the database schema is in place.
-- Rule: every later migration MUST insert its own row here, with the next version number.
CREATE TABLE IF NOT EXISTS schema_version (
	version INTEGER PRIMARY KEY,
	applied_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO schema_version (version) VALUES (1);
