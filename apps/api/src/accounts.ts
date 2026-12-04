import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { pool, query, queryOne, waitForDb } from "./db.ts";

// Accounts allowed to call the API. They live in their own schema, which the
// seeder never touches, so reseeding the demo data keeps them.

const scryptAsync = promisify(scrypt) as (password: string, salt: Buffer, keyLength: number) => Promise<Buffer>;
const KEY_LENGTH = 64;

export interface Account {
  id: number;
  email: string;
  passwordHash: string;
  enabled: boolean;
  createdAt: Date;
  lastLoginAt: Date | null;
}

/** `scrypt$<salt>$<key>`, both base64url. Only the hash is ever stored. */
export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, KEY_LENGTH);
  return `scrypt$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

export async function verifyPassword(password: string, stored: string) {
  const [scheme, salt, key] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !key) return false;
  const expected = Buffer.from(key, "base64url");
  const actual = await scryptAsync(password, Buffer.from(salt, "base64url"), expected.length);
  return timingSafeEqual(actual, expected);
}

export async function ensureAccountsTable() {
  await pool.query(`
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE TABLE IF NOT EXISTS auth.accounts (
      id            integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      email         text NOT NULL UNIQUE,
      password_hash text NOT NULL,
      -- A disabled account cannot log in and its existing tokens stop working.
      enabled       boolean NOT NULL DEFAULT true,
      created_at    timestamptz NOT NULL DEFAULT now(),
      last_login_at timestamptz
    )`);
}

const normalise = (email: string) => email.trim().toLowerCase();

export function findAccountByEmail(email: string) {
  return queryOne<Account>("SELECT * FROM auth.accounts WHERE email = $1", [normalise(email)]);
}

export function findAccountById(id: number) {
  return queryOne<Account>("SELECT * FROM auth.accounts WHERE id = $1", [id]);
}

/** Creates the account, or sets a new password on an existing one. Leaves `enabled` as it is. */
export async function saveAccount(email: string, password: string) {
  if (password.length < 12) throw new Error("The password must be at least 12 characters long");
  const account = await queryOne<Account>(
    `INSERT INTO auth.accounts (email, password_hash) VALUES ($1, $2)
     ON CONFLICT (email) DO UPDATE SET password_hash = excluded.password_hash
     RETURNING *`,
    [normalise(email), await hashPassword(password)],
  );
  return account!;
}

/**
 * Makes sure the account configured through API_ACCOUNT_EMAIL / API_ACCOUNT_PASSWORD
 * exists with that password. Returns true when it was created or its password changed.
 */
export async function ensureConfiguredAccount(email: string, password: string) {
  const existing = await findAccountByEmail(email);
  if (existing && (await verifyPassword(password, existing.passwordHash))) return false;
  await saveAccount(email, password);
  return true;
}

export async function setAccountEnabled(email: string, enabled: boolean) {
  const rows = await query("UPDATE auth.accounts SET enabled = $2 WHERE email = $1 RETURNING id", [normalise(email), enabled]);
  return rows.length > 0;
}

export function recordLogin(id: number) {
  return query("UPDATE auth.accounts SET last_login_at = now() WHERE id = $1", [id]);
}

// CLI: `pnpm --filter api account <list | add <email> [password] | enable <email> | disable <email>>`
if (import.meta.main) {
  const [command, email, password] = process.argv.slice(2).filter((a) => a !== "--");
  const usage = "Usage: account list | add <email> [password] | enable <email> | disable <email>";
  let exitCode = 0;
  await waitForDb();
  await ensureAccountsTable();
  try {
    if (command === "list") {
      const accounts = await query("SELECT id, email, enabled, created_at, last_login_at FROM auth.accounts ORDER BY id");
      console.table(accounts);
    } else if (command === "add" && email) {
      // Without a password one is generated and shown once; it cannot be read back later.
      const secret = password ?? randomBytes(18).toString("base64url");
      const account = await saveAccount(email, secret);
      console.log(`Account ${account.email} saved (${account.enabled ? "enabled" : "disabled"}).`);
      if (!password) console.log(`Password: ${secret}`);
    } else if ((command === "enable" || command === "disable") && email) {
      const found = await setAccountEnabled(email, command === "enable");
      if (!found) throw new Error(`No account ${email}`);
      console.log(`Account ${email} ${command}d.`);
    } else {
      throw new Error(usage);
    }
  } catch (err) {
    console.error((err as Error).message);
    exitCode = 1;
  }
  await pool.end();
  process.exit(exitCode);
}
