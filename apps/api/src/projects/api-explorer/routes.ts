import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { query, queryOne } from "../../db.ts";
import { httpError, notFound } from "../../lib/http.ts";
import { idParams, orderBy, orderParam, pageParams, paginate, Where } from "../../lib/query.ts";

/**
 * Network conditions any endpoint of this project can simulate, e.g.
 * `/customers/1?delay=800&jitter=400&failRate=0.3`.
 */
const simulationParams = z.object({
  /** Fixed delay before responding, in ms. */
  delay: z.coerce.number().int().min(0).max(10_000).default(0),
  /** Extra random delay between 0 and this many ms. */
  jitter: z.coerce.number().int().min(0).max(5_000).default(0),
  /** Probability (0–1) that the request fails instead of answering. */
  failRate: z.coerce.number().min(0).max(1).default(0),
  failStatus: z.coerce.number().pipe(z.union([z.literal(429), z.literal(500), z.literal(502), z.literal(503), z.literal(504)])).default(503),
  /** Lets the browser cache the response for this many seconds; default is to revalidate every time. */
  maxAge: z.coerce.number().int().min(0).max(3_600).optional(),
});

const customersQuery = z.object({
  ...pageParams,
  sort: z.enum(["id", "name", "company", "country", "createdAt"]).default("id"),
  order: orderParam,
  tier: z.enum(["free", "pro", "enterprise"]).optional(),
  q: z.string().trim().min(1).optional(),
});

const ordersQuery = z.object({
  ...pageParams,
  sort: z.enum(["id", "total", "placedAt"]).default("id"),
  order: orderParam,
  status: z.enum(["pending", "paid", "shipped", "delivered", "cancelled"]).optional(),
  customerId: z.coerce.number().int().optional(),
});

const productsQuery = z.object({
  ...pageParams,
  sort: z.enum(["id", "name", "price"]).default("id"),
  order: orderParam,
  category: z.string().optional(),
});

export const routes: FastifyPluginAsync = async (app) => {
  // Simulated latency and failures, applied before the real handler runs.
  app.addHook("preHandler", async (request, reply) => {
    const sim = simulationParams.parse(request.query);
    const wait = Math.round(sim.delay + Math.random() * sim.jitter);
    if (wait > 0) {
      // Stop waiting when the client cancels the request (the socket closes).
      const cancelled = new AbortController();
      const onClose = () => cancelled.abort();
      request.raw.socket.once("close", onClose);
      try {
        await sleep(wait, undefined, { signal: cancelled.signal });
      } catch {
        throw httpError(499, "Client closed the request");
      } finally {
        request.raw.socket.off("close", onClose);
      }
    }
    reply.header("Server-Timing", `simulated;dur=${wait}`);
    reply.header("Cache-Control", sim.maxAge === undefined ? "private, no-cache" : `private, max-age=${sim.maxAge}`);
    if (Math.random() < sim.failRate) {
      reply.header("Cache-Control", "no-store");
      if (sim.failStatus === 429 || sim.failStatus === 503) reply.header("Retry-After", "1");
      throw httpError(sim.failStatus, "Simulated failure");
    }
  });

  // ETag on every successful response, so a revalidation costs a 304 instead of the body.
  app.addHook("onSend", async (request, reply, payload) => {
    if (reply.statusCode !== 200 || typeof payload !== "string") return payload;
    const etag = `W/"${createHash("sha1").update(payload).digest("base64url")}"`;
    reply.header("ETag", etag);
    if (request.headers["if-none-match"] !== etag) return payload;
    reply.code(304);
    return "";
  });

  app.get("/customers", async (request) => {
    const q = customersQuery.parse(request.query);
    const term = q.q && `%${q.q.replace(/[\\%_]/g, "\\$&")}%`;
    const where = new Where().add("tier = ?", q.tier).add("(name ILIKE ? OR company ILIKE ?)", term, term);
    const sort = { id: "id", name: "name", company: "company", country: "country", createdAt: "created_at" };
    return paginate({ select: "*", from: "api_explorer.customers", where, orderBy: orderBy(sort, q.sort, q.order), page: q.page, pageSize: q.pageSize });
  });

  app.get("/customers/:id", async (request) => {
    const { id } = idParams.parse(request.params);
    const customer = await queryOne("SELECT * FROM api_explorer.customers WHERE id = $1", [id]);
    if (!customer) throw notFound("Customer", id);
    return customer;
  });

  /** A customer's orders, newest first: the second step of a request chain. */
  app.get("/customers/:id/orders", async (request) => {
    const { id } = idParams.parse(request.params);
    return query("SELECT * FROM api_explorer.orders WHERE customer_id = $1 ORDER BY placed_at DESC", [id]);
  });

  app.get("/orders", async (request) => {
    const q = ordersQuery.parse(request.query);
    const where = new Where().add("status = ?", q.status).add("customer_id = ?", q.customerId);
    const sort = { id: "id", total: "total", placedAt: "placed_at" };
    return paginate({ select: "*", from: "api_explorer.orders", where, orderBy: orderBy(sort, q.sort, q.order), page: q.page, pageSize: q.pageSize });
  });

  app.get("/orders/:id", async (request) => {
    const { id } = idParams.parse(request.params);
    const order = await queryOne("SELECT * FROM api_explorer.orders WHERE id = $1", [id]);
    if (!order) throw notFound("Order", id);
    return order;
  });

  /** Line items only carry a productId; fetching each product is a natural N+1 to compare strategies on. */
  app.get("/orders/:id/items", async (request) => {
    const { id } = idParams.parse(request.params);
    return query("SELECT id, product_id, quantity, unit_price FROM api_explorer.order_items WHERE order_id = $1 ORDER BY id", [id]);
  });

  app.get("/products", async (request) => {
    const q = productsQuery.parse(request.query);
    const where = new Where().add("category = ?", q.category);
    const sort = { id: "id", name: "name", price: "price" };
    return paginate({ select: "*", from: "api_explorer.products", where, orderBy: orderBy(sort, q.sort, q.order), page: q.page, pageSize: q.pageSize });
  });

  app.get("/products/:id", async (request) => {
    const { id } = idParams.parse(request.params);
    const product = await queryOne("SELECT * FROM api_explorer.products WHERE id = $1", [id]);
    if (!product) throw notFound("Product", id);
    return product;
  });

  /** A heavier aggregate over every order line: monthly revenue per product category. */
  app.get("/reports/revenue", () =>
    query(`
      SELECT to_char(date_trunc('month', o.placed_at), 'YYYY-MM') AS month, p.category,
             count(DISTINCT o.id)::int AS orders, sum(i.quantity)::int AS units,
             round(sum(i.quantity * i.unit_price), 2) AS revenue
      FROM api_explorer.order_items i
      JOIN api_explorer.orders o ON o.id = i.order_id
      JOIN api_explorer.products p ON p.id = i.product_id
      WHERE o.status <> 'cancelled'
      GROUP BY 1, 2 ORDER BY 1, 2`),
  );
};
