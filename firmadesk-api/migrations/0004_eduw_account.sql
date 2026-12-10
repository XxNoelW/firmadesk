-- EDUW Account: one login shared by every EDUW site.
-- eduw_id links a FirmaDesk user to their central EDUW Account.
-- Users made through EDUW have no FirmaDesk password (empty hash).

ALTER TABLE users ADD COLUMN eduw_id TEXT;
CREATE UNIQUE INDEX idx_users_eduw_id ON users (eduw_id);
