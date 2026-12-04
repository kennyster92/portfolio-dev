CREATE TABLE task_board.users (
  id       integer PRIMARY KEY,
  name     text NOT NULL,
  initials text NOT NULL,
  color    text NOT NULL
);

CREATE TABLE task_board.boards (
  id          integer PRIMARY KEY,
  key         text NOT NULL UNIQUE,
  name        text NOT NULL,
  description text NOT NULL
);

CREATE TABLE task_board.columns (
  id        integer PRIMARY KEY,
  board_id  integer NOT NULL REFERENCES task_board.boards,
  name      text NOT NULL,
  position  integer NOT NULL,
  wip_limit integer
);

CREATE TABLE task_board.tasks (
  id           integer PRIMARY KEY,
  key          text NOT NULL UNIQUE,
  board_id     integer NOT NULL REFERENCES task_board.boards,
  column_id    integer NOT NULL REFERENCES task_board.columns,
  -- Order within the column, top to bottom.
  position     integer NOT NULL,
  title        text NOT NULL,
  description  text NOT NULL,
  priority     text NOT NULL CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  labels       text[] NOT NULL,
  assignee_id  integer REFERENCES task_board.users,
  reporter_id  integer NOT NULL REFERENCES task_board.users,
  story_points smallint,
  due_date     date,
  -- Incremented on every change; lets a client detect that it edited a stale copy.
  version      integer NOT NULL,
  created_at   timestamptz NOT NULL,
  updated_at   timestamptz NOT NULL
);

CREATE TABLE task_board.comments (
  id         integer PRIMARY KEY,
  task_id    integer NOT NULL REFERENCES task_board.tasks,
  author_id  integer NOT NULL REFERENCES task_board.users,
  body       text NOT NULL,
  created_at timestamptz NOT NULL
);

CREATE INDEX tasks_board_column ON task_board.tasks (board_id, column_id, position);
CREATE INDEX tasks_assignee ON task_board.tasks (assignee_id);
CREATE INDEX comments_task ON task_board.comments (task_id, created_at);
