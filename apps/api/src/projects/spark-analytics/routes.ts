import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { query, queryOne } from "../../db.ts";
import { notFound } from "../../lib/http.ts";
import { idParams, isoDate, orderBy, orderParam, pageParams, paginate, Where } from "../../lib/query.ts";

const TRIP_SORT = { id: "id", pickupAt: "pickup_at", distanceKm: "distance_km", fare: "fare", tip: "tip" };

/** Filters shared by the trip list and every aggregation. */
const tripFilters = {
  from: isoDate.optional(),
  to: isoDate.optional(),
  pickupZoneId: z.coerce.number().int().optional(),
  dropoffZoneId: z.coerce.number().int().optional(),
  paymentType: z.enum(["card", "cash", "app"]).optional(),
  minDistanceKm: z.coerce.number().min(0).optional(),
  maxDistanceKm: z.coerce.number().min(0).optional(),
};
const tripFilterQuery = z.object(tripFilters);

function tripWhere(f: z.infer<typeof tripFilterQuery>) {
  return new Where()
    .add("t.pickup_at >= ?", f.from)
    .add("t.pickup_at < ?", f.to)
    .add("t.pickup_zone_id = ?", f.pickupZoneId)
    .add("t.dropoff_zone_id = ?", f.dropoffZoneId)
    .add("t.payment_type = ?", f.paymentType)
    .add("t.distance_km >= ?", f.minDistanceKm)
    .add("t.distance_km <= ?", f.maxDistanceKm);
}

const tripsQuery = z.object({
  ...pageParams,
  ...tripFilters,
  sort: z.enum(Object.keys(TRIP_SORT) as [keyof typeof TRIP_SORT]).default("id"),
  order: orderParam,
});

const topQuery = z.object({ ...tripFilters, limit: z.coerce.number().int().min(1).max(100).default(10) });

const jobsQuery = z.object({
  ...pageParams,
  order: orderParam.default("desc"),
  status: z.enum(["queued", "running", "succeeded", "failed"]).optional(),
  kind: z.enum(["batch", "streaming"]).optional(),
  name: z.string().optional(),
});

// The same measures in every aggregation.
const MEASURES = `count(*)::int AS trips,
  round(sum(t.fare + t.tip), 2) AS revenue,
  round(avg(t.fare), 2) AS avg_fare,
  round(avg(t.distance_km), 2) AS avg_distance_km,
  round(avg(t.tip / nullif(t.fare, 0)) * 100, 1) AS avg_tip_percent`;

export const routes: FastifyPluginAsync = async (app) => {
  app.get("/zones", () => query("SELECT * FROM spark_analytics.zones ORDER BY id"));

  /** Raw rows of the dataset the jobs run over. */
  app.get("/trips", async (request) => {
    const q = tripsQuery.parse(request.query);
    return paginate({
      select: "t.*",
      from: "spark_analytics.trips t",
      where: tripWhere(q),
      orderBy: orderBy(TRIP_SORT, q.sort, q.order),
      page: q.page,
      pageSize: q.pageSize,
    });
  });

  /** Dataset size, date range and overall measures. */
  app.get("/aggregations/summary", async (request) => {
    const where = tripWhere(tripFilterQuery.parse(request.query));
    return queryOne(
      `SELECT ${MEASURES}, min(t.pickup_at) AS first_pickup_at, max(t.pickup_at) AS last_pickup_at
       FROM spark_analytics.trips t ${where.sql}`,
      where.params,
    );
  });

  /** One row per day. */
  app.get("/aggregations/daily", async (request) => {
    const where = tripWhere(tripFilterQuery.parse(request.query));
    return query(
      `SELECT to_char(date_trunc('day', t.pickup_at), 'YYYY-MM-DD') AS day, ${MEASURES}
       FROM spark_analytics.trips t ${where.sql} GROUP BY 1 ORDER BY 1`,
      where.params,
    );
  });

  /** One row per hour of the day (0–23, UTC): shows the rush hours. */
  app.get("/aggregations/hourly", async (request) => {
    const where = tripWhere(tripFilterQuery.parse(request.query));
    return query(
      `SELECT extract(hour FROM t.pickup_at)::int AS hour, ${MEASURES}
       FROM spark_analytics.trips t ${where.sql} GROUP BY 1 ORDER BY 1`,
      where.params,
    );
  });

  /** Pickup zones ranked by revenue (a join plus an aggregation). */
  app.get("/aggregations/zones", async (request) => {
    const q = topQuery.parse(request.query);
    const where = tripWhere(q);
    return query(
      `SELECT z.id AS zone_id, z.name AS zone, z.borough, ${MEASURES}
       FROM spark_analytics.trips t JOIN spark_analytics.zones z ON z.id = t.pickup_zone_id
       ${where.sql} GROUP BY z.id ORDER BY revenue DESC LIMIT ${q.limit}`,
      where.params,
    );
  });

  /** Busiest pickup -> dropoff pairs, ranked within each pickup borough (a window function). */
  app.get("/aggregations/routes", async (request) => {
    const q = topQuery.parse(request.query);
    const where = tripWhere(q);
    return query(
      `SELECT * FROM (
         SELECT p.borough AS pickup_borough, p.name AS pickup_zone, d.name AS dropoff_zone, ${MEASURES},
                rank() OVER (PARTITION BY p.borough ORDER BY count(*) DESC)::int AS rank_in_borough
         FROM spark_analytics.trips t
         JOIN spark_analytics.zones p ON p.id = t.pickup_zone_id
         JOIN spark_analytics.zones d ON d.id = t.dropoff_zone_id
         ${where.sql} GROUP BY p.id, d.id
       ) ranked ORDER BY trips DESC, pickup_zone, dropoff_zone LIMIT ${q.limit}`,
      where.params,
    );
  });

  /** Job runs, newest first by default. */
  app.get("/jobs", async (request) => {
    const q = jobsQuery.parse(request.query);
    const where = new Where().add("status = ?", q.status).add("kind = ?", q.kind).add("name = ?", q.name);
    return paginate({
      select: "*",
      from: "spark_analytics.jobs",
      where,
      orderBy: `submitted_at ${q.order === "asc" ? "ASC" : "DESC"}, id`,
      page: q.page,
      pageSize: q.pageSize,
    });
  });

  /** One job run with its stages in execution order. */
  app.get("/jobs/:id", async (request) => {
    const { id } = idParams.parse(request.params);
    const [job, stages] = await Promise.all([
      queryOne("SELECT * FROM spark_analytics.jobs WHERE id = $1", [id]),
      query(
        `SELECT stage, name, status, tasks, duration_ms, shuffle_read_bytes, shuffle_write_bytes
         FROM spark_analytics.job_stages WHERE job_id = $1 ORDER BY stage`,
        [id],
      ),
    ]);
    if (!job) throw notFound("Job", id);
    return { ...job, stages };
  });
};
