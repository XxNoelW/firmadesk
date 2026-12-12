-- API keys for AI agents (EDUW members). A key acts as the person who made it,
-- but only inside one company and only for everyday work (see src/api-keys.ts).
-- Only a SHA-256 hash of the key is stored; the key itself is shown once.

CREATE TABLE api_keys (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  prefix TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);
CREATE INDEX idx_api_keys_company ON api_keys (company_id);
CREATE INDEX idx_api_keys_user ON api_keys (user_id);
