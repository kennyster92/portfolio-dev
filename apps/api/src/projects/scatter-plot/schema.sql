CREATE TABLE scatter_plot.categories (
  id       smallint PRIMARY KEY,
  name     text NOT NULL,
  color    text NOT NULL,
  -- Centre and spread of the cluster this category's points are drawn from.
  center_x real NOT NULL,
  center_y real NOT NULL,
  spread_x real NOT NULL,
  spread_y real NOT NULL
);

CREATE TABLE scatter_plot.points (
  id          integer PRIMARY KEY,
  x           real NOT NULL,
  y           real NOT NULL,
  category_id smallint NOT NULL REFERENCES scatter_plot.categories,
  value       real NOT NULL,
  recorded_at timestamptz NOT NULL
);
