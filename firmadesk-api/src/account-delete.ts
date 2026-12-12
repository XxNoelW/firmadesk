// When someone deletes their EDUW Account, FirmaDesk forgets them too:
//  - companies only they are in are deleted completely;
//  - companies shared with others are handed to the next person
//    (a manager first, otherwise the longest-standing member), so the
//    team keeps its books;
//  - their logins, memberships, roles and AI chats are removed;
//  - what they wrote in shared companies (bookings, tasks, chat) stays for
//    the team, shown as "Deleted user"; their name and email are erased.

/** Every statement that removes one company and all its data. */
export async function companyWipeStatements(db: D1Database, companyId: string): Promise<D1PreparedStatement[]> {
  const tables = await db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('ai_messages', 'ai_usage', 'chat_messages', 'member_roles', 'company_roles', 'api_keys')",
  ).all<{ name: string }>();
  const names = new Set((tables.results ?? []).map((row) => row.name));
  const statements: D1PreparedStatement[] = [];
  if (names.has("ai_usage")) {
    statements.push(db.prepare("DELETE FROM ai_usage WHERE company_id = ?").bind(companyId));
    statements.push(db.prepare("DELETE FROM ai_usage WHERE company_id = ?").bind(`entries:${companyId}`));
  }
  if (names.has("ai_messages")) {
    statements.push(db.prepare("DELETE FROM ai_messages WHERE company_id = ?").bind(companyId));
  }
  for (const table of ["chat_messages", "member_roles", "company_roles", "api_keys"]) {
    if (names.has(table)) statements.push(db.prepare(`DELETE FROM ${table} WHERE company_id = ?`).bind(companyId));
  }
  statements.push(
    db.prepare("DELETE FROM transaction_audit WHERE company_id = ?").bind(companyId),
    db.prepare("DELETE FROM transactions WHERE company_id = ?").bind(companyId),
    db.prepare("DELETE FROM tasks WHERE company_id = ?").bind(companyId),
    db.prepare("DELETE FROM join_codes WHERE company_id = ?").bind(companyId),
    db.prepare("DELETE FROM memberships WHERE company_id = ?").bind(companyId),
    db.prepare("DELETE FROM companies WHERE id = ?").bind(companyId),
  );
  return statements;
}

export async function forgetUser(env: Env, userId: string): Promise<{ companiesDeleted: number; companiesHandedOver: number }> {
  const db = env.DB;
  let companiesDeleted = 0;
  let companiesHandedOver = 0;
  const owned = await db.prepare("SELECT company_id FROM memberships WHERE user_id = ? AND role = 'owner'").bind(userId).all<{ company_id: string }>();
  for (const { company_id: companyId } of owned.results ?? []) {
    const next = await db.prepare(
      `SELECT user_id FROM memberships WHERE company_id = ? AND user_id != ?
       ORDER BY CASE role WHEN 'manager' THEN 0 ELSE 1 END, joined_at, user_id LIMIT 1`,
    ).bind(companyId, userId).first<{ user_id: string }>();
    if (!next) {
      await db.batch(await companyWipeStatements(db, companyId));
      companiesDeleted++;
    } else {
      // Remove the old owner first: only one owner is allowed per company.
      await db.batch([
        db.prepare("DELETE FROM memberships WHERE company_id = ? AND user_id = ?").bind(companyId, userId),
        db.prepare("UPDATE memberships SET role = 'owner' WHERE company_id = ? AND user_id = ?").bind(companyId, next.user_id),
      ]);
      companiesHandedOver++;
    }
  }
  const gone = `deleted-${userId}@deleted.invalid`;
  await db.batch([
    db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM api_keys WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM memberships WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM member_roles WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM ai_messages WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM ai_usage WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM join_codes WHERE created_by = ?").bind(userId),
    db.prepare("UPDATE tasks SET assignee_id = NULL WHERE assignee_id = ?").bind(userId),
    db.prepare(
      `UPDATE users SET email = ?, email_normalized = ?, password_hash = '', password_salt = '',
       display_name = 'Deleted user', eduw_id = NULL WHERE id = ?`,
    ).bind(gone, gone, userId),
  ]);
  // Nothing of theirs left in shared companies: remove the user row completely.
  const left = await db.prepare(
    `SELECT (SELECT COUNT(*) FROM companies WHERE created_by = ?1)
          + (SELECT COUNT(*) FROM transactions WHERE created_by = ?1 OR updated_by = ?1)
          + (SELECT COUNT(*) FROM tasks WHERE created_by = ?1)
          + (SELECT COUNT(*) FROM chat_messages WHERE sender_id = ?1) AS n`,
  ).bind(userId).first<{ n: number }>();
  if (!left?.n) await db.prepare("DELETE FROM users WHERE id = ?").bind(userId).run();
  return { companiesDeleted, companiesHandedOver };
}

export async function deleteByEduwId(env: Env, eduwId: string): Promise<number> {
  if (!eduwId) return 0;
  const { results } = await env.DB.prepare("SELECT id FROM users WHERE eduw_id = ?").bind(eduwId).all<{ id: string }>();
  for (const u of results ?? []) await forgetUser(env, u.id);
  return (results ?? []).length;
}
