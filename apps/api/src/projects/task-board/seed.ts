import { weighted } from "../../lib/random.ts";
import type { SeedContext } from "../types.ts";

const BOARDS = [
  { key: "WEB", name: "Website Relaunch", description: "Marketing site redesign and CMS migration." },
  { key: "APP", name: "Mobile App", description: "iOS and Android client for the customer portal." },
  { key: "PLAT", name: "Platform Migration", description: "Moving services to the new container platform." },
  { key: "DS", name: "Design System", description: "Shared components, tokens and documentation." },
  { key: "DATA", name: "Data Pipeline", description: "Ingestion, warehouse models and reporting." },
  { key: "SUP", name: "Customer Support", description: "Escalations and tooling for the support team." },
];

// Name, WIP limit and share of the board's tasks.
const COLUMNS = [
  { name: "Backlog", wip_limit: null, weight: 30 },
  { name: "To Do", wip_limit: null, weight: 18 },
  { name: "In Progress", wip_limit: 8, weight: 10 },
  { name: "In Review", wip_limit: 5, weight: 7 },
  { name: "Done", wip_limit: null, weight: 35 },
];

const VERBS = ["Implement", "Fix", "Refactor", "Design", "Document", "Test", "Investigate", "Optimise", "Migrate", "Review", "Add", "Remove"];
const SUBJECTS = [
  "login flow", "search indexing", "payment webhook", "onboarding checklist", "export to CSV", "dark mode", "email templates",
  "rate limiting", "image uploads", "audit log", "session timeout", "billing page", "notification settings", "API pagination",
  "error tracking", "cache invalidation", "date picker", "permissions matrix", "CI pipeline", "database indexes",
  "landing page hero", "password reset", "feature flags", "analytics events", "accessibility of forms", "mobile navigation",
  "release notes", "load tests", "backup job", "dependency upgrades",
];
const LABELS = ["bug", "feature", "tech-debt", "ux", "backend", "frontend", "infra", "docs"];
const COLORS = ["#2563eb", "#dc2626", "#16a34a", "#d97706", "#7c3aed", "#0891b2", "#db2777", "#475569"];

export async function seed({ faker, insert, rows, now }: SeedContext) {
  const users = Array.from({ length: 24 }, (_, i) => {
    const first = faker.person.firstName();
    const last = faker.person.lastName();
    return { id: i + 1, name: `${first} ${last}`, initials: first[0] + last[0], color: COLORS[i % COLORS.length] };
  });
  await insert("users", users);

  const boards = BOARDS.map((board, i) => ({ id: i + 1, ...board }));
  await insert("boards", boards);

  const columns = boards.flatMap((board, b) =>
    COLUMNS.map((column, position) => ({
      id: b * COLUMNS.length + position + 1,
      board_id: board.id,
      name: column.name,
      position,
      wip_limit: column.wip_limit,
    })),
  );
  await insert("columns", columns);

  const columnWeights = COLUMNS.map((column, value) => ({ value, weight: column.weight }));
  const perBoard = new Map<number, number>(); // tasks so far, for keys like WEB-12
  const perColumn = new Map<number, number>(); // tasks so far, for positions
  const userId = () => faker.number.int({ min: 1, max: users.length });

  const tasks = Array.from({ length: rows(3_000) }, (_, i) => {
    const board = faker.helpers.arrayElement(boards);
    const column = columns[(board.id - 1) * COLUMNS.length + faker.helpers.weightedArrayElement(columnWeights)];
    const number = (perBoard.get(board.id) ?? 0) + 1;
    const position = perColumn.get(column.id) ?? 0;
    perBoard.set(board.id, number);
    perColumn.set(column.id, position + 1);
    const created = faker.date.recent({ days: 120, refDate: now });
    return {
      id: i + 1,
      key: `${board.key}-${number}`,
      board_id: board.id,
      column_id: column.id,
      position,
      title: `${faker.helpers.arrayElement(VERBS)} ${faker.helpers.arrayElement(SUBJECTS)}`,
      description: faker.hacker.phrase(),
      priority: weighted(faker, { low: 25, medium: 45, high: 22, urgent: 8 }),
      labels: faker.helpers.arrayElements(LABELS, { min: 0, max: 3 }),
      assignee_id: faker.datatype.boolean(0.85) ? userId() : null,
      reporter_id: userId(),
      story_points: faker.helpers.arrayElement([null, 1, 2, 3, 5, 8, 13]),
      due_date: faker.datatype.boolean(0.4)
        ? faker.date.soon({ days: 45, refDate: created }).toISOString().slice(0, 10)
        : null,
      version: faker.number.int({ min: 1, max: 9 }),
      created_at: created,
      updated_at: faker.date.between({ from: created, to: now }),
    };
  });
  await insert("tasks", tasks);

  const comments = Array.from({ length: rows(8_000) }, (_, i) => {
    const task = faker.helpers.arrayElement(tasks);
    return {
      id: i + 1,
      task_id: task.id,
      author_id: userId(),
      body: faker.hacker.phrase(),
      created_at: faker.date.between({ from: task.created_at, to: now }),
    };
  });
  await insert("comments", comments);
}
