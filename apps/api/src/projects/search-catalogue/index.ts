import type { ProjectApi } from "../types.ts";
import { routes } from "./routes.ts";
import { seed } from "./seed.ts";

export const searchCatalogue: ProjectApi = { id: "search-catalogue", schema: "search_catalogue", seed, routes };
