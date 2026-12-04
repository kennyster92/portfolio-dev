import type { Faker } from "@faker-js/faker";
import { round } from "../../lib/random.ts";
import type { Row } from "../../db.ts";
import type { SeedContext } from "../types.ts";

const HOURS = 6;

interface Topic {
  name: string;
  partitions: number;
  description: string;
  /** Share of all events. */
  weight: number;
  event(faker: Faker): { key: string; type: string; payload: Row };
}

const PAGES = ["/", "/pricing", "/docs", "/docs/getting-started", "/blog", "/signup", "/login", "/dashboard", "/settings", "/checkout"];

const TOPICS: Topic[] = [
  {
    name: "orders",
    partitions: 6,
    description: "Order lifecycle events, keyed by customer.",
    weight: 25,
    event: (faker) => ({
      key: `customer-${faker.number.int({ min: 1, max: 400 })}`,
      type: faker.helpers.weightedArrayElement([
        { value: "order.created", weight: 40 },
        { value: "order.paid", weight: 32 },
        { value: "order.shipped", weight: 22 },
        { value: "order.cancelled", weight: 6 },
      ]),
      payload: {
        orderId: faker.string.alphanumeric({ length: 10, casing: "upper" }),
        amount: round(faker.number.float({ min: 5, max: 900 })),
        currency: faker.helpers.arrayElement(["CHF", "EUR", "USD"]),
        items: faker.number.int({ min: 1, max: 6 }),
      },
    }),
  },
  {
    name: "page-views",
    partitions: 4,
    description: "Clickstream from the website, keyed by session.",
    weight: 50,
    event: (faker) => ({
      key: `session-${faker.number.int({ min: 1, max: 1500 })}`,
      type: faker.helpers.weightedArrayElement([
        { value: "page.view", weight: 70 },
        { value: "page.click", weight: 25 },
        { value: "page.error", weight: 5 },
      ]),
      payload: {
        path: faker.helpers.arrayElement(PAGES),
        referrer: faker.helpers.arrayElement(["direct", "search", "social", "newsletter"]),
        device: faker.helpers.arrayElement(["desktop", "mobile", "tablet"]),
        durationMs: faker.number.int({ min: 200, max: 90_000 }),
      },
    }),
  },
  {
    name: "sensor-readings",
    partitions: 3,
    description: "Telemetry from warehouse sensors, keyed by sensor.",
    weight: 25,
    event: (faker) => ({
      key: `sensor-${faker.number.int({ min: 1, max: 40 })}`,
      type: faker.helpers.weightedArrayElement([
        { value: "sensor.reading", weight: 96 },
        { value: "sensor.alert", weight: 4 },
      ]),
      payload: {
        temperature: round(faker.number.float({ min: 16, max: 31 }), 1),
        humidity: round(faker.number.float({ min: 30, max: 70 }), 1),
        battery: faker.number.int({ min: 5, max: 100 }),
      },
    }),
  },
];

// Consumer groups, the topics they read and how far behind they typically are.
const GROUPS = [
  { id: "analytics", topics: ["orders", "page-views"], maxLag: 40 },
  { id: "billing", topics: ["orders"], maxLag: 3 },
  { id: "alerting", topics: ["sensor-readings"], maxLag: 0 },
  { id: "warehouse-sync", topics: ["orders", "sensor-readings"], maxLag: 1_200 },
];

/** Stable key -> partition mapping, like Kafka's default partitioner. */
function partitionFor(key: string, partitions: number) {
  let hash = 2166136261;
  for (const ch of key) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619) >>> 0;
  return hash % partitions;
}

export async function seed({ faker, insert, rows, now }: SeedContext) {
  await insert(
    "topics",
    TOPICS.map(({ name, partitions, description }) => ({ name, partitions, description })),
  );

  // Timestamps over the last HOURS hours. Traffic rises and falls in waves, so the
  // throughput chart is not a flat line.
  const span = HOURS * 3_600_000;
  const times: number[] = [];
  const count = rows(60_000);
  while (times.length < count) {
    const t = faker.number.float({ max: 1 });
    const intensity = 0.55 + 0.45 * Math.sin(t * Math.PI * 5);
    if (faker.number.float({ max: 1 }) < intensity) times.push(now.getTime() - span + t * span);
  }
  times.sort((a, b) => a - b);

  const topicWeights = TOPICS.map((value) => ({ value, weight: value.weight }));
  const endOffsets = new Map<string, number>(); // "topic/partition" -> next offset
  const events = times.map((time, i) => {
    const topic = faker.helpers.weightedArrayElement(topicWeights);
    const event = topic.event(faker);
    const partition = partitionFor(event.key, topic.partitions);
    const slot = `${topic.name}/${partition}`;
    const offset = endOffsets.get(slot) ?? 0;
    endOffsets.set(slot, offset + 1);
    return { id: i + 1, topic: topic.name, partition, offset, ...event, produced_at: new Date(time) };
  });
  await insert("events", events);

  const offsets = GROUPS.flatMap((group) =>
    group.topics.flatMap((name) => {
      const topic = TOPICS.find((t) => t.name === name)!;
      return Array.from({ length: topic.partitions }, (_, partition) => {
        const end = endOffsets.get(`${name}/${partition}`) ?? 0;
        return {
          group_id: group.id,
          topic: name,
          partition,
          committed_offset: Math.max(0, end - faker.number.int({ min: 0, max: group.maxLag })),
          committed_at: new Date(now.getTime() - faker.number.int({ max: 60_000 })),
        };
      });
    }),
  );
  await insert("consumer_offsets", offsets);
}
