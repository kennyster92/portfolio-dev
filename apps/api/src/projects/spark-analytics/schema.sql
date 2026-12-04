-- A taxi-trip style dataset to aggregate, plus a history of job runs to browse.
CREATE TABLE spark_analytics.zones (
  id      integer PRIMARY KEY,
  name    text NOT NULL,
  borough text NOT NULL
);

CREATE TABLE spark_analytics.trips (
  id              integer PRIMARY KEY,
  pickup_at       timestamptz NOT NULL,
  dropoff_at      timestamptz NOT NULL,
  pickup_zone_id  integer NOT NULL REFERENCES spark_analytics.zones,
  dropoff_zone_id integer NOT NULL REFERENCES spark_analytics.zones,
  passengers      smallint NOT NULL,
  distance_km     numeric(6, 2) NOT NULL,
  fare            numeric(7, 2) NOT NULL,
  tip             numeric(7, 2) NOT NULL,
  payment_type    text NOT NULL CHECK (payment_type IN ('card', 'cash', 'app'))
);

CREATE TABLE spark_analytics.jobs (
  id             integer PRIMARY KEY,
  name           text NOT NULL,
  kind           text NOT NULL CHECK (kind IN ('batch', 'streaming')),
  status         text NOT NULL CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
  submitted_at   timestamptz NOT NULL,
  started_at     timestamptz,
  finished_at    timestamptz,
  duration_ms    integer,
  executors      integer NOT NULL,
  input_rows     bigint NOT NULL,
  output_rows    bigint NOT NULL,
  shuffle_bytes  bigint NOT NULL,
  error          text
);

CREATE TABLE spark_analytics.job_stages (
  job_id              integer NOT NULL REFERENCES spark_analytics.jobs,
  stage               integer NOT NULL,
  name                text NOT NULL,
  status              text NOT NULL CHECK (status IN ('pending', 'running', 'succeeded', 'failed', 'skipped')),
  tasks               integer NOT NULL,
  duration_ms         integer NOT NULL,
  shuffle_read_bytes  bigint NOT NULL,
  shuffle_write_bytes bigint NOT NULL,
  PRIMARY KEY (job_id, stage)
);
