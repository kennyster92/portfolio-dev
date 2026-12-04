import type { ProjectApi } from "../types.ts";
import { routes } from "./routes.ts";
import { seed } from "./seed.ts";

export const globe3d: ProjectApi = { id: "globe-3d", schema: "globe_3d", seed, routes };
