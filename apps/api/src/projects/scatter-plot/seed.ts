import type { SeedContext } from "../types.ts";

const CLUSTERS = [
  { name: "Alpha", color: "#2563eb", center_x: -40, center_y: 25, spread_x: 9, spread_y: 6 },
  { name: "Beta", color: "#dc2626", center_x: 30, center_y: 40, spread_x: 7, spread_y: 12 },
  { name: "Gamma", color: "#16a34a", center_x: 5, center_y: -5, spread_x: 16, spread_y: 5 },
  { name: "Delta", color: "#d97706", center_x: -25, center_y: -35, spread_x: 6, spread_y: 6 },
  { name: "Epsilon", color: "#7c3aed", center_x: 45, center_y: -30, spread_x: 11, spread_y: 8 },
  { name: "Zeta", color: "#0891b2", center_x: 70, center_y: 10, spread_x: 5, spread_y: 14 },
  { name: "Eta", color: "#db2777", center_x: -70, center_y: -5, spread_x: 8, spread_y: 15 },
  // Wide background noise across the whole plane.
  { name: "Noise", color: "#64748b", center_x: 0, center_y: 0, spread_x: 45, spread_y: 30 },
];

export async function seed({ db, insert, rows }: SeedContext) {
  await insert(
    "categories",
    CLUSTERS.map((cluster, id) => ({ id, ...cluster })),
  );

  // Generated inside Postgres: far faster than sending this many rows over the wire.
  // Ids are spread evenly over the clusters, so "the first N ids" is a uniform sample.
  await db.query("SELECT setseed(0.42)");
  await db.query(
    `INSERT INTO scatter_plot.points (id, x, y, category_id, value, recorded_at)
     SELECT i,
            round(random_normal(c.center_x, c.spread_x)::numeric, 3),
            round(random_normal(c.center_y, c.spread_y)::numeric, 3),
            c.id,
            round(exp(random_normal(3, 0.6))::numeric, 2),
            now() - random() * interval '365 days'
     FROM generate_series(1, $1) AS i
     JOIN scatter_plot.categories c ON c.id = i % $2`,
    [rows(250_000), CLUSTERS.length],
  );
  // After the load: building the indexes once is quicker than maintaining them per row.
  await db.query(`
    CREATE INDEX points_x_y ON scatter_plot.points (x, y);
    CREATE INDEX points_category ON scatter_plot.points (category_id)`);
}
