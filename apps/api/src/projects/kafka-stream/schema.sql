-- A recorded stream shaped like Kafka's log: topics split into partitions, each an
-- append-only sequence of events numbered by offset.
CREATE TABLE kafka_stream.topics (
  name        text PRIMARY KEY,
  partitions  integer NOT NULL,
  description text NOT NULL
);

CREATE TABLE kafka_stream.events (
  -- Global position in production order; use it as a cursor to replay the stream.
  id          integer PRIMARY KEY,
  topic       text NOT NULL REFERENCES kafka_stream.topics,
  partition   integer NOT NULL,
  "offset"    integer NOT NULL,
  -- Events with the same key always land in the same partition.
  key         text NOT NULL,
  type        text NOT NULL,
  payload     jsonb NOT NULL,
  produced_at timestamptz NOT NULL,
  UNIQUE (topic, partition, "offset")
);

CREATE TABLE kafka_stream.consumer_offsets (
  group_id         text NOT NULL,
  topic            text NOT NULL REFERENCES kafka_stream.topics,
  partition        integer NOT NULL,
  -- Next offset the group will read; lag = end offset - committed offset.
  committed_offset integer NOT NULL,
  committed_at     timestamptz NOT NULL,
  PRIMARY KEY (group_id, topic, partition)
);

CREATE INDEX events_produced ON kafka_stream.events (produced_at);
