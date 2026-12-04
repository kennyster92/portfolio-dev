import { z } from "zod";
import { query, type Row } from "../db.ts";

/** `?page=2&pageSize=50` */
export const pageParams = {
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
};

export const orderParam = z.enum(["asc", "desc"]).default("asc");

/** `?ids=1,2,3` -> ["1", "2", "3"] */
export const csv = z.string().transform((s) =>
  s
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean),
);

/** `?ids=1,2,3` -> [1, 2, 3] */
export const csvInt = csv.pipe(z.array(z.coerce.number<string>().int()));

/** `?inStock=true` */
export const bool = z.enum(["true", "false", "1", "0"]).transform((v) => v === "true" || v === "1");

export const isoDate = z.coerce.date();

export const idParams = z.object({ id: z.coerce.number().int().positive() });

/** Collects WHERE conditions and their parameters. Write `?` for each value. */
export class Where {
  readonly params: unknown[] = [];
  private conditions: string[] = [];

  constructor(params: unknown[] = []) {
    this.params.push(...params);
  }

  /** Adds `condition` when every value is defined; `?` placeholders become $1, $2, … */
  add(condition: string, ...values: unknown[]) {
    if (values.some((v) => v === undefined)) return this;
    let i = 0;
    this.conditions.push(condition.replace(/\?/g, () => this.param(values[i++])));
    return this;
  }

  /** Registers a value and returns its `$n` placeholder. */
  param(value: unknown) {
    this.params.push(value);
    return `$${this.params.length}`;
  }

  get sql() {
    return this.conditions.length ? `WHERE ${this.conditions.join(" AND ")}` : "";
  }
}

/** Turns a whitelisted sort key into an ORDER BY body, with `id` as tie-breaker. */
export function orderBy(columns: Record<string, string>, sort: string, order: "asc" | "desc", tieBreaker = "id") {
  return `${columns[sort]} ${order === "desc" ? "DESC" : "ASC"} NULLS LAST, ${tieBreaker}`;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

/** Runs the page query and its count in parallel. */
export async function paginate<T = Row>(q: {
  select: string;
  from: string;
  where: Where;
  orderBy: string;
  page: number;
  pageSize: number;
}): Promise<Page<T>> {
  const [items, counted] = await Promise.all([
    query<T>(
      `SELECT ${q.select} FROM ${q.from} ${q.where.sql}
       ORDER BY ${q.orderBy} LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`,
      q.where.params,
    ),
    query<{ total: number }>(`SELECT count(*)::int AS total FROM ${q.from} ${q.where.sql}`, q.where.params),
  ]);
  const total = counted[0].total;
  return { items, total, page: q.page, pageSize: q.pageSize, pageCount: Math.ceil(total / q.pageSize) };
}
