interface Env {
  DB: D1Database;
  /** 32-byte AES-GCM key, hex-encoded (64 hex characters). Required for join codes. */
  JOIN_CODE_KEY?: string;
  /** Optional. Unused in Phase 1; auth works without it. */
  AGENTMAIL_API_KEY?: string;
}
