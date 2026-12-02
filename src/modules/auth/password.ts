import argon2 from "argon2";

export const MIN_PASSWORD_LENGTH = 10;

export function validatePasswordStrength(password: string): { ok: boolean; reason?: string } {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    return {
      ok: false,
      reason: `Password must be at least ${MIN_PASSWORD_LENGTH} characters long`,
    };
  }
  if (password.length > 128) {
    return { ok: false, reason: "Password must be at most 128 characters long" };
  }
  return { ok: true };
}

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 65536, // 64 MiB
    timeCost: 3,
    parallelism: 1,
  });
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}
