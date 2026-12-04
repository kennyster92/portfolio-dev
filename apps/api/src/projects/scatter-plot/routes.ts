import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { query, queryOne } from "../../db.ts";
import { httpError, notFound } from "../../lib/http.ts";
import { csvInt, idParams, Where } from "../../lib/query.ts";

const filterParams = {
  xMin: z.coerce.number().optional(),
  xMax: z.coerce.number().optional(),
  yMin: z.coerce.number().optional(),
  yMax: z.coerce.number().optional(),
  /** Comma-separated category ids. */
  categories: csvInt.optional(),
  minValue: z.coerce.number().optional(),
  maxValue: z.coerce.number().optional(),
};
type Filters = z.infer<z.ZodObject<typeof filterParams>>;

function where(f: Filters) {
  return new Where()
    .add("x >= ?", f.xMin)
    .add("x <= ?", f.xMax)
    .add("y >= ?", f.yMin)
    .add("y <= ?", f.yMax)
    .add("category_id = ANY(?::smallint[])", f.categories)
    .add("value >= ?", f.minValue)
    .add("value <= ?", f.maxValue);
}

const pointsQuery = z.object({
  ...filterParams,
  limit: z.coerce.number().int().min(1).max(1_000_000).default(50_000),
});

const aggregateQuery = z.object({
  ...filterParams,
  /** Grid resolution: number of bins per axis. */
  bins: z.coerce.number().int().min(1).max(512).default(64),
});

export const routes: FastifyPluginAsync = async (app) => {
  /** Categories with their colour, cluster shape and point count. */
  app.get("/categories", () =>
    query(`
      SELECT c.*, count(p.id)::int AS point_count
      FROM scatter_plot.categories c
      LEFT JOIN scatter_plot.points p ON p.category_id = c.id
      GROUP BY c.id ORDER BY c.id`),
  );

  /** Totals and data extent, e.g. to set up the initial viewport. */
  app.get("/stats", () =>
    queryOne(`
      SELECT count(*)::int AS total,
             min(x) AS x_min, max(x) AS x_max, min(y) AS y_min, max(y) AS y_max,
             min(value) AS value_min, max(value) AS value_max
      FROM scatter_plot.points`),
  );

  /**
   * Points as parallel arrays (one array per field), which is several times smaller
   * than an array of objects. Returned in id order, a uniform sample of the matches,
   * so a lower `limit` still shows the overall shape.
   */
  app.get("/points", async (request) => {
    const q = pointsQuery.parse(request.query);
    const w = where(q);
    const [points, counted] = await Promise.all([
      queryOne(
        `SELECT coalesce(array_agg(id), '{}') AS ids, coalesce(array_agg(x), '{}') AS x,
                coalesce(array_agg(y), '{}') AS y, coalesce(array_agg(category_id), '{}') AS category,
                coalesce(array_agg(value), '{}') AS value
         FROM (SELECT * FROM scatter_plot.points ${w.sql} ORDER BY id LIMIT ${q.limit}) p`,
        w.params,
      ),
      queryOne(`SELECT count(*)::int AS total FROM scatter_plot.points ${w.sql}`, w.params),
    ]);
    return { total: counted!.total, count: points!.ids.length, ...points };
  });

  /**
   * Server-side aggregation: counts points per cell of a bins × bins grid over the
   * requested box (default: the whole dataset). Only non-empty cells are returned.
   */
  app.get("/aggregate", async (request) => {
    const q = aggregateQuery.parse(request.query);
    const extent = await queryOne(
      "SELECT min(x) AS x_min, max(x) AS x_max, min(y) AS y_min, max(y) AS y_max FROM scatter_plot.points",
    );
    const box = {
      xMin: q.xMin ?? extent!.xMin,
      xMax: q.xMax ?? extent!.xMax,
      yMin: q.yMin ?? extent!.yMin,
      yMax: q.yMax ?? extent!.yMax,
    };
    if (!(box.xMax > box.xMin && box.yMax > box.yMin)) {
      throw httpError(400, "The box must have xMax > xMin and yMax > yMin");
    }
    const w = where({ ...q, ...box });
    const [x0, x1, y0, y1, bins] = [box.xMin, box.xMax, box.yMin, box.yMax, q.bins].map((v) => w.param(v));
    // width_bucket puts a value equal to the upper bound in bucket bins + 1; fold it back in.
    const cells = await query(
      `SELECT least(width_bucket(x, ${x0}::real, ${x1}::real, ${bins}::int), ${bins}::int) - 1 AS ix,
              least(width_bucket(y, ${y0}::real, ${y1}::real, ${bins}::int), ${bins}::int) - 1 AS iy,
              count(*)::int AS count,
              round(avg(value)::numeric, 2) AS avg_value
       FROM scatter_plot.points ${w.sql}
       GROUP BY 1, 2 ORDER BY 2, 1`,
      w.params,
    );
    return {
      ...box,
      bins: q.bins,
      cellWidth: (box.xMax - box.xMin) / q.bins,
      cellHeight: (box.yMax - box.yMin) / q.bins,
      total: cells.reduce((sum, cell) => sum + cell.count, 0),
      cells,
    };
  });

  /** One point with its category, for tooltips. */
  app.get("/points/:id", async (request) => {
    const { id } = idParams.parse(request.params);
    const point = await queryOne(
      `SELECT p.id, p.x, p.y, p.value, p.recorded_at, p.category_id,
              c.name AS category_name, c.color AS category_color
       FROM scatter_plot.points p JOIN scatter_plot.categories c ON c.id = p.category_id
       WHERE p.id = $1`,
      [id],
    );
    if (!point) throw notFound("Point", id);
    return point;
  });
};
