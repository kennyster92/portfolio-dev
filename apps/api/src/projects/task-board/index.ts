import type { ProjectApi } from "../types.ts";
import { routes } from "./routes.ts";
import { seed } from "./seed.ts";

export const taskBoard: ProjectApi = { id: "task-board", schema: "task_board", seed, routes };
