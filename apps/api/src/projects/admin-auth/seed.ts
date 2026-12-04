import { email, ip, weighted } from "../../lib/random.ts";
import type { SeedContext } from "../types.ts";

const ROLES = [
  { name: "admin", description: "Full access, including user and role management.", permissions: ["users:read", "users:write", "users:delete", "roles:write", "audit:read", "content:read", "content:write", "settings:write"] },
  { name: "editor", description: "Creates and edits content.", permissions: ["users:read", "content:read", "content:write"] },
  { name: "support", description: "Looks up users and reads the audit log.", permissions: ["users:read", "audit:read", "content:read"] },
  { name: "viewer", description: "Read-only access to content.", permissions: ["content:read"] },
];

// Action -> what it acts on. Only admins perform the starred ones.
const ACTIONS: Record<string, { target: string; adminOnly?: boolean; weight: number }> = {
  "session.login": { target: "session", weight: 40 },
  "session.logout": { target: "session", weight: 15 },
  "session.refresh": { target: "session", weight: 20 },
  "content.update": { target: "content", weight: 12 },
  "content.publish": { target: "content", weight: 5 },
  "user.invite": { target: "user", adminOnly: true, weight: 3 },
  "user.suspend": { target: "user", adminOnly: true, weight: 1 },
  "role.assign": { target: "user", adminOnly: true, weight: 2 },
  "settings.update": { target: "settings", adminOnly: true, weight: 2 },
};

export async function seed({ faker, insert, rows, now }: SeedContext) {
  const roles = ROLES.map((role, i) => ({ id: i + 1, ...role }));
  await insert("roles", roles);
  const roleId = (name: string) => roles.find((role) => role.name === name)!.id;

  const users = Array.from({ length: rows(2_500) }, (_, i) => {
    const first = faker.person.firstName();
    const last = faker.person.lastName();
    const status = weighted(faker, { active: 85, invited: 8, suspended: 7 });
    const created = faker.date.past({ years: 3, refDate: now });
    return {
      id: i + 1,
      name: `${first} ${last}`,
      email: email(first, last, i + 1),
      role_id: roleId(weighted(faker, { admin: 4, editor: 26, support: 10, viewer: 60 })),
      status,
      mfa_enabled: faker.datatype.boolean(0.45),
      last_login_at: status === "invited" ? null : faker.date.between({ from: created, to: now }),
      created_at: created,
    };
  });
  await insert("users", users);

  const admins = users.filter((user) => user.role_id === roleId("admin"));
  const signedIn = users.filter((user) => user.status !== "invited");
  const actions = Object.entries(ACTIONS).map(([value, { weight }]) => ({ value, weight }));

  const log = Array.from({ length: rows(15_000) }, () => {
    const action = faker.helpers.weightedArrayElement(actions);
    const { target, adminOnly } = ACTIONS[action];
    return {
      actor_id: faker.helpers.arrayElement(adminOnly ? admins : signedIn).id,
      action,
      target_type: target,
      target_id: target === "user" ? faker.helpers.arrayElement(users).id : target === "content" ? faker.number.int({ min: 1, max: 900 }) : null,
      ip: ip(faker),
      // Failed attempts are mostly logins.
      success: !faker.datatype.boolean(action === "session.login" ? 0.08 : 0.01),
      created_at: faker.date.recent({ days: 90, refDate: now }),
    };
  })
    .sort((a, b) => a.created_at.getTime() - b.created_at.getTime())
    .map((entry, i) => ({ id: i + 1, ...entry }));
  await insert("audit_log", log);
}
