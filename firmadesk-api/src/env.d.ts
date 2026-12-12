interface Env {
  DB: D1Database;
  /** Workers AI binding. Production runs the model in advisor.ts. */
  AI?: {
    run: (model: string, input: unknown, options?: { rejectIfBusy?: boolean }) => Promise<unknown>;
  };
  /**
   * Test-only. When set, the advisor does not call Workers AI.
   * "fail" forces 503. Any other value returns a fixed reply.
   * Do not set this on the production Worker.
   */
  AI_MOCK?: string;
  /** 32-byte AES-GCM key, hex-encoded (64 hex characters). Required for join codes. */
  JOIN_CODE_KEY?: string;
  /** payhub's private Accounts entrypoint (EDUW Account): sign-in codes and visit counts. */
  ACCOUNTS?: {
    exchange(body: { client_id: string; code: string; code_verifier: string; redirect_uri: string }): Promise<{
      error?: string;
      account?: { id: string; email: string; email_verified: boolean; name: string };
    }>;
    seen(accountId: string, site: string): Promise<void>;
    exists(accountId: string): Promise<boolean>;
    plan(accountId: string): Promise<{ tier: string | null; unlocks: string[]; ultra: boolean; member?: boolean; max?: boolean }>;
  };
  /** Test-only: "on" keeps the old email/password sign-up for the local test suite. Never set in production. */
  TEST_PASSWORD_AUTH?: string;
}
