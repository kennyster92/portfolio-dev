import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { query, queryOne } from "../../db.ts";
import { notFound } from "../../lib/http.ts";
import { csvInt, idParams, Where } from "../../lib/query.ts";

const filterParams = {
  /** Bounding box in decimal degrees. `lngMin` > `lngMax` selects a box across the antimeridian. */
  latMin: z.coerce.number().min(-90).max(90).optional(),
  latMax: z.coerce.number().min(-90).max(90).optional(),
  lngMin: z.coerce.number().min(-180).max(180).optional(),
  lngMax: z.coerce.number().min(-180).max(180).optional(),
  /** Comma-separated group ids. */
  groups: csvInt.optional(),
  /** Comma-separated species ids. */
  species: csvInt.optional(),
  /** Observation date range (inclusive), `YYYY-MM-DD`. */
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
};
type Filters = z.infer<z.ZodObject<typeof filterParams>>;

function where(f: Filters) {
  const w = new Where().add("lat >= ?", f.latMin).add("lat <= ?", f.latMax);
  if (f.lngMin !== undefined && f.lngMax !== undefined && f.lngMin > f.lngMax) {
    w.add("(lng >= ? OR lng <= ?)", f.lngMin, f.lngMax);
  } else {
    w.add("lng >= ?", f.lngMin).add("lng <= ?", f.lngMax);
  }
  return w
    .add("group_id = ANY(?::smallint[])", f.groups)
    .add("species_id = ANY(?::smallint[])", f.species)
    .add("observed_on >= ?::date", f.from)
    .add("observed_on <= ?::date", f.to);
}

const observationsQuery = z.object({
  ...filterParams,
  limit: z.coerce.number().int().min(1).max(1_000_000).default(50_000),
});

const aggregateQuery = z.object({
  ...filterParams,
  /** Size of a grid cell in degrees. */
  cell: z.coerce.number().min(0.5).max(60).default(5),
});

const speciesQuery = z.object({
  /** Matches the start of any word of the common or scientific name. */
  q: z.string().trim().max(100).optional(),
  groups: csvInt.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(200),
});

