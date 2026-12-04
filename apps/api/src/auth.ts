import jwt from "@fastify/jwt";
import rateLimit from "@fastify/rate-limit";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  ensureAccountsTable,
  ensureConfiguredAccount,
  findAccountByEmail,
  findAccountById,
  hashPassword,
  recordLogin,
  verifyPassword,
} from "./accounts.ts";
import { httpError } from "./lib/http.ts";

declare module "fastify" {
  interface FastifyContextConfig {
    /** Set on the few routes that can be called without a token. */
    public?: boolean;
  }
}

declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: { sub: string; email: string };
    user: { id: number; email: string };
  }
}

const DEV_SECRET = "dev-only-secret-do-not-use-in-production";
const DEV_ACCOUNT = { email: "demo@example.com", password: "demo-password-123" };

/** Reads the auth settings. Production refuses to start on missing or weak values. */
function authConfig() {
  const env = process.env;
  const production = env.NODE_ENV === "production";
  const secret = env.JWT_SECRET || (production ? "" : DEV_SECRET);
  const email = env.API_ACCOUNT_EMAIL || (production ? "" : DEV_ACCOUNT.email);
  const password = env.API_ACCOUNT_PASSWORD || (production ? "" : DEV_ACCOUNT.password);
  const ttlSeconds = Number(env.JWT_TTL_SECONDS ?? 3600);

  if (secret.length < 32) throw new Error("JWT_SECRET must be set to at least 32 random characters");
  if (Boolean(email) !== Boolean(password)) throw new Error("Set both API_ACCOUNT_EMAIL and API_ACCOUNT_PASSWORD, or neither");
  if (!(ttlSeconds >= 60)) throw new Error("JWT_TTL_SECONDS must be at least 60");
  return { secret, ttlSeconds, account: email ? { email, password } : undefined, usingDevDefaults: !env.JWT_SECRET };
}

const loginBody = z.object({ email: z.string().min(1).max(320), password: z.string().min(1).max(1024) });

/**
 * Requires a JWT on every route except those marked `config: { public: true }`,
 * and adds the routes to get one:
 *
 *   POST /api/auth/login  { email, password }  ->  { accessToken, tokenType, expiresIn }
 *   GET  /api/auth/me                          ->  the account behind the token
 *
 * Send the token as `Authorization: Bearer <accessToken>`.
 */
export async function registerAuth(app: FastifyInstance) {
  const settings = authConfig();
  if (settings.usingDevDefaults) app.log.warn("JWT_SECRET is not set: using the development secret");

  await ensureAccountsTable();
  if (settings.account && (await ensureConfiguredAccount(settings.account.email, settings.account.password))) {
    app.log.info(`account ${settings.account.email} created or updated from the environment`);
  }

  // Pinning the algorithm stops a token from choosing its own (e.g. "none").
  await app.register(jwt, {
    secret: settings.secret,
    sign: { algorithm: "HS256", expiresIn: settings.ttlSeconds },
    verify: { algorithms: ["HS256"] },
  });
  await app.register(rateLimit, { global: false });

  app.addHook("onRequest", async (request) => {
    if (request.routeOptions.config.public) return;
    let claims: { sub: string };
    try {
      claims = await request.jwtVerify<{ sub: string }>();
    } catch {
      throw httpError(401, "Missing, invalid or expired token. Get one from POST /api/auth/login");
    }
    // Checked on every request, so disabling an account takes effect immediately
    // instead of when its token expires.
    const account = await findAccountById(Number(claims.sub));
    if (!account?.enabled) throw httpError(401, "This account no longer has access");
    request.user = { id: account.id, email: account.email };
  });

  // Compared against when the email is unknown, so that case takes as long as a
  // wrong password and response times don't reveal which accounts exist.
  const decoyHash = await hashPassword("decoy");

  app.post(
    "/api/auth/login",
    // Slows down password guessing: 10 attempts per minute per client address.
    { config: { public: true, rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const { email, password } = loginBody.parse(request.body);
      const account = await findAccountByEmail(email);
      const passwordOk = await verifyPassword(password, account?.passwordHash ?? decoyHash);
      if (!account || !passwordOk) throw httpError(401, "Wrong email or password");
      if (!account.enabled) throw httpError(403, "This account is disabled");

      await recordLogin(account.id);
      const accessToken = await reply.jwtSign({ sub: String(account.id), email: account.email });
      reply.header("Cache-Control", "no-store");
      return { accessToken, tokenType: "Bearer", expiresIn: settings.ttlSeconds };
    },
  );

  app.get("/api/auth/me", async (request) => request.user);
}
