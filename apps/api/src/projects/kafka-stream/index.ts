import type { ProjectApi } from "../types.ts";
import { routes } from "./routes.ts";
import { seed } from "./seed.ts";

export const kafkaStream: ProjectApi = { id: "kafka-stream", schema: "kafka_stream", seed, routes };
