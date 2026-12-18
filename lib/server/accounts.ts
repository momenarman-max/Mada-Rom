import {
  argon2,
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import type { User } from "../model";
import {
  check,
  type Fields,
  parseEmail,
  parsePassword,
  profile,
  text,
} from "./input";
import { rows } from "./storage";

const idleTime = 30 * 60_000;
export const maxAge = 12 * 60 * 60;
const derive = promisify(argon2);
const digest = (input: string) =>
  createHash("sha256").update(input).digest("hex");

type Account = {
  id: string;
  email: string;
  profile: string;
  password_hash: string;
  revision: string;
};

async function hashPassword(
  message: string,
  nonce = randomBytes(16).toString("hex"),
) {
  const key = await derive("argon2id", {
    message,
    nonce: Buffer.from(nonce, "hex"),
    memory: 19456,
    passes: 2,
    parallelism: 1,
    tagLength: 32,
  });
  return nonce + "." + key.toString("hex");
}

function newCode() {
  return randomBytes(16)
    .toString("hex")
    .toUpperCase()
    .match(/.{4}/g)!
    .join("-");
}

async function limit(bucket: string) {
  const now = Date.now();
  await rows("DELETE FROM rom_private.limits WHERE until_ms <= $1", now);
  const [rate] = await rows<{ hits: number }>(
    `INSERT INTO rom_private.limits (bucket, hits, until_ms) VALUES ($1, 1, $2)
     ON CONFLICT (bucket) DO UPDATE SET hits = limits.hits + 1 RETURNING hits`,
    digest(bucket),
    now + 5 * 60_000,
  );
  check(rate.hits <= 10, "rate_limit", 429);
}

export function publicUser(account: Account): User {
  return {
    ...JSON.parse(account.profile),
    id: account.id,
    email: account.email,
  };
}

export async function register(fields: Fields) {
  const email = parseEmail(fields.email);
  const details = profile(fields);
  const password = parsePassword(fields.password);
  await limit("register:" + email);
  const recoveryCode = newCode();
  const [account] = await rows<Account>(
    `INSERT INTO rom_private.accounts (id, email, profile, password_hash, recovery_hash, revision)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (email) DO NOTHING RETURNING id, email, profile, password_hash, revision`,
    randomUUID(),
    email,
    JSON.stringify(details),
    await hashPassword(password),
    digest(recoveryCode),
    randomUUID(),
  );
  check(account, "email_taken", 409);
  return { account, recoveryCode };
}

async function verify(account: Account | undefined, password: unknown) {
  check(
    typeof password === "string" && password.length <= 256,
    "credentials",
    401,
  );
  // Do the same password work for an unrecognised address.
  const hash = await hashPassword(
    password,
    account?.password_hash.split(".")[0],
  );
  check(
    account &&
      timingSafeEqual(Buffer.from(account.password_hash), Buffer.from(hash)),
    "credentials",
    401,
  );
}

export async function login(fields: Fields) {
  const email = parseEmail(fields.email);
  await limit("login:" + email);
  const [account] = await rows<Account>(
    "SELECT id, email, profile, password_hash, revision FROM rom_private.accounts WHERE email = $1",
    email,
  );
  await verify(account, fields.password);
  return account;
}

export async function reset(fields: Fields) {
  const email = parseEmail(fields.email);
  const password = parsePassword(fields.password);
  const code = text(fields.recoveryCode, 64)
    .toUpperCase()
    .replace(/[\s-]/g, "");
  await limit("reset:" + email);
  check(/^[A-F0-9]{32}$/.test(code), "recovery", 401);
  const recoveryCode = newCode();
  // A single conditional write consumes the old code and invalidates every old login.
  const [account] = await rows<Account>(
    `UPDATE rom_private.accounts SET password_hash = $1, recovery_hash = $2, revision = $3
     WHERE email = $4 AND recovery_hash = $5 RETURNING id, email, profile, password_hash, revision`,
    await hashPassword(password),
    digest(recoveryCode),
    randomUUID(),
    email,
    digest(code.match(/.{4}/g)!.join("-")),
  );
  check(account, "recovery", 401);
  return { account, recoveryCode };
}

export async function updateProfile(current: Account, fields: Fields) {
  const email = parseEmail(fields.email ?? current.email);
  const details = profile({ ...publicUser(current), ...fields });
  const password = fields.password ? parsePassword(fields.password) : undefined;
  const rotate = email !== current.email || password !== undefined;
  if (rotate) {
    await limit("change:" + current.id);
    await verify(current, fields.currentPassword);
  }
  try {
    const [account] = await rows<Account>(
      `UPDATE rom_private.accounts SET email = $1, profile = $2, password_hash = $3, revision = $4
       WHERE id = $5 AND revision = $6 RETURNING id, email, profile, password_hash, revision`,
      email,
      JSON.stringify(details),
      password ? await hashPassword(password) : current.password_hash,
      rotate ? randomUUID() : current.revision,
      current.id,
      current.revision,
    );
    check(account, "expired", 401);
    return account;
  } catch (error) {
    const dbError = error as { code?: string; errcode?: number };
    check(
      dbError.code !== "23505" && dbError.errcode !== 2067,
      "email_taken",
      409,
    );
    throw error;
  }
}

export async function issue(account: Account) {
  const now = Date.now();
  const token = randomBytes(32).toString("hex");
  await rows(
    "DELETE FROM rom_private.logins WHERE idle_until <= $1 OR expires_at <= $1",
    now,
  );
  const [created] = await rows(
    `INSERT INTO rom_private.logins (token_hash, owner_id, revision, expires_at, idle_until)
     SELECT $1, id, revision, $4, $5 FROM rom_private.accounts
     WHERE id = $2 AND revision = $3 RETURNING owner_id`,
    digest(token),
    account.id,
    account.revision,
    now + maxAge * 1000,
    now + idleTime,
  );
  check(created, "expired", 401);
  return token;
}

export async function signedIn(token: string) {
  if (!token) return;
  const now = Date.now();
  const [login] = await rows(
    `UPDATE rom_private.logins SET idle_until = $1
     WHERE token_hash = $2 AND idle_until > $3 AND expires_at > $3 RETURNING owner_id, revision`,
    now + idleTime,
    digest(token),
    now,
  );
  if (!login) return;
  const [account] = await rows<Account>(
    "SELECT id, email, profile, password_hash, revision FROM rom_private.accounts WHERE id = $1 AND revision = $2",
    login.owner_id,
    login.revision,
  );
  return account;
}

export async function logout(token: string) {
  if (token)
    await rows(
      "DELETE FROM rom_private.logins WHERE token_hash = $1",
      digest(token),
    );
}
