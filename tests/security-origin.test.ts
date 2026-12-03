import { test } from "node:test";
import assert from "node:assert/strict";
import { AccessError, checkOrigin } from "@hr/security";

const methods = ["POST", "PUT", "PATCH", "DELETE"];
const localOrigins = ["http://localhost:3000", "http://127.0.0.1:3000", "http://[::1]:3000"];
const forbidden = (method: string, origin: string | undefined, allowed: string) =>
  assert.throws(() => checkOrigin(method, origin, allowed), (error: unknown) => error instanceof AccessError && error.status === 403);

test("local HTTP mutations accept loopback aliases on the configured port", () => {
  for (const allowed of localOrigins) for (const origin of localOrigins) for (const method of methods)
    assert.doesNotThrow(() => checkOrigin(method, origin, allowed));
});

test("local origin checks reject missing, malformed, remote and different-port origins", () => {
  for (const origin of [undefined, "", "null", "invalid", "http://localhost:3001", "http://127.0.0.1", "https://localhost:3000",
    "http://192.168.1.10:3000", "http://127.0.0.2:3000", "http://localhost.evil.test:3000", "http://evil.test:3000",
    "http://localhost:3000/", "http://user@localhost:3000", "http://localhost:3000/path", "http://localhost:3000?query",
    "http://localhost:3000, http://evil.test"]) for (const method of methods)
    forbidden(method, origin, localOrigins[0]);
});

test("HTTPS and nonlocal deployments require the exact configured origin", () => {
  for (const allowed of ["https://hr.example.test", "https://localhost:3000", "http://hr.example.test:3000"]) {
    for (const method of methods) {
      assert.doesNotThrow(() => checkOrigin(method, allowed, allowed));
      for (const origin of [...localOrigins, "https://evil.test", undefined]) forbidden(method, origin, allowed);
    }
  }
});

test("read-only requests remain usable without an Origin header", () => {
  for (const method of ["GET", "HEAD", "OPTIONS"])
    assert.doesNotThrow(() => checkOrigin(method, undefined, localOrigins[0]));
});
