import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { query, queryOne } from "../../db.ts";
import { httpError, notFound } from "../../lib/http.ts";
import { csv, csvInt, orderBy, orderParam, pageParams, paginate, Where } from "../../lib/query.ts";

const S = "municipal_finance";

const ESTV = "Federal Tax Administration (ESTV), Steuerbelastung in den Gemeinden 2018";

// ---------- Cantons ----------

interface Canton {
  code: string;
  name: string;
  source: string;
}

interface Indicator {
  key: string;
  name: string;
  nameLocal: string;
  unit: string;
  decimals: number;
  note: string;
  firstYear: number;
  lastYear: number;
}

interface Municipality {
  bfs: number;
  canton: string;
  name: string;
  district: string;
  region: string;
  population: number;
  populationYear: number;
}

const INDICATOR_COLUMNS = "key, name, name_local, unit, decimals, note, first_year, last_year";

const cantonParams = z.object({ canton: z.string().length(2).transform((c) => c.toUpperCase()) });
const indicatorParam = z.string().max(40).default("tax_rate");
const yearParam = z.coerce.number().int().min(1900).max(2100).optional();
const bfsParams = z.object({ bfs: z.coerce.number().int().positive() });

async function getCanton(code: string) {
  const canton = await queryOne<Canton>(`SELECT code, name, source FROM ${S}.cantons WHERE code = $1`, [code]);
  if (!canton) throw httpError(404, `No finance data for canton ${code}; see /cantons`);
  return canton;
}

/** Resolves `?indicator=&year=` for a canton; the year defaults to the indicator's latest one. */
async function indicatorYear(canton: string, key: string, year: number | undefined) {
  const indicator = await queryOne<Indicator>(
    `SELECT ${INDICATOR_COLUMNS} FROM ${S}.indicators WHERE canton = $1 AND key = $2`,
    [canton, key],
  );
  if (!indicator) throw httpError(400, `Canton ${canton} has no indicator "${key}"; see /cantons/${canton}/indicators`);
  year ??= indicator.lastYear;
  if (year < indicator.firstYear || year > indicator.lastYear) {
    throw httpError(400, `${indicator.key} covers ${indicator.firstYear} to ${indicator.lastYear} in canton ${canton}`);
  }
  return { indicator, year };
}

async function getMunicipality(bfs: number) {
  const municipality = await queryOne<Municipality>(
    `SELECT bfs, canton, name, district, region, population, population_year FROM ${S}.municipalities WHERE bfs = $1`,
    [bfs],
  );
  if (!municipality) throw notFound("Municipality", bfs);
  return municipality;
}

const LIST_SORT = { value: "value", name: "name", population: "population", district: "district" };

const listQuery = z.object({
  ...pageParams,
  pageSize: z.coerce.number().int().min(1).max(200).default(200),
  indicator: indicatorParam,
  year: yearParam,
  district: csv.optional(),
  q: z.string().trim().max(100).optional(),
  sort: z.enum(Object.keys(LIST_SORT) as [keyof typeof LIST_SORT]).default("value"),
  order: orderParam.default("desc"),
});

// ---------- Switzerland ----------

const TAX_YEAR = 2018;

const PROFILES = {
  single: "Single, no children",
  married: "Married, one income, no children",
  married_2_children: "Married, one income, two children",
  dual_income_2_children: "Married, two incomes, two children",
};
const profileParam = z.enum(Object.keys(PROFILES) as [keyof typeof PROFILES]).default("single");

let incomeLevels: Promise<number[]> | undefined;
/** The gross incomes the source was calculated for; fixed until the next reseed. */
function incomes() {
  incomeLevels ??= query<{ income: number }>(
    `SELECT DISTINCT income FROM ${S}.ch_federal_tax ORDER BY income`,
  ).then((rows) => rows.map((r) => r.income));
  return incomeLevels;
}

async function checkIncome(income: number) {
  const levels = await incomes();
  if (!levels.includes(income)) throw httpError(400, `income must be one of ${levels.join(", ")}`);
  return income;
}

