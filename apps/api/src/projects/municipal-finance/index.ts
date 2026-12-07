import type { ProjectApi } from "../types.ts";
import { routes } from "./routes.ts";
import { seed } from "./seed.ts";

export const municipalFinance: ProjectApi = { id: "municipal-finance", schema: "municipal_finance", seed, routes };
