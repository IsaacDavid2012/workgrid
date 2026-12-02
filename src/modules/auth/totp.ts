import crypto from "node:crypto";
import * as OTPAuth from "otpauth";
import QRCode from "qrcode";
import { eq } from "drizzle-orm";
import { getDb } from "../../db/index";
import { users, type UserRow } from "../../db/schema";
import { decryptSecret, encryptSecret, sha256Hex } from "../../lib/crypto";

export interface TotpSetupResult {
  secretBase32: string;
  otpauthUrl: string;
  qrCodeDataUrl: string;
}

export async function beginTotpSetup(
  user: UserRow,
  issuer: string,
): Promise<TotpSetupResult> {
  const secret = new OTPAuth.Secret({ size: 20 });
  const totp = new OTPAuth.TOTP({
    issuer,
    label: user.email,
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret,
  });

  const secretBase32 = secret.base32;
  const otpauthUrl = totp.toString();
  const qrCodeDataUrl = await QRCode.toDataURL(otpauthUrl, {
    width: 240,
    margin: 2,
  });

  // Store encrypted pending secret (totpEnabled remains false until verified)
  const db = getDb();
  db.update(users)
    .set({
      totpSecretEnc: encryptSecret(secretBase32),
      updatedAt: Date.now(),
    })
    .where(eq(users.id, user.id))
    .run();

  return { secretBase32, otpauthUrl, qrCodeDataUrl };
}

export function verifyTotpCode(secretBase32: string, code: string): boolean {
  const clean = code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(clean)) return false;

  const totp = new OTPAuth.TOTP({
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });

  const delta = totp.validate({ token: clean, window: 1 });
  return delta !== null;
}

export function generateRecoveryCodes(count = 10): {
  plaintext: string[];
  hashes: string[];
} {
  const plaintext: string[] = [];
  const hashes: string[] = [];
  for (let i = 0; i < count; i++) {
    const partA = crypto.randomBytes(3).toString("hex").toUpperCase();
    const partB = crypto.randomBytes(3).toString("hex").toUpperCase();
    const code = `${partA}-${partB}`;
    plaintext.push(code);
    hashes.push(sha256Hex(code));
  }
  return { plaintext, hashes };
}

export function enableTotpForUser(
  user: UserRow,
  code: string,
): { ok: true; recoveryCodes: string[] } | { ok: false; reason: string } {
  if (!user.totpSecretEnc) {
    return { ok: false, reason: "TOTP setup has not been started" };
  }
  const secretBase32 = decryptSecret(user.totpSecretEnc);
  if (!verifyTotpCode(secretBase32, code)) {
    return { ok: false, reason: "Invalid 6-digit authenticator code" };
  }

  const { plaintext, hashes } = generateRecoveryCodes(10);
  const db = getDb();
  db.update(users)
    .set({
      totpEnabled: true,
      recoveryCodesHash: JSON.stringify(hashes),
      updatedAt: Date.now(),
    })
    .where(eq(users.id, user.id))
    .run();

  return { ok: true, recoveryCodes: plaintext };
}

export function verifyUserTotpOrRecoveryCode(user: UserRow, inputCode: string): boolean {
  if (!user.totpEnabled || !user.totpSecretEnc) return true;
  const trimmed = inputCode.trim();
  if (!trimmed) return false;

  // 1. Check 6-digit TOTP code
  const secretBase32 = decryptSecret(user.totpSecretEnc);
  if (verifyTotpCode(secretBase32, trimmed)) {
    return true;
  }

  // 2. Check single-use recovery code
  if (user.recoveryCodesHash) {
    const normalized = trimmed.toUpperCase();
    const inputHash = sha256Hex(normalized);
    const hashes = JSON.parse(user.recoveryCodesHash) as string[];
    const idx = hashes.indexOf(inputHash);
    if (idx !== -1) {
      hashes.splice(idx, 1);
      const db = getDb();
      db.update(users)
        .set({
          recoveryCodesHash: JSON.stringify(hashes),
          updatedAt: Date.now(),
        })
        .where(eq(users.id, user.id))
        .run();
      return true;
    }
  }

  return false;
}

export function disableTotpForUser(userId: string): void {
  const db = getDb();
  db.update(users)
    .set({
      totpEnabled: false,
      totpSecretEnc: null,
      recoveryCodesHash: null,
      updatedAt: Date.now(),
    })
    .where(eq(users.id, userId))
    .run();
}
