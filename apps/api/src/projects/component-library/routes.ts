import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { query, queryOne } from "../../db.ts";
import { notFound } from "../../lib/http.ts";
import { bool, csv, idParams, orderBy, orderParam, pageParams, paginate, Where } from "../../lib/query.ts";

const SORT = {
  id: "id",
  name: "last_name, first_name",
  email: "email",
  department: "department",
  jobTitle: "job_title",
  country: "country",
  salary: "salary",
  startDate: "start_date",
  status: "status",
  performance: "performance",
};

const employeesQuery = z.object({
  ...pageParams,
  sort: z.enum(Object.keys(SORT) as [keyof typeof SORT]).default("id"),
  order: orderParam,
  /** Matches name or email, case-insensitive. */
  q: z.string().trim().min(1).optional(),
  /** Comma-separated; any of. */
  department: csv.optional(),
  status: csv.optional(),
  country: csv.optional(),
  remote: bool.optional(),
  minSalary: z.coerce.number().int().optional(),
  maxSalary: z.coerce.number().int().optional(),
  startedFrom: z.iso.date().optional(),
  startedTo: z.iso.date().optional(),
});

// Fields the searchable select can list, mapped to their column.
const OPTION_FIELDS = { department: "department", jobTitle: "job_title", country: "country", city: "city" };

const optionsQuery = z.object({
  q: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const like = (term: string) => `%${term.replace(/[\\%_]/g, "\\$&")}%`;

export const routes: FastifyPluginAsync = async (app) => {
  /** Data table source: server-side paging, sorting and filtering. */
  app.get("/employees", async (request) => {
    const q = employeesQuery.parse(request.query);
    const term = q.q && like(q.q);
    const where = new Where()
      .add("(first_name || ' ' || last_name ILIKE ? OR email ILIKE ?)", term, term)
      .add("department = ANY(?)", q.department)
      .add("status = ANY(?)", q.status)
      .add("country = ANY(?)", q.country)
      .add("remote = ?", q.remote)
      .add("salary >= ?", q.minSalary)
      .add("salary <= ?", q.maxSalary)
      .add("start_date >= ?", q.startedFrom)
      .add("start_date <= ?", q.startedTo);
    return paginate({
      select: "*",
      from: "component_library.employees",
      where,
      orderBy: orderBy(SORT, q.sort, q.order),
      page: q.page,
      pageSize: q.pageSize,
    });
  });

  app.get("/employees/:id", async (request) => {
    const { id } = idParams.parse(request.params);
    const employee = await queryOne("SELECT * FROM component_library.employees WHERE id = $1", [id]);
    if (!employee) throw notFound("Employee", id);
    return employee;
  });

  /** Distinct values of one field with counts, filtered by `q`: feeds dropdowns and the searchable select. */
  app.get("/options/:field", async (request) => {
    const { field } = z.object({ field: z.enum(Object.keys(OPTION_FIELDS) as [keyof typeof OPTION_FIELDS]) }).parse(request.params);
    const q = optionsQuery.parse(request.query);
    const column = OPTION_FIELDS[field];
    const where = new Where().add(`${column} ILIKE ?`, q.q ? like(q.q) : undefined);
    return query(
      `SELECT ${column} AS value, count(*)::int AS count
       FROM component_library.employees ${where.sql}
       GROUP BY 1 ORDER BY 1 LIMIT ${q.limit}`,
      where.params,
    );
  });
};
