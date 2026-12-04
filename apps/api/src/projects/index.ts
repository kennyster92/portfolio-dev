import { adminAuth } from "./admin-auth/index.ts";
import { apiExplorer } from "./api-explorer/index.ts";
import { componentLibrary } from "./component-library/index.ts";
import { globe3d } from "./globe-3d/index.ts";
import { kafkaStream } from "./kafka-stream/index.ts";
import { searchCatalogue } from "./search-catalogue/index.ts";
import { sparkAnalytics } from "./spark-analytics/index.ts";
import { taskBoard } from "./task-board/index.ts";
import type { ProjectApi } from "./types.ts";

/**
 * One API per mini project. Each lives in its own folder (schema.sql, seed.ts,
 * routes.ts), owns one Postgres schema and is mounted at /api/<id>.
 */
export const projects: ProjectApi[] = [
  globe3d,
  componentLibrary,
  taskBoard,
  apiExplorer,
  searchCatalogue,
  adminAuth,
  kafkaStream,
  sparkAnalytics,
];
