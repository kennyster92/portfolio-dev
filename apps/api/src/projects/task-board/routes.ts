import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { query, queryOne } from "../../db.ts";
import { notFound } from "../../lib/http.ts";
import { idParams, orderBy, orderParam, pageParams, paginate, Where } from "../../lib/query.ts";

const SORT = {
  id: "id",
  title: "title",
  priority: "array_position(ARRAY['low', 'medium', 'high', 'urgent'], priority)",
  dueDate: "due_date",
  createdAt: "created_at",
  updatedAt: "updated_at",
  storyPoints: "story_points",
};

const tasksQuery = z.object({
  ...pageParams,
  sort: z.enum(Object.keys(SORT) as [keyof typeof SORT]).default("id"),
  order: orderParam,
  boardId: z.coerce.number().int().optional(),
  columnId: z.coerce.number().int().optional(),
  assigneeId: z.coerce.number().int().optional(),
  priority: z.enum(["low", "medium", "high", "urgent"]).optional(),
  label: z.string().optional(),
  /** Matches title or key, case-insensitive. */
  q: z.string().trim().min(1).optional(),
});

// The card fields a board needs; the description and timestamps come with the detail.
const CARD = "id, key, board_id, column_id, position, title, priority, labels, assignee_id, story_points, due_date, version";

export const routes: FastifyPluginAsync = async (app) => {
  app.get("/users", () => query("SELECT * FROM task_board.users ORDER BY id"));

  /** Boards with their task count. */
  app.get("/boards", () =>
    query(`
      SELECT b.*, count(t.id)::int AS task_count
      FROM task_board.boards b LEFT JOIN task_board.tasks t ON t.board_id = b.id
      GROUP BY b.id ORDER BY b.id`),
  );

  /** A whole board: its columns in order, each with its task cards in order. */
  app.get("/boards/:id", async (request) => {
    const { id } = idParams.parse(request.params);
    const [board, columns, tasks] = await Promise.all([
      queryOne("SELECT * FROM task_board.boards WHERE id = $1", [id]),
      query("SELECT id, name, position, wip_limit FROM task_board.columns WHERE board_id = $1 ORDER BY position", [id]),
      query(`SELECT ${CARD} FROM task_board.tasks WHERE board_id = $1 ORDER BY column_id, position`, [id]),
    ]);
    if (!board) throw notFound("Board", id);
    return {
      ...board,
      columns: columns.map((column) => ({ ...column, tasks: tasks.filter((task) => task.columnId === column.id) })),
    };
  });

  /** Flat, filterable task list across boards. */
  app.get("/tasks", async (request) => {
    const q = tasksQuery.parse(request.query);
    const term = q.q && `%${q.q.replace(/[\\%_]/g, "\\$&")}%`;
    const where = new Where()
      .add("board_id = ?", q.boardId)
      .add("column_id = ?", q.columnId)
      .add("assignee_id = ?", q.assigneeId)
      .add("priority = ?", q.priority)
      .add("? = ANY(labels)", q.label)
      .add("(title ILIKE ? OR key ILIKE ?)", term, term);
    return paginate({
      select: `${CARD}, created_at, updated_at`,
      from: "task_board.tasks",
      where,
      orderBy: orderBy(SORT, q.sort, q.order),
      page: q.page,
      pageSize: q.pageSize,
    });
  });

  /** Full task with its comments, oldest first. */
  app.get("/tasks/:id", async (request) => {
    const { id } = idParams.parse(request.params);
    const [task, comments] = await Promise.all([
      queryOne("SELECT * FROM task_board.tasks WHERE id = $1", [id]),
      query("SELECT id, author_id, body, created_at FROM task_board.comments WHERE task_id = $1 ORDER BY created_at", [id]),
    ]);
    if (!task) throw notFound("Task", id);
    return { ...task, comments };
  });
};
