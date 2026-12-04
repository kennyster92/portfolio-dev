import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type pg from "pg";
import { config } from "./config.ts";
import { insertRows, pool, waitForDb } from "./db.ts";
import { seededFaker } from "./lib/random.ts";
import { projects } from "./projects/index.ts";
import type { ProjectApi } from "./projects/types.ts";

// Any process seeding this database takes the same lock, so two never overlap.
const SEED_LOCK = 727_001;

const projectFile = (project: ProjectApi, name: string) =>
  readFileSync(new URL(`./projects/${project.id}/${name}`, import.meta.url), "utf8");

/** Changes whenever the project's schema, seed code or the scale changes. */
function fingerprint(project: ProjectApi) {
  return createHash("sha1")
    .update(projectFile(project, "schema.sql"))
    .update(projectFile(project, "seed.ts"))
    .update(String(config.seedScale))
    .digest("hex");
}

export interface SeedOptions {
  /** Regenerate even when the data is up to date. */
  force?: boolean;
  /** Limit to these project ids. */
  only?: string[];
  log?: (message: string) => void;
}

/**
 * Creates each project's schema and fills it with generated data. A project is
 * (re)built when it has never been seeded or its schema.sql / seed.ts changed;
 * otherwise it is left alone, so restarts are instant.
 */
export async function ensureSeeded({ force = false, only, log = console.log }: SeedOptions = {}) {
  const db = await pool.connect();
  try {
    await db.query("SELECT pg_advisory_lock($1)", [SEED_LOCK]);
    await db.query(`
      CREATE TABLE IF NOT EXISTS public.seed_state (
        project     text PRIMARY KEY,
        fingerprint text NOT NULL,
        row_count   integer NOT NULL,
        duration_ms integer NOT NULL,
        seeded_at   timestamptz NOT NULL DEFAULT now()
      )`);
    const state = await db.query("SELECT project, fingerprint FROM public.seed_state");
    const seeded = new Map<string, string>(state.rows.map((r) => [r.project, r.fingerprint]));

    for (const project of projects) {
      if (only && !only.includes(project.id)) continue;
      const print = fingerprint(project);
      if (!force && seeded.get(project.id) === print) continue;

      const started = performance.now();
      log(`seeding ${project.id}…`);
      await db.query("BEGIN");
      try {
        await db.query(`DROP SCHEMA IF EXISTS ${project.schema} CASCADE`);
        await db.query(`CREATE SCHEMA ${project.schema}`);
        await db.query(projectFile(project, "schema.sql"));
        await project.seed({
          db,
          faker: seededFaker(project.id),
          now: new Date(),
          rows: (base) => Math.max(1, Math.round(base * config.seedScale)),
          insert: (table, rows) => insertRows(db, `${project.schema}.${table}`, rows),
        });
        const rowCount = await analyzeAndCount(db, project.schema);
        const durationMs = Math.round(performance.now() - started);
        await db.query(
          `INSERT INTO public.seed_state (project, fingerprint, row_count, duration_ms)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (project) DO UPDATE
             SET fingerprint = excluded.fingerprint, row_count = excluded.row_count,
                 duration_ms = excluded.duration_ms, seeded_at = now()`,
          [project.id, print, rowCount, durationMs],
        );
        await db.query("COMMIT");
        log(`seeded ${project.id}: ${rowCount.toLocaleString("en")} rows in ${durationMs} ms`);
      } catch (err) {
        await db.query("ROLLBACK");
        throw new Error(`Seeding ${project.id} failed`, { cause: err });
      }
    }
  } finally {
    await db.query("SELECT pg_advisory_unlock($1)", [SEED_LOCK]).catch(() => {});
    db.release();
  }
}

/** Refreshes the planner statistics of every table in the schema and returns their total row count. */
async function analyzeAndCount(db: pg.PoolClient, schema: string) {
  const tables = await db.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = $1 AND table_type = 'BASE TABLE'",
    [schema],
  );
  let total = 0;
  for (const { table_name } of tables.rows) {
    await db.query(`ANALYZE ${schema}."${table_name}"`);
    const counted = await db.query(`SELECT count(*)::int AS n FROM ${schema}."${table_name}"`);
    total += counted.rows[0].n;
  }
  return total;
}

// CLI: `pnpm --filter api seed [--force] [project-id …]`
if (import.meta.main) {
  const args = process.argv.slice(2).filter((a) => a !== "--");
  const only = args.filter((a) => !a.startsWith("--"));
  const unknown = only.filter((id) => !projects.some((p) => p.id === id));
  if (unknown.length) {
    console.error(`Unknown project: ${unknown.join(", ")}. Known: ${projects.map((p) => p.id).join(", ")}`);
    process.exit(1);
  }
  await waitForDb();
  await ensureSeeded({ force: args.includes("--force"), only: only.length ? only : undefined });
  console.log("seed data is up to date");
  await pool.end();
}
