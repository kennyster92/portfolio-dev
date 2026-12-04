import { weighted } from "../../lib/random.ts";
import type { Row } from "../../db.ts";
import type { SeedContext } from "../types.ts";

const BOROUGHS = ["Old Town", "Harbour", "Northside", "Riverside", "Airport", "University"];
const ZONES_PER_BOROUGH = 10;

// Job name -> the stages its plan runs, in order.
const JOBS: Record<string, { kind: "batch" | "streaming"; stages: string[] }> = {
  daily_revenue_rollup: { kind: "batch", stages: ["Scan parquet trips", "Filter by date", "Exchange hashpartitioning(day)", "HashAggregate sum(fare)", "Write parquet"] },
  revenue_by_zone: { kind: "batch", stages: ["Scan parquet trips", "BroadcastHashJoin zones", "Exchange hashpartitioning(zone)", "HashAggregate", "Sort", "Write parquet"] },
  top_routes_window: { kind: "batch", stages: ["Scan parquet trips", "Exchange hashpartitioning(route)", "HashAggregate count", "Window rank()", "Filter rank <= 10"] },
  fare_anomaly_scan: { kind: "batch", stages: ["Scan parquet trips", "Project fare_per_km", "Exchange rangepartitioning", "Window stddev", "Filter outliers"] },
  driver_shift_sessionize: { kind: "batch", stages: ["Scan parquet trips", "Exchange hashpartitioning(driver)", "Sort within partitions", "Window lag(dropoff_at)", "HashAggregate sessions", "Write parquet"] },
  parquet_compaction: { kind: "batch", stages: ["Scan parquet trips", "Coalesce", "Write parquet"] },
  streaming_trip_ingest: { kind: "streaming", stages: ["Kafka source trips", "Deserialize JSON", "Watermark pickup_at", "Write delta"] },
  streaming_zone_demand: { kind: "streaming", stages: ["Kafka source trips", "Watermark pickup_at", "Exchange hashpartitioning(zone, window)", "StateStoreSave", "Console sink"] },
};

