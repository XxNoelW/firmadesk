-- FirmaDesk team chat and custom roles.
-- Additive only: new tables, no changes to existing ones.

CREATE TABLE company_roles (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  -- Comma-separated permission names, see src/permissions.ts.
  permissions TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_company_roles_company ON company_roles (company_id);

CREATE TABLE member_roles (
  company_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role_id TEXT NOT NULL,
  PRIMARY KEY (company_id, user_id, role_id)
);

CREATE INDEX idx_member_roles_role ON member_roles (role_id);

-- channel is 'general' or 'dm:<smaller user id>:<larger user id>'.
CREATE TABLE chat_messages (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  channel TEXT NOT NULL,
  sender_id TEXT NOT NULL REFERENCES users(id),
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_chat_messages_channel ON chat_messages (company_id, channel, created_at);
