import type { ProjectApi } from "../types.ts";
import { routes } from "./routes.ts";
import { seed } from "./seed.ts";

export const sparkAnalytics: ProjectApi = { id: "spark-analytics", schema: "spark_analytics", seed, routes };