export async function seed({ db, faker, insert, rows, now }: SeedContext) {
  const names = faker.helpers.uniqueArray(faker.location.street, BOROUGHS.length * ZONES_PER_BOROUGH);
  const zones = names.map((name, i) => ({ id: i + 1, name, borough: BOROUGHS[Math.floor(i / ZONES_PER_BOROUGH)] }));
  await insert("zones", zones);

  // Generated inside Postgres: far faster than sending this many rows over the wire.
  // Each layer derives its columns from the one below, so fare, duration and tip are
  // consistent with the trip's distance.
  await db.query("SELECT setseed(0.7)");
  await db.query(
    `INSERT INTO spark_analytics.trips
     SELECT id, pickup_at, pickup_at + make_interval(secs => minutes * 60), pickup_zone_id, dropoff_zone_id,
            passengers, distance_km, fare,
            CASE WHEN payment_type = 'cash' THEN 0 ELSE round((fare * tip_share)::numeric, 2) END, payment_type
     FROM (
       SELECT *,
              round((3.5 + distance_km * 2.4 + minutes * 0.45)::numeric, 2) AS fare
       FROM (
         SELECT *,
                -- 2 to 4 minutes per km, plus a few minutes of waiting.
                distance_km * (2 + 2 * random()) + 1 + 4 * random() AS minutes
         FROM (
           SELECT i AS id,
                  -- Rides cluster around the morning and evening rush hours.
                  date_trunc('day', now()) - make_interval(days => 1 + floor(random() * 90)::int)
                    + make_interval(secs => 3600 * mod(
                        (CASE WHEN random() < 0.4 THEN random_normal(8.5, 1.5)
                              WHEN random() < 0.7 THEN random_normal(18, 2)
                              ELSE random() * 24 END)::numeric + 24, 24)::float8) AS pickup_at,
                  1 + floor(random() * $2)::int AS pickup_zone_id,
                  1 + floor(random() * $2)::int AS dropoff_zone_id,
                  (1 + floor(4 * random() ^ 3))::smallint AS passengers,
                  round(least(60, greatest(0.4, exp(random_normal(1.3, 0.7))))::numeric, 2) AS distance_km,
                  (ARRAY['card', 'card', 'card', 'app', 'app', 'cash'])[1 + floor(random() * 6)::int] AS payment_type,
                  greatest(0, random_normal(0.14, 0.07)) AS tip_share
           FROM generate_series(1, $1) AS i
         ) base
       ) timed
     ) priced`,
    [rows(150_000), zones.length],
  );
  await db.query(`
    CREATE INDEX trips_pickup_at ON spark_analytics.trips (pickup_at);
    CREATE INDEX trips_pickup_zone ON spark_analytics.trips (pickup_zone_id)`);

  const jobs: Row[] = [];
  const stages: Row[] = [];
  const jobNames = Object.keys(JOBS);
  const submissions = Array.from({ length: rows(400) }, () => faker.date.recent({ days: 30, refDate: now }));
  submissions.sort((a, b) => a.getTime() - b.getTime());

  submissions.forEach((submitted, i) => {
    const id = i + 1;
    const name = faker.helpers.arrayElement(jobNames);
    const plan = JOBS[name];
    // Only the most recent submissions can still be queued or running.
    const recent = i >= submissions.length - 6;
    const status = recent ? weighted(faker, { queued: 1, running: 2, succeeded: 2 }) : weighted(faker, { succeeded: 88, failed: 12 });
    const failedAt = status === "failed" ? faker.number.int({ min: 0, max: plan.stages.length - 1 }) : -1;
    const runningAt = status === "running" ? faker.number.int({ min: 0, max: plan.stages.length - 1 }) : -1;

    let duration = 0;
    let shuffled = 0; // bytes the previous stage wrote for this one to read
    plan.stages.forEach((stageName, stage) => {
      const shuffles = stageName.startsWith("Exchange");
      const stageStatus =
        status === "queued" ? "pending"
        : failedAt >= 0 ? (stage < failedAt ? "succeeded" : stage === failedAt ? "failed" : "skipped")
        : runningAt >= 0 ? (stage < runningAt ? "succeeded" : stage === runningAt ? "running" : "pending")
        : "succeeded";
      const ran = stageStatus === "succeeded" || stageStatus === "failed" || stageStatus === "running";
      const stageDuration = ran ? faker.number.int({ min: 400, max: shuffles ? 90_000 : 25_000 }) : 0;
      duration += stageDuration;
      const shuffleRead = ran ? shuffled : 0;
      shuffled = ran && shuffles ? faker.number.int({ min: 1e6, max: 4e9 }) : 0;
      stages.push({
        job_id: id,
        stage,
        name: stageName,
        status: stageStatus,
        tasks: shuffles ? 200 : faker.helpers.arrayElement([8, 16, 32, 64]),
        duration_ms: stageDuration,
        shuffle_read_bytes: shuffleRead,
        shuffle_write_bytes: shuffled,
      });
    });

    const started = status === "queued" ? null : new Date(submitted.getTime() + faker.number.int({ min: 200, max: 20_000 }));
    const finished = started && status !== "running";
    const inputRows = faker.number.int({ min: 50_000, max: 150_000_000 });
    jobs.push({
      id,
      name,
      kind: plan.kind,
      status,
      submitted_at: submitted,
      started_at: started,
      finished_at: finished ? new Date(started.getTime() + duration) : null,
      duration_ms: finished ? duration : null,
      executors: faker.helpers.arrayElement([2, 4, 8, 16]),
      input_rows: inputRows,
      output_rows: status === "succeeded" ? Math.round(inputRows * faker.number.float({ min: 0.0001, max: 0.4 })) : 0,
      shuffle_bytes: stages.filter((s) => s.job_id === id).reduce((sum, s) => sum + s.shuffle_write_bytes, 0),
      error: status === "failed"
        ? faker.helpers.arrayElement([
            "ExecutorLostFailure: container killed by YARN for exceeding memory limits",
            "FetchFailedException: failed to fetch shuffle block",
            "AnalysisException: cannot resolve column 'pickup_zone'",
            "SparkOutOfMemoryError: unable to acquire 64 MB of memory",
            "TaskKilled: stage cancelled because of a speculative task timeout",
          ])
        : null,
    });
  });
  await insert("jobs", jobs);
  await insert("job_stages", stages);
}
