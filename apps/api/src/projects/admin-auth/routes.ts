import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { query, queryOne } from "../../db.ts";
import { notFound } from "../../lib/http.ts";
import { bool, csv, idParams, isoDate, orderBy, orderParam, pageParams, paginate, Where } from "../../lib/query.ts";

const SORT = { id: "u.id", name: "u.name", email: "u.email", role: "r.name", status: "u.status", lastLoginAt: "u.last_login_at", createdAt: "u.created_at" };

const usersQuery = z.object({
  ...pageParams,
  sort: z.enum(Object.keys(SORT) as [keyof typeof SORT]).default("id"),
  order: orderParam,
  /** Matches name or email, case-insensitive. */
  q: z.string().trim().min(1).optional(),
  /** Comma-separated role names. */
  role: csv.optional(),
  status: csv.optional(),
  mfaEnabled: bool.optional(),
});

const auditQuery = z.object({
  ...pageParams,
  order: orderParam.default("desc"),
  actorId: z.coerce.number().int().optional(),
  /** Exact action ("user.suspend") or a prefix ending in a dot ("session."). */
  action: z.string().optional(),
  success: bool.optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
});

const USER = "u.id, u.name, u.email, u.status, u.mfa_enabled, u.last_login_at, u.created_at, u.role_id, r.name AS role";
const USERS = "admin_auth.users u JOIN admin_auth.roles r ON r.id = u.role_id";

// Read-only data for the admin panel. Like every route it needs an API token, but any
// account may read all of it: the users and roles here are demo data, not API accounts.
export const routes: FastifyPluginAsync = async (app) => {
  /** Roles with their permissions and how many users hold each. */
  app.get("/roles", () =>
    query(`
      SELECT r.*, count(u.id)::int AS user_count
      FROM admin_auth.roles r LEFT JOIN admin_auth.users u ON u.role_id = r.id
      GROUP BY r.id ORDER BY r.id`),
  );

  app.get("/users", async (request) => {
    const q = usersQuery.parse(request.query);
    const term = q.q && `%${q.q.replace(/[\\%_]/g, "\\$&")}%`;
    const where = new Where()
      .add("(u.name ILIKE ? OR u.email ILIKE ?)", term, term)
      .add("r.name = ANY(?)", q.role)
      .add("u.status = ANY(?)", q.status)
      .add("u.mfa_enabled = ?", q.mfaEnabled);
    return paginate({ select: USER, from: USERS, where, orderBy: orderBy(SORT, q.sort, q.order, "u.id"), page: q.page, pageSize: q.pageSize });
  });

  /** One user with their permissions and latest activity. */
  app.get("/users/:id", async (request) => {
    const { id } = idParams.parse(request.params);
    const [user, recentActivity] = await Promise.all([
      queryOne(`SELECT ${USER}, r.permissions FROM ${USERS} WHERE u.id = $1`, [id]),
      query(
        `SELECT id, action, target_type, target_id, host(ip) AS ip, success, created_at
         FROM admin_auth.audit_log WHERE actor_id = $1 ORDER BY created_at DESC LIMIT 10`,
        [id],
      ),
    ]);
    if (!user) throw notFound("User", id);
    return { ...user, recentActivity };
  });

  /** Audit trail, newest first by default. */
  app.get("/audit-log", async (request) => {
    const q = auditQuery.parse(request.query);
    const where = new Where()
      .add("a.actor_id = ?", q.actorId)
      .add("a.success = ?", q.success)
      .add("a.created_at >= ?", q.from)
      .add("a.created_at <= ?", q.to);
    if (q.action?.endsWith(".")) where.add("starts_with(a.action, ?)", q.action);
    else where.add("a.action = ?", q.action);
    return paginate({
      select: "a.id, a.actor_id, u.name AS actor_name, a.action, a.target_type, a.target_id, host(a.ip) AS ip, a.success, a.created_at",
      from: "admin_auth.audit_log a JOIN admin_auth.users u ON u.id = a.actor_id",
      where,
      orderBy: `a.created_at ${q.order === "asc" ? "ASC" : "DESC"}, a.id`,
      page: q.page,
      pageSize: q.pageSize,
    });
  });

  /** Distinct actions with counts, for the audit log's filter. */
  app.get("/audit-log/actions", () =>
    query("SELECT action, count(*)::int AS count FROM admin_auth.audit_log GROUP BY 1 ORDER BY 1"),
  );
};
