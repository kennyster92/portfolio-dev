import type { ProjectApi } from "../types.ts";
import { routes } from "./routes.ts";
import { seed } from "./seed.ts";

export const scatterPlot: ProjectApi = { id: "scatter-plot", schema: "scatter_plot", seed, routes };
