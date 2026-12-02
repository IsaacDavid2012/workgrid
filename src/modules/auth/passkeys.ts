import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
  type RegistrationResponseJSON,
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
} from "@simplewebauthn/server";
import { eq } from "drizzle-orm";
import { getDb } from "../../db/index";
import { passkeys, users, type UserRow } from "../../db/schema";
import { getConfig } from "../../lib/config";
import { newId } from "../../lib/id";
import { randomToken } from "../../lib/crypto";

interface PendingChallenge {
  challenge: string;
  userId?: string;
  expiresAt: number;
}

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const challenges = new Map<string, PendingChallenge>();

function pruneChallenges(): void {
  const now = Date.now();
  for (const [k, v] of challenges.entries()) {
    if (v.expiresAt <= now) challenges.delete(k);
  }
}

export async function createPasskeyRegistrationOptions(
  user: UserRow,
  rpName: string,
) {
  pruneChallenges();
  const db = getDb();
  const existing = db
    .select()
    .from(passkeys)
    .where(eq(passkeys.userId, user.id))
    .all();

  const { rpId } = getConfig();
  const options = await generateRegistrationOptions({
    rpName,
    rpID: rpId,
    userName: user.email,
    userDisplayName: user.displayName,
    userID: new TextEncoder().encode(user.id),
    attestationType: "none",
    excludeCredentials: existing.map((p) => ({
      id: p.credentialId,
      transports: JSON.parse(p.transportsJson) as AuthenticatorTransportFuture[],
    })),
    authenticatorSelection: {
      residentKey: "preferred",
      userVerification: "preferred",
    },
  });

  const challengeKey = `reg:${user.id}`;
  challenges.set(challengeKey, {
    challenge: options.challenge,
    userId: user.id,
    expiresAt: Date.now() + CHALLENGE_TTL_MS,
  });

  return options;
}

export async function verifyAndSavePasskeyRegistration(
  user: UserRow,
  response: RegistrationResponseJSON,
  name: string,
) {
  const challengeKey = `reg:${user.id}`;
  const pending = challenges.get(challengeKey);
  if (!pending || pending.expiresAt <= Date.now()) {
    challenges.delete(challengeKey);
    throw new Error("Passkey registration challenge expired or missing");
  }
  challenges.delete(challengeKey);

  const { rpId, appOrigin } = getConfig();
  const verification = await verifyRegistrationResponse({
    response,
    expectedChallenge: pending.challenge,
    expectedOrigin: appOrigin,
    expectedRPID: rpId,
  });

  if (!verification.verified || !verification.registrationInfo) {
    throw new Error("Passkey registration verification failed");
  }

  const { credential } = verification.registrationInfo;
  const db = getDb();
  const now = Date.now();
  const row = {
    id: newId("psk"),
    userId: user.id,
    credentialId: credential.id,
    publicKey: Buffer.from(credential.publicKey).toString("base64url"),
    counter: credential.counter,
    transportsJson: JSON.stringify(credential.transports ?? []),
    name: name.trim() || "Passkey",
    createdAt: now,
    lastUsedAt: null,
  };

  db.insert(passkeys).values(row).run();
  return row;
}

export async function createPasskeyLoginOptions(email?: string) {
  pruneChallenges();
  const db = getDb();
  const { rpId } = getConfig();

  let allowCredentials: Array<{
    id: string;
    transports?: AuthenticatorTransportFuture[];
  }> = [];

  if (email) {
    const user = db
      .select()
      .from(users)
      .where(eq(users.email, email.toLowerCase().trim()))
      .get();
    if (user && !user.disabled) {
      const userPasskeys = db
        .select()
        .from(passkeys)
        .where(eq(passkeys.userId, user.id))
        .all();
      allowCredentials = userPasskeys.map((p) => ({
        id: p.credentialId,
        transports: JSON.parse(p.transportsJson) as AuthenticatorTransportFuture[],
      }));
    }
  }

  const options = await generateAuthenticationOptions({
    rpID: rpId,
    userVerification: "preferred",
    allowCredentials: allowCredentials.length > 0 ? allowCredentials : undefined,
  });

  const challengeId = randomToken(16);
  challenges.set(`auth:${challengeId}`, {
    challenge: options.challenge,
    expiresAt: Date.now() + CHALLENGE_TTL_MS,
  });

  return { challengeId, options };
}

export async function verifyPasskeyLogin(
  challengeId: string,
  response: AuthenticationResponseJSON,
): Promise<UserRow> {
  const key = `auth:${challengeId}`;
  const pending = challenges.get(key);
  if (!pending || pending.expiresAt <= Date.now()) {
    challenges.delete(key);
    throw new Error("Passkey login challenge expired or missing");
  }
  challenges.delete(key);

  const db = getDb();
  const stored = db
    .select()
    .from(passkeys)
    .where(eq(passkeys.credentialId, response.id))
    .get();
  if (!stored) {
    throw new Error("Passkey not recognized");
  }

  const user = db.select().from(users).where(eq(users.id, stored.userId)).get();
  if (!user || user.disabled) {
    throw new Error("Account disabled or not found");
  }

  const { rpId, appOrigin } = getConfig();
  const verification = await verifyAuthenticationResponse({
    response,
    expectedChallenge: pending.challenge,
    expectedOrigin: appOrigin,
    expectedRPID: rpId,
    credential: {
      id: stored.credentialId,
      publicKey: new Uint8Array(Buffer.from(stored.publicKey, "base64url")),
      counter: stored.counter,
      transports: JSON.parse(stored.transportsJson) as AuthenticatorTransportFuture[],
    },
  });

  if (!verification.verified) {
    throw new Error("Passkey authentication failed");
  }

  db.update(passkeys)
    .set({
      counter: verification.authenticationInfo.newCounter,
      lastUsedAt: Date.now(),
    })
    .where(eq(passkeys.id, stored.id))
    .run();

  return user;
}