const incomeParam = z.coerce.number().int().default(100_000);
const bfsList = csvInt.refine((ids) => ids.length >= 1 && ids.length <= 12, "give 1 to 12 municipality numbers");
const escapeLike = (text: string) => text.replace(/[\\%_]/g, "\\$&");

/** Loads the municipalities and fails with 404 when one of the numbers is unknown. */
async function chMunicipalities(ids: number[]) {
  const found = await query<{ bfs: number; name: string; canton: string }>(
    `SELECT bfs, name, canton FROM ${S}.ch_municipalities WHERE bfs = ANY($1)`,
    [ids],
  );
  const missing = ids.filter((id) => !found.some((m) => m.bfs === id));
  if (missing.length) throw httpError(404, `No municipality with number ${missing.join(", ")} in ${TAX_YEAR}`);
  return found;
}

const chf = (income: number, pct: number) => Math.round((income * pct) / 100);

export const routes: FastifyPluginAsync = async (app) => {
  // ===== Cantons: finance indicators of every municipality, per year =====

  /** The cantons with finance data, with their indicators. */
  app.get("/cantons", async () => ({
    items: await query(
      `SELECT c.code, c.name, c.source,
              (SELECT count(*)::int FROM ${S}.municipalities m WHERE m.canton = c.code) AS municipalities,
              (SELECT jsonb_agg(i.key ORDER BY i.position) FROM ${S}.indicators i WHERE i.canton = c.code) AS indicators
       FROM ${S}.cantons c ORDER BY c.position`,
    ),
  }));

  app.get("/cantons/:canton/indicators", async (request) => {
    const canton = await getCanton(cantonParams.parse(request.params).canton);
    return {
      canton,
      items: await query(
        `SELECT ${INDICATOR_COLUMNS} FROM ${S}.indicators WHERE canton = $1 ORDER BY position`,
        [canton.code],
      ),
    };
  });

  /**
   * The canton's municipalities with their value and rank (1 = highest) for one
   * indicator and year. `values` holds all indicators for the table view; one that
   * ends before the requested year shows its last year (see `valueYears`).
   */
  app.get("/cantons/:canton/municipalities", async (request) => {
    const canton = await getCanton(cantonParams.parse(request.params).canton);
    const q = listQuery.parse(request.query);
    const { indicator, year } = await indicatorYear(canton.code, q.indicator, q.year);
    const w = new Where([canton.code, indicator.key, year])
      .add("district = ANY(?)", q.district)
      .add("name ILIKE ?", q.q && `%${escapeLike(q.q)}%`);

    const [page, valueYears] = await Promise.all([
      paginate({
        select: `bfs, name, district, population, value, rank,
          (SELECT jsonb_object_agg(i.key, (
             SELECT x.value FROM ${S}.indicator_values x
             WHERE x.bfs = r.bfs AND x.indicator = i.key AND x.year = LEAST(i.last_year, $3)))
           FROM ${S}.indicators i WHERE i.canton = $1) AS values`,
        from: `(SELECT m.*, v.value, rank() OVER (ORDER BY v.value DESC)::int AS rank
                FROM ${S}.municipalities m
                JOIN ${S}.indicator_values v ON v.bfs = m.bfs AND v.indicator = $2 AND v.year = $3
                WHERE m.canton = $1) r`,
        where: w,
        orderBy: orderBy(LIST_SORT, q.sort, q.order, "bfs"),
        page: q.page,
        pageSize: q.pageSize,
      }),
      queryOne<{ years: Record<string, number> }>(
        `SELECT jsonb_object_agg(key, LEAST(last_year, $2::int)) AS years FROM ${S}.indicators WHERE canton = $1`,
        [canton.code, year],
      ),
    ]);
    return { canton, indicator, year, valueYears: valueYears!.years, ...page };
  });

  /** Spread of one indicator across the canton: range, median and the class breaks for a map legend. */
  app.get("/cantons/:canton/summary", async (request) => {
    const canton = await getCanton(cantonParams.parse(request.params).canton);
    const q = z.object({ indicator: indicatorParam, year: yearParam }).parse(request.query);
    const { indicator, year } = await indicatorYear(canton.code, q.indicator, q.year);
    const params = [canton.code, indicator.key, year];
    const [stats, districts] = await Promise.all([
      queryOne(
        `SELECT count(*)::int AS municipalities, min(value) AS min, max(value) AS max,
                round(avg(value), 2) AS mean,
                round(percentile_cont(0.5) WITHIN GROUP (ORDER BY value)::numeric, 3) AS median,
                percentile_cont(ARRAY[0.2, 0.4, 0.6, 0.8]) WITHIN GROUP (ORDER BY value) AS quintiles,
                (SELECT c.value FROM ${S}.canton_values c
                 WHERE c.canton = $1 AND c.indicator = $2 AND c.year = $3) AS canton_value
         FROM ${S}.indicator_values WHERE canton = $1 AND indicator = $2 AND year = $3`,
        params,
      ),
      query(
        `SELECT m.district, count(*)::int AS municipalities,
                round(percentile_cont(0.5) WITHIN GROUP (ORDER BY v.value)::numeric, 3) AS median
         FROM ${S}.indicator_values v JOIN ${S}.municipalities m USING (bfs)
         WHERE v.canton = $1 AND v.indicator = $2 AND v.year = $3 GROUP BY m.district ORDER BY m.district`,
        params,
      ),
    ]);
    return { canton, indicator, year, ...stats, districts };
  });

  /**
   * One municipality with every indicator of its canton: value, median of the
   * canton's municipalities and rank (1 = highest). An indicator the municipality
   * has no value for in that year is left out.
   */
  app.get("/municipalities/:bfs", async (request) => {
    const { bfs } = bfsParams.parse(request.params);
    const { year } = z.object({ year: yearParam }).parse(request.query);
    const municipality = await getMunicipality(bfs);
    const [canton, indicators] = await Promise.all([
      getCanton(municipality.canton),
      query(
        `SELECT i.key, i.name, i.name_local, i.unit, i.decimals, s.year, s.value, s.median,
                round((s.value - s.median)::numeric, 2) AS difference, s.rank, s.municipalities,
                (SELECT c.value FROM ${S}.canton_values c
                 WHERE c.canton = i.canton AND c.indicator = i.key AND c.year = s.year) AS canton_value
         FROM ${S}.indicators i
         JOIN LATERAL (
           SELECT x.year, own.value,
                  round(percentile_cont(0.5) WITHIN GROUP (ORDER BY x.value)::numeric, 3) AS median,
                  (count(*) FILTER (WHERE x.value > own.value))::int + 1 AS rank,
                  count(*)::int AS municipalities
           FROM ${S}.indicator_values x
           JOIN ${S}.indicator_values own
             ON own.canton = x.canton AND own.indicator = x.indicator AND own.year = x.year AND own.bfs = $1
           WHERE x.canton = i.canton AND x.indicator = i.key
             AND x.year = GREATEST(i.first_year, LEAST(i.last_year, $3::int))
           GROUP BY x.year, own.value
         ) s ON true
         WHERE i.canton = $2
         ORDER BY i.position`,
        [bfs, municipality.canton, year ?? 9999],
      ),
    ]);
    return { ...municipality, canton, indicators };
  });

  /** Yearly values of one indicator, next to the median of the canton's municipalities and the canton's own figure. */
  app.get("/municipalities/:bfs/series", async (request) => {
    const { bfs } = bfsParams.parse(request.params);
    const q = z.object({ indicator: indicatorParam, from: yearParam, to: yearParam }).parse(request.query);
    const municipality = await getMunicipality(bfs);
    const { indicator } = await indicatorYear(municipality.canton, q.indicator, undefined);
    const points = await query(
      `SELECT v.year, max(v.value) FILTER (WHERE v.bfs = $1) AS value,
              round(percentile_cont(0.5) WITHIN GROUP (ORDER BY v.value)::numeric, 3) AS median,
              (SELECT c.value FROM ${S}.canton_values c
               WHERE c.canton = $2 AND c.indicator = $3 AND c.year = v.year) AS canton_value
       FROM ${S}.indicator_values v
       WHERE v.canton = $2 AND v.indicator = $3 AND v.year BETWEEN $4 AND $5
       GROUP BY v.year ORDER BY v.year`,
      [bfs, municipality.canton, indicator.key, q.from ?? indicator.firstYear, q.to ?? indicator.lastYear],
    );
    return { municipality, indicator, points };
  });

  /** The municipalities of the same canton closest in population, for a like-for-like comparison. */
  app.get("/municipalities/:bfs/peers", async (request) => {
    const { bfs } = bfsParams.parse(request.params);
    const q = z
      .object({ indicator: indicatorParam, year: yearParam, limit: z.coerce.number().int().min(1).max(20).default(4) })
      .parse(request.query);
    const municipality = await getMunicipality(bfs);
    const { indicator, year } = await indicatorYear(municipality.canton, q.indicator, q.year);
    const [items, stats] = await Promise.all([
      query(
        `SELECT m.bfs, m.name, m.district, m.population, v.value, m.bfs = $1 AS selected
         FROM ${S}.municipalities m
         JOIN ${S}.indicator_values v ON v.bfs = m.bfs AND v.indicator = $3 AND v.year = $4
         WHERE m.canton = $2
         ORDER BY m.bfs <> $1, abs(ln(m.population::float8 / $5)), m.bfs LIMIT ${q.limit + 1}`,
        [bfs, municipality.canton, indicator.key, year, municipality.population],
      ),
      queryOne(
        `SELECT round(percentile_cont(0.5) WITHIN GROUP (ORDER BY value)::numeric, 3) AS median
         FROM ${S}.indicator_values WHERE canton = $1 AND indicator = $2 AND year = $3`,
        [municipality.canton, indicator.key, year],
      ),
    ]);
    return { canton: municipality.canton, indicator, year, median: stats!.median, items };
  });

  // ===== Switzerland: tax burden of model households in every municipality =====

  /** What can be compared: household profiles, income levels and cantons. */
  app.get("/ch/meta", async () => ({
    taxYear: TAX_YEAR,
    profiles: Object.entries(PROFILES).map(([key, name]) => ({ key, name })),
    incomes: await incomes(),
    cantons: await query(
      `SELECT canton, count(*)::int AS municipalities FROM ${S}.ch_municipalities GROUP BY canton ORDER BY canton`,
    ),
    measure: "Cantonal, municipal and church tax as a percentage of gross employment income; direct federal tax is listed separately.",
    source: ESTV,
  }));

  /** Municipality picker: names containing the text, those starting with it first. */
  app.get("/ch/municipalities", async (request) => {
    const q = z
      .object({ ...pageParams, q: z.string().trim().max(100).optional(), canton: csv.optional() })
      .parse(request.query);
    const text = q.q ? escapeLike(q.q) : undefined;
    const w = new Where()
      .add("name ILIKE ?", text && `%${text}%`)
      .add("canton = ANY(?)", q.canton?.map((c) => c.toUpperCase()));
    return paginate({
      select: "bfs, name, canton",
      from: `${S}.ch_municipalities`,
      where: w,
      // $1 is the "%text%" pattern; without its leading % it matches names starting with the text.
      orderBy: text ? "(name ILIKE substr($1, 2)) DESC, name, bfs" : "name, bfs",
      page: q.page,
      pageSize: q.pageSize,
    });
  });

  /**
   * Side-by-side tax bill of up to 12 municipalities for one household and income.
   * `rank` counts from the lowest burden among all Swiss municipalities.
   */
  app.get("/ch/compare", async (request) => {
    const q = z.object({ bfs: bfsList, profile: profileParam, income: incomeParam }).parse(request.query);
    const income = await checkIncome(q.income);
    await chMunicipalities(q.bfs);
    const [rows, stats, federal] = await Promise.all([
      query<{ bfs: number; name: string; canton: string; burdenPct: number; rank: number }>(
        `SELECT m.bfs, m.name, m.canton, a.burden_pct, a.rank
         FROM (SELECT bfs, burden_pct, rank() OVER (ORDER BY burden_pct)::int AS rank
               FROM ${S}.ch_tax_burden WHERE profile = $1 AND income = $2) a
         JOIN ${S}.ch_municipalities m USING (bfs)
         WHERE a.bfs = ANY($3) ORDER BY a.burden_pct, m.name`,
        [q.profile, income, q.bfs],
      ),
      queryOne<{ municipalities: number; min: number; max: number; median: number }>(
        `SELECT count(*)::int AS municipalities, min(burden_pct) AS min, max(burden_pct) AS max,
                round(percentile_cont(0.5) WITHIN GROUP (ORDER BY burden_pct)::numeric, 3) AS median
         FROM ${S}.ch_tax_burden WHERE profile = $1 AND income = $2`,
        [q.profile, income],
      ),
      queryOne<{ burdenPct: number }>(
        `SELECT burden_pct FROM ${S}.ch_federal_tax WHERE profile = $1 AND income = $2`,
        [q.profile, income],
      ),
    ]);
    const federalTax = chf(income, federal!.burdenPct);
    const lowest = chf(income, rows[0].burdenPct);
    return {
      taxYear: TAX_YEAR,
      profile: { key: q.profile, name: PROFILES[q.profile] },
      income,
      federal: { burdenPct: federal!.burdenPct, tax: federalTax },
      switzerland: {
        municipalities: stats!.municipalities,
        min: { burdenPct: stats!.min, tax: chf(income, stats!.min) },
        median: { burdenPct: stats!.median, tax: chf(income, stats!.median) },
        max: { burdenPct: stats!.max, tax: chf(income, stats!.max) },
      },
      items: rows.map((row) => {
        const tax = chf(income, row.burdenPct);
        return {
          ...row,
          tax,
          totalTax: tax + federalTax,
          totalPct: Math.round((row.burdenPct + federal!.burdenPct) * 1000) / 1000,
          extraVsLowest: tax - lowest,
        };
      }),
      source: ESTV,
    };
  });

  /** The burden of the chosen municipalities at every income level, for a line chart. */
  app.get("/ch/curve", async (request) => {
    const q = z.object({ bfs: bfsList, profile: profileParam }).parse(request.query);
    const municipalities = await chMunicipalities(q.bfs);
    const [points, federal] = await Promise.all([
      query<{ bfs: number; income: number; burdenPct: number }>(
        `SELECT bfs, income, burden_pct FROM ${S}.ch_tax_burden
         WHERE profile = $1 AND bfs = ANY($2) ORDER BY bfs, income`,
        [q.profile, q.bfs],
      ),
      query(`SELECT income, burden_pct FROM ${S}.ch_federal_tax WHERE profile = $1 ORDER BY income`, [q.profile]),
    ]);
    return {
      taxYear: TAX_YEAR,
      profile: { key: q.profile, name: PROFILES[q.profile] },
      federal,
      items: q.bfs.map((id) => ({
        ...municipalities.find((m) => m.bfs === id)!,
        points: points.filter((p) => p.bfs === id).map(({ income, burdenPct }) => ({ income, burdenPct })),
      })),
    };
  });

  /** All municipalities ordered by burden for one household and income, optionally within cantons. */
  app.get("/ch/ranking", async (request) => {
    const q = z
      .object({ ...pageParams, profile: profileParam, income: incomeParam, canton: csv.optional(), order: orderParam })
      .parse(request.query);
    const income = await checkIncome(q.income);
    const page = await paginate<{ burdenPct: number }>({
      select: "bfs, name, canton, burden_pct, rank",
      from: `(SELECT m.bfs, m.name, m.canton, b.burden_pct, rank() OVER (ORDER BY b.burden_pct)::int AS rank
              FROM ${S}.ch_tax_burden b JOIN ${S}.ch_municipalities m USING (bfs)
              WHERE b.profile = $1 AND b.income = $2) r`,
      where: new Where([q.profile, income]).add("canton = ANY(?)", q.canton?.map((c) => c.toUpperCase())),
      orderBy: orderBy({ burden: "burden_pct" }, "burden", q.order, "name, bfs"),
      page: q.page,
      pageSize: q.pageSize,
    });
    return {
      taxYear: TAX_YEAR,
      profile: { key: q.profile, name: PROFILES[q.profile] },
      income,
      ...page,
      items: page.items.map((row) => ({ ...row, tax: chf(income, row.burdenPct) })),
    };
  });
};
