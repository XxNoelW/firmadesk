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
  /** Optional. Unused in Phase 1; auth works without it. */
  AGENTMAIL_API_KEY?: string;
}
