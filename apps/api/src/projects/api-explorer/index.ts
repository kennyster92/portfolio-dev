import type { ProjectApi } from "../types.ts";
import { routes } from "./routes.ts";
import { seed } from "./seed.ts";

export const apiExplorer: ProjectApi = { id: "api-explorer", schema: "api_explorer", seed, routes };
