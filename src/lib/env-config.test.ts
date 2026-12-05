import { describe, it, expect } from "vitest";
import { validateServerEnv } from "./env-config";

describe("validateServerEnv", () => {
  const validEnv = {
    CLERK_SECRET_KEY: "sk_test_123",
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_123",
    MONGODB_URI: "mongodb://localhost:27017/vaani",
    ENCRYPTION_KEY: "a".repeat(64),
  };

  it("passes when all required variables and 64-hex encryption key are present", () => {
    expect(validateServerEnv(validEnv)).toEqual({ ok: true });
  });

  it("reports missing required variables", () => {
    const res = validateServerEnv({ ENCRYPTION_KEY: "a".repeat(64) });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.missing).toContain("CLERK_SECRET_KEY");
      expect(res.missing).toContain("MONGODB_URI");
    }
  });

  it("rejects non-64-hex ENCRYPTION_KEY", () => {
    const res = validateServerEnv({ ...validEnv, ENCRYPTION_KEY: "not-hex" });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.invalid.length).toBe(1);
    }
  });
});