export const routes: FastifyPluginAsync = async (app) => {
  /** Animal groups with their colour and totals: species, observations and animals counted. */
  app.get("/groups", () =>
    query(`
      SELECT g.*,
             (SELECT count(*)::int FROM globe_3d.species s WHERE s.group_id = g.id) AS species_count,
             count(o.id)::int AS observation_count,
             coalesce(sum(o.individuals), 0)::int AS individual_count
      FROM globe_3d.groups g
      LEFT JOIN globe_3d.observations o ON o.group_id = g.id
      GROUP BY g.id ORDER BY g.id`),
  );

  /** Species with their observation count, most observed first. `q` is for autocomplete. */
  app.get("/species", (request) => {
    const q = speciesQuery.parse(request.query);
    const w = new Where().add("s.group_id = ANY(?::smallint[])", q.groups);
    if (q.q) {
      const pattern = q.q.replace(/[\\%_]/g, "\\$&") + "%";
      w.add(
        "(s.common_name ILIKE ? OR s.common_name ILIKE ? OR s.scientific_name ILIKE ? OR s.scientific_name ILIKE ?)",
        pattern,
        `% ${pattern}`,
        pattern,
        `% ${pattern}`,
      );
    }
    return query(
      `SELECT s.id, s.common_name, s.scientific_name, s.group_id,
              count(o.id)::int AS observation_count,
              coalesce(sum(o.individuals), 0)::int AS individual_count
       FROM globe_3d.species s
       LEFT JOIN globe_3d.observations o ON o.species_id = s.id
       ${w.sql}
       GROUP BY s.id ORDER BY observation_count DESC, s.id LIMIT ${q.limit}`,
      w.params,
    );
  });

  /** The hotspots the observations cluster around, e.g. as fly-to targets. */
  app.get("/regions", () =>
    query(`
      SELECT r.id, r.name, r.lat, r.lng, count(o.id)::int AS observation_count
      FROM globe_3d.regions r
      LEFT JOIN globe_3d.observations o ON o.region_id = r.id
      GROUP BY r.id ORDER BY r.id`),
  );

  /** Totals and the covered date range, e.g. to set up the time slider. */
  app.get("/stats", () =>
    queryOne(`
      SELECT count(*)::int AS observations,
             coalesce(sum(individuals), 0)::int AS individuals,
             count(DISTINCT species_id)::int AS species,
             count(DISTINCT group_id)::int AS groups,
             min(observed_on) AS first_day, max(observed_on) AS last_day
      FROM globe_3d.observations`),
  );

  /**
   * Observations separated by animal group. Each group carries its points as parallel
   * arrays (one array per field), which is several times smaller than an array of
   * objects: `lat` / `lng` in decimal degrees, `species` ids, `individuals` (animals
   * seen) and `day` (observation date as days since 1970-01-01). The points are the
   * matches with the lowest ids, a uniform sample, so a lower `limit` still shows the
   * overall distribution. `total` counts all matches, `count` the points returned.
   */
  app.get("/observations", async (request) => {
    const q = observationsQuery.parse(request.query);
    const w = where(q);
    const [groups, counted] = await Promise.all([
      query(
        `SELECT g.id, g.name, g.taxon, g.color,
                count(*)::int AS count, sum(o.individuals)::int AS individuals,
                array_agg(o.id ORDER BY o.id) AS ids,
                array_agg(o.lat ORDER BY o.id) AS lat,
                array_agg(o.lng ORDER BY o.id) AS lng,
                array_agg(o.species_id ORDER BY o.id) AS species,
                array_agg(o.individuals ORDER BY o.id) AS individual_counts,
                array_agg(o.observed_on - date '1970-01-01' ORDER BY o.id) AS day
         FROM (SELECT * FROM globe_3d.observations ${w.sql} ORDER BY id LIMIT ${q.limit}) o
         JOIN globe_3d.groups g ON g.id = o.group_id
         GROUP BY g.id ORDER BY g.id`,
        w.params,
      ),
      queryOne(
        `SELECT count(*)::int AS total, coalesce(sum(individuals), 0)::int AS individuals
         FROM globe_3d.observations ${w.sql}`,
        w.params,
      ),
    ]);
    return {
      total: counted!.total,
      totalIndividuals: counted!.individuals,
      count: groups.reduce((sum, group) => sum + group.count, 0),
      groups: groups.map(({ individuals, individualCounts, ...group }) => ({
        ...group,
        /** Animals counted in the returned points of this group. */
        individualCount: individuals,
        individuals: individualCounts,
      })),
    };
  });

  /**
   * Server-side aggregation: observations and animals counted per grid cell and animal
   * group. `lat` / `lng` are the centre of the `cell`° × `cell`° cell. Only non-empty
   * cells are returned.
   */
  app.get("/aggregate", async (request) => {
    const q = aggregateQuery.parse(request.query);
    const w = where(q);
    const cell = `${w.param(q.cell)}::float8`;
    const cells = await query(
      `SELECT ((floor((lat + 90) / ${cell}) + 0.5) * ${cell} - 90)::real AS lat,
              ((floor((lng + 180) / ${cell}) + 0.5) * ${cell} - 180)::real AS lng,
              group_id,
              count(*)::int AS observations,
              sum(individuals)::int AS individuals
       FROM globe_3d.observations ${w.sql}
       GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`,
      w.params,
    );
    return {
      cell: q.cell,
      observations: cells.reduce((sum, c) => sum + c.observations, 0),
      individuals: cells.reduce((sum, c) => sum + c.individuals, 0),
      cells,
    };
  });

  /** Observations and animals counted per month and animal group, for the time slider. */
  app.get("/timeline", (request) => {
    const w = where(z.object(filterParams).parse(request.query));
    return query(
      `SELECT date_trunc('month', observed_on)::date AS month, group_id,
              count(*)::int AS observations, sum(individuals)::int AS individuals
       FROM globe_3d.observations ${w.sql}
       GROUP BY 1, 2 ORDER BY 1, 2`,
      w.params,
    );
  });

  /** One observation with its species, group and region, for the detail card. */
  app.get("/observations/:id", async (request) => {
    const { id } = idParams.parse(request.params);
    const observation = await queryOne(
      `SELECT o.id, o.lat, o.lng, o.individuals, o.observed_on,
              o.species_id, s.common_name, s.scientific_name,
              o.group_id, g.name AS group_name, g.taxon AS group_taxon, g.color AS group_color,
              o.region_id, r.name AS region_name
       FROM globe_3d.observations o
       JOIN globe_3d.species s ON s.id = o.species_id
       JOIN globe_3d.groups g ON g.id = o.group_id
       JOIN globe_3d.regions r ON r.id = o.region_id
       WHERE o.id = $1`,
      [id],
    );
    if (!observation) throw notFound("Observation", id);
    return observation;
  });
};
