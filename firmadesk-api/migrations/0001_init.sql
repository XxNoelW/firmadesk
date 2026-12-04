-- FirmaDesk: users, sessions, companies, memberships, join codes,
-- transactions, audit trail, and tasks.

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  email_normalized TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  display_name TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'hu' CHECK (language IN ('hu', 'en')),
  created_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_sessions_user_id ON sessions (user_id);
CREATE INDEX idx_sessions_expires_at ON sessions (expires_at);

CREATE TABLE rate_limits (
  bucket TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);

CREATE TABLE companies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'HUF' CHECK (currency = 'HUF'),
  ai_enabled INTEGER NOT NULL DEFAULT 0 CHECK (ai_enabled IN (0, 1))
);

CREATE TABLE memberships (
  user_id TEXT NOT NULL REFERENCES users(id),
  company_id TEXT NOT NULL REFERENCES companies(id),
  role TEXT NOT NULL CHECK (role IN ('owner', 'manager', 'worker')),
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, company_id)
);

CREATE INDEX idx_memberships_company_id ON memberships (company_id);
CREATE UNIQUE INDEX idx_memberships_one_owner
  ON memberships (company_id) WHERE role = 'owner';

CREATE TABLE join_codes (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  code_hash TEXT NOT NULL UNIQUE,
  code_ciphertext TEXT NOT NULL,
  code_iv TEXT NOT NULL,
  role_on_join TEXT NOT NULL CHECK (role_on_join IN ('manager', 'worker')),
  expires_at INTEGER,
  max_uses INTEGER,
  use_count INTEGER NOT NULL DEFAULT 0,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id)
);

CREATE INDEX idx_join_codes_company_id ON join_codes (company_id);

CREATE TABLE transactions (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
  amount INTEGER NOT NULL CHECK (amount >= 1 AND amount <= 1000000000),
  currency TEXT NOT NULL DEFAULT 'HUF' CHECK (currency = 'HUF'),
  entry_date TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('sales', 'materials', 'travel', 'fees', 'other')),
  note TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_by TEXT REFERENCES users(id),
  updated_at INTEGER
);

CREATE INDEX idx_transactions_company_date
  ON transactions (company_id, entry_date, created_at);

CREATE TABLE transaction_audit (
  id TEXT PRIMARY KEY,
  transaction_id TEXT NOT NULL,
  company_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('create', 'update', 'delete')),
  actor_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  snapshot TEXT NOT NULL
);

CREATE INDEX idx_transaction_audit_company ON transaction_audit (company_id, at);
CREATE INDEX idx_transaction_audit_tx ON transaction_audit (transaction_id);

CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  title TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL CHECK (status IN ('todo', 'in_progress', 'done')),
  assignee_id TEXT REFERENCES users(id),
  due_date TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  completed_at INTEGER
);

CREATE INDEX idx_tasks_company_status ON tasks (company_id, status);
CREATE INDEX idx_tasks_company_assignee ON tasks (company_id, assignee_id);
