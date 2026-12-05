/**
 * Startup environment validation for the custom Node.js server.
 */

export const REQUIRED_ENV_VARS = [
  "CLERK_SECRET_KEY",
  "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY",
  "MONGODB_URI",
  "ENCRYPTION_KEY",
] as const;

export type EnvValidationResult =
  | { ok: true }
  | { ok: false; missing: string[]; invalid: string[] };

export function validateServerEnv(
  env: Record<string, string | undefined> = process.env
): EnvValidationResult {
  const missing: string[] = [];
  const invalid: string[] = [];

  for (const key of REQUIRED_ENV_VARS) {
    if (!env[key]) {
      missing.push(key);
    }
  }

  if (env.ENCRYPTION_KEY && !/^[0-9a-fA-F]{64}$/.test(env.ENCRYPTION_KEY)) {
    invalid.push("ENCRYPTION_KEY must be a 64-character hex string");
  }

  if (missing.length > 0 || invalid.length > 0) {
    return { ok: false, missing, invalid };
  }

  return { ok: true };
}
