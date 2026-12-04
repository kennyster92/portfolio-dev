import pg from "pg";
import { config } from "./config.ts";

// Return numbers and plain date strings instead of pg's string defaults.
pg.types.setTypeParser(pg.types.builtins.INT8, Number);
pg.types.setTypeParser(pg.types.builtins.NUMERIC, Number);
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });

export type Row = Record<string, any>;

const camel = (key: string) => key.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());

function camelRow(row: Row): Row {
  const out: Row = {};
  for (const key in row) out[camel(key)] = row[key];
  return out;
}

/** Runs a query and returns its rows with snake_case columns renamed to camelCase. */
export async function query<T = Row>(text: string, params: unknown[] = []): Promise<T[]> {
  const result = await pool.query(text, params);
  return result.rows.map(camelRow) as T[];
}

/** Like `query`, for statements that return at most one row. */
export async function queryOne<T = Row>(text: string, params: unknown[] = []): Promise<T | undefined> {
  return (await query<T>(text, params))[0];
}

/**
 * Bulk insert: sends each batch as one JSON parameter and lets Postgres expand it
 * into rows. Keys of the first row are the column names (snake_case, as in the table).
 */
export async function insertRows(db: pg.ClientBase, table: string, rows: Row[], batchSize = 2000) {
  if (rows.length === 0) return;
  const columns = Object.keys(rows[0])
    .map((c) => `"${c}"`)
    .join(", ");
  for (let i = 0; i < rows.length; i += batchSize) {
    await db.query(
      `INSERT INTO ${table} (${columns})
       SELECT ${columns} FROM json_populate_recordset(NULL::${table}, $1::json)`,
      [JSON.stringify(rows.slice(i, i + batchSize))],
    );
  }
}

/** Waits for Postgres to accept connections (it may still be starting). */
export async function waitForDb(attempts = 30, delayMs = 1000) {
  for (let i = 1; ; i++) {
    try {
      await pool.query("SELECT 1");
      return;
    } catch (err) {
      if (i >= attempts) throw new Error(`Cannot reach Postgres at ${redact(config.databaseUrl)}`, { cause: err });
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

function redact(url: string) {
  return url.replace(/:\/\/([^:/@]+):[^@]*@/, "://$1:***@");
}
