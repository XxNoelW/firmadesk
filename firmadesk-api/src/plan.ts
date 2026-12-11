// Super Company: FirmaDesk's paid plan, bought by the company owner on the EDUW
// Account page (EDUW Max and Ultra include it). It unlocks the AI advisor and
// AI money entries for the whole company. EDUW Ultra also gives more AI messages.
export const UPGRADE_URL = "https://eduw.knoel99-morcik.workers.dev/account/upgrade?site=firmadesk";
export const ULTRA_AI_FACTOR = 3;

export type CompanyPlan = { superCompany: boolean; ultra: boolean };

export async function companyPlan(env: Env, companyId: string): Promise<CompanyPlan> {
  // Local test runs (no EDUW Account to ask): nothing to check there.
  if (!env.ACCOUNTS || env.TEST_PASSWORD_AUTH === "on") return { superCompany: true, ultra: false };
  const owner = await env.DB.prepare(
    `SELECT u.eduw_id FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.company_id = ? AND m.role = 'owner'`,
  ).bind(companyId).first<{ eduw_id: string | null }>();
  if (!owner?.eduw_id) return { superCompany: false, ultra: false };
  try {
    const plan = await env.ACCOUNTS.plan(owner.eduw_id);
    return { superCompany: !!plan?.unlocks?.includes("firmadesk"), ultra: !!plan?.ultra };
  } catch {
    return { superCompany: false, ultra: false };
  }
}
