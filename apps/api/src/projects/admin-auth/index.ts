import type { ProjectApi } from "../types.ts";
import { routes } from "./routes.ts";
import { seed } from "./seed.ts";

export const adminAuth: ProjectApi = { id: "admin-auth", schema: "admin_auth", seed, routes };
