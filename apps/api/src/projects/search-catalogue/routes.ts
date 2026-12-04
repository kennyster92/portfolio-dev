import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { query, queryOne } from "../../db.ts";
import { notFound } from "../../lib/http.ts";
import { bool, csv, idParams, pageParams, Where } from "../../lib/query.ts";

const SORT = {
  relevance: "", // filled in per request: rank when there is a query, popularity otherwise
  popular: "review_count DESC",
  priceAsc: "price ASC",
  priceDesc: "price DESC",
  rating: "rating DESC, review_count DESC",
  newest: "created_at DESC",
};

const searchQuery = z.object({
  ...pageParams,
  q: z.string().trim().max(200).optional(),
  sort: z.enum(Object.keys(SORT) as [keyof typeof SORT]).default("relevance"),
  /** Facet filters: comma-separated, any of the listed values. */
  category: csv.optional(),
  brand: csv.optional(),
  color: csv.optional(),
  tag: csv.optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  inStock: bool.optional(),
  /** Set to false to skip the facet counts, e.g. when only loading the next page. */
  facets: bool.default(true),
});
type Search = z.infer<typeof searchQuery>;

const FACETS = { category: "category", brand: "brand", color: "color" } as const;
type Facet = keyof typeof FACETS;

/**
 * Builds a prefix-matching tsquery from free text: every word must match and the
 * last one matches as a prefix, so results update while the user is still typing.
 * "wireless headph" -> "wireless & headph:*"
 */
function toTsQuery(text: string | undefined) {
  const words = text?.toLowerCase().match(/[\p{L}\p{N}]+/gu);
  if (!words) return undefined;
  return words.map((word, i) => (i === words.length - 1 ? `${word}:*` : word)).join(" & ");
}

/** WHERE for the search; `skip` leaves one filter out (see the facet counts below). */
function where(f: Search, skip?: Facet | "price") {
  // A query of only stop words ("the") parses to an empty tsquery; treat it as no query
  // instead of matching nothing.
  const ts = toTsQuery(f.q);
  const w = new Where().add("(numnode(to_tsquery('english', ?)) = 0 OR search @@ to_tsquery('english', ?))", ts, ts);
  for (const facet of Object.keys(FACETS) as Facet[]) {
    if (facet !== skip) w.add(`${FACETS[facet]} = ANY(?)`, f[facet]);
  }
  if (skip !== "price") w.add("price >= ?", f.minPrice).add("price <= ?", f.maxPrice);
  w.add("tags && ?", f.tag).add("rating >= ?", f.minRating);
  if (f.inStock !== undefined) w.add(f.inStock ? "stock > 0" : "stock = 0");
  return w;
}

const HIGHLIGHT = "StartSel=<mark>, StopSel=</mark>";

export const routes: FastifyPluginAsync = async (app) => {
  /**
   * Full-text search with filters, sorting, paging and facet counts in one call.
   * `titleHighlight` and `snippet` wrap the matched words in <mark>.
   */
  app.get("/products", async (request) => {
    const q = searchQuery.parse(request.query);
    const tsQuery = toTsQuery(q.q);
    const w = where(q);
    const filterParams = [...w.params];

    let order = SORT[q.sort];
    let highlight = "title AS title_highlight, left(description, 160) AS snippet";
    if (tsQuery) {
      const ts = `to_tsquery('english', ${w.param(tsQuery)})`;
      if (q.sort === "relevance") order = `ts_rank(search, ${ts}) DESC, review_count DESC`;
      highlight = `ts_headline('english', title, ${ts}, 'HighlightAll=true, ${HIGHLIGHT}') AS title_highlight,
                   ts_headline('english', description, ${ts}, 'MaxFragments=1, MaxWords=24, MinWords=10, ${HIGHLIGHT}') AS snippet`;
    }
    order ||= SORT.popular;

    // Highlighting is costly, so it runs only on the rows of the requested page.
    const items = query(
      `SELECT id, sku, title, brand, category, product_type, color, tags, price, rating, review_count,
              stock, stock > 0 AS in_stock, created_at, ${highlight}
       FROM (SELECT * FROM search_catalogue.products ${w.sql}
             ORDER BY ${order}, id LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}) page
       ORDER BY ${order}, id`,
      w.params,
    );
    const total = queryOne(`SELECT count(*)::int AS total FROM search_catalogue.products ${w.sql}`, filterParams);

    // Each facet is counted with every filter except its own, so picking "Electronics"
    // still shows how many results the other categories would add.
    const facetCounts = (facet: Facet) => {
      const fw = where(q, facet);
      return query(
        `SELECT ${FACETS[facet]} AS value, count(*)::int AS count
         FROM search_catalogue.products ${fw.sql} GROUP BY 1 ORDER BY 2 DESC, 1`,
        fw.params,
      );
    };
    const priceRange = () => {
      const pw = where(q, "price");
      return queryOne(`SELECT min(price) AS min, max(price) AS max FROM search_catalogue.products ${pw.sql}`, pw.params);
    };

    const [rows, counted, category, brand, color, price] = await Promise.all([
      items,
      total,
      ...(q.facets ? [facetCounts("category"), facetCounts("brand"), facetCounts("color"), priceRange()] : []),
    ]);
    return {
      items: rows,
      total: counted!.total,
      page: q.page,
      pageSize: q.pageSize,
      pageCount: Math.ceil(counted!.total / q.pageSize),
      ...(q.facets && { facets: { category, brand, color, price } }),
    };
  });

  app.get("/products/:id", async (request) => {
    const { id } = idParams.parse(request.params);
    const product = await queryOne(
      `SELECT id, sku, title, description, brand, category, product_type, color, tags, price, rating,
              review_count, stock, stock > 0 AS in_stock, created_at
       FROM search_catalogue.products WHERE id = $1`,
      [id],
    );
    if (!product) throw notFound("Product", id);
    return product;
  });

  /** Autocomplete: the most reviewed products whose title contains the text. */
  app.get("/suggest", async (request) => {
    const q = z
      .object({ q: z.string().trim().min(2).max(100), limit: z.coerce.number().int().min(1).max(20).default(8) })
      .parse(request.query);
    return query(
      `SELECT id, title, category, price FROM search_catalogue.products
       WHERE title ILIKE $1 ORDER BY review_count DESC, id LIMIT ${q.limit}`,
      [`%${q.q.replace(/[\\%_]/g, "\\$&")}%`],
    );
  });
};
