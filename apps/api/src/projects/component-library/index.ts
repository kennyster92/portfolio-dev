import type { ProjectApi } from "../types.ts";
import { routes } from "./routes.ts";
import { seed } from "./seed.ts";

export const componentLibrary: ProjectApi = { id: "component-library", schema: "component_library", seed, routes };
