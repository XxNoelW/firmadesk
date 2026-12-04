-- FirmaDesk AI advisor (Phase 4).
-- Do not apply this file until Phase 4. The remote deploy script applies only 0001_init.sql.

CREATE TABLE ai_messages (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_ai_messages_company_user
  ON ai_messages (company_id, user_id, created_at);

CREATE TABLE ai_usage (
  user_id TEXT NOT NULL,
  company_id TEXT NOT NULL,
  day TEXT NOT NULL,
  message_count INTEGER NOT NULL,
  PRIMARY KEY (user_id, company_id, day)
);
