import type { Faker } from "@faker-js/faker";
import type { FastifyPluginAsync } from "fastify";
import type pg from "pg";
import type { Row } from "../db.ts";

export interface SeedContext {
  /** Client inside the seeding transaction. */
  db: pg.PoolClient;
  /** Seeded per project, so the generated data is reproducible. */
  faker: Faker;
  /** Reference time for generated dates. */
  now: Date;
  /** Scales a base row count by SEED_SCALE (at least 1). */
  rows(base: number): number;
  /** Bulk insert into `<schema>.<table>`. */
  insert(table: string, rows: Row[]): Promise<void>;
}

export interface ProjectApi {
  /** Matches the mini project's folder and registry id; routes mount at /api/<id>. */
  id: string;
  /** The project's own Postgres schema. */
  schema: string;
  seed(ctx: SeedContext): Promise<void>;
  routes: FastifyPluginAsync;
}
