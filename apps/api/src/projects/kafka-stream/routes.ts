import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { query, type Row } from "../../db.ts";
import { isoDate, Where } from "../../lib/query.ts";

const eventsQuery = z.object({
  topic: z.string().optional(),
  partition: z.coerce.number().int().min(0).optional(),
  type: z.string().optional(),
  key: z.string().optional(),
  /** Cursor: return events after this id. Pass the previous response's `nextCursor`. */
  after: z.coerce.number().int().min(0).optional(),
  /** Alternative start: first offset to read. Use together with topic and partition. */
  fromOffset: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).max(1_000).default(100),
  /** `desc` returns the latest events first (and ignores `after`). */
  order: z.enum(["asc", "desc"]).default("asc"),
});

const throughputQuery = z.object({
  topic: z.string().optional(),
  bucketSeconds: z.coerce.number().int().min(1).max(3_600).default(60),
  from: isoDate.optional(),
  to: isoDate.optional(),
  /** Split each bucket by partition instead of by topic only. */
  byPartition: z.enum(["true", "false"]).default("false"),
});

export const routes: FastifyPluginAsync = async (app) => {
  /** Topics with per-partition end offsets (the next offset to be written). */
  app.get("/topics", async () => {
    const [topics, partitions] = await Promise.all([
      query("SELECT * FROM kafka_stream.topics ORDER BY name"),
      query(`
        SELECT topic, partition, count(*)::int AS events, max("offset") + 1 AS end_offset,
               min(produced_at) AS first_at, max(produced_at) AS last_at
        FROM kafka_stream.events GROUP BY 1, 2 ORDER BY 1, 2`),
    ]);
    return topics.map((topic) => {
      const own = partitions.filter((p) => p.topic === topic.name).map(({ topic: _, ...rest }) => rest);
      return { ...topic, events: own.reduce((sum, p) => sum + p.events, 0), partitionStats: own };
    });
  });

  /**
   * Reads the log. With the default ascending order this is a cursor: keep calling
   * with `after=<nextCursor>` to replay the stream in production order.
   */
  app.get("/events", async (request) => {
    const q = eventsQuery.parse(request.query);
    const where = new Where()
      .add("topic = ?", q.topic)
      .add("partition = ?", q.partition)
      .add("type = ?", q.type)
      .add("key = ?", q.key)
      .add('"offset" >= ?', q.fromOffset)
      .add("id > ?", q.order === "asc" ? q.after : undefined);
    const items = await query(
      `SELECT id, topic, partition, "offset", key, type, payload, produced_at
       FROM kafka_stream.events ${where.sql}
       ORDER BY id ${q.order === "desc" ? "DESC" : "ASC"} LIMIT ${q.limit}`,
      where.params,
    );
    const last = items.at(-1);
    return {
      items,
      // Unchanged when nothing new was returned, so a poller can keep reusing it.
      nextCursor: q.order === "asc" ? (last?.id ?? q.after ?? 0) : null,
      hasMore: items.length === q.limit,
    };
  });

  /** Events per time bucket, per topic (and per partition on request). */
  app.get("/throughput", async (request) => {
    const q = throughputQuery.parse(request.query);
    const where = new Where().add("topic = ?", q.topic).add("produced_at >= ?", q.from).add("produced_at < ?", q.to);
    const seconds = where.param(q.bucketSeconds);
    const partition = q.byPartition === "true" ? ", partition" : "";
    const buckets = await query(
      `SELECT date_bin(make_interval(secs => ${seconds}::int), produced_at, 'epoch') AS bucket, topic${partition},
              count(*)::int AS events
       FROM kafka_stream.events ${where.sql}
       GROUP BY bucket, topic${partition} ORDER BY bucket, topic${partition}`,
      where.params,
    );
    return buckets.map((b) => ({ ...b, eventsPerSecond: Math.round((b.events / q.bucketSeconds) * 100) / 100 }));
  });

  /** Consumer groups with their committed offset and lag on every partition they read. */
  app.get("/consumer-groups", async () => {
    const offsets = await query(`
      SELECT c.group_id, c.topic, c.partition, c.committed_offset, c.committed_at,
             coalesce(e.end_offset, 0) AS end_offset,
             coalesce(e.end_offset, 0) - c.committed_offset AS lag
      FROM kafka_stream.consumer_offsets c
      LEFT JOIN (SELECT topic, partition, max("offset") + 1 AS end_offset
                 FROM kafka_stream.events GROUP BY 1, 2) e USING (topic, partition)
      ORDER BY c.group_id, c.topic, c.partition`);
    const groups = new Map<string, { groupId: string; totalLag: number; partitions: Row[] }>();
    for (const { groupId, ...partition } of offsets) {
      const group = groups.get(groupId) ?? { groupId, totalLag: 0, partitions: [] as Row[] };
      group.totalLag += partition.lag;
      group.partitions.push(partition);
      groups.set(groupId, group);
    }
    return [...groups.values()];
  });
};
