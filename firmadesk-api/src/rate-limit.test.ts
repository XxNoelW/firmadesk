import assert from "node:assert/strict";
import { test } from "node:test";
import { nextBucket, retryAfterSeconds, WINDOW_MS } from "./rate-limit.ts";

test("rate-limit window resets after 15 minutes and counts inside it", () => {
  const start = 1_700_000_000_000;
  const first = nextBucket(null, start);
  assert.deepEqual(first, { attempts: 1, window_start: start });
  const second = nextBucket(first, start + 1000);
  assert.equal(second.attempts, 2);
  assert.equal(second.window_start, start);
  const tenth = { attempts: 10, window_start: start };
  const blocked = nextBucket(tenth, start + 60_000);
  assert.equal(blocked.attempts, 11);
  assert.ok(blocked.attempts > 10);
  const later = nextBucket(blocked, start + WINDOW_MS + 1);
  assert.deepEqual(later, { attempts: 1, window_start: start + WINDOW_MS + 1 });
  const retry = retryAfterSeconds(start, start + 60_000);
  assert.equal(retry, Math.ceil((WINDOW_MS - 60_000) / 1000));
});
