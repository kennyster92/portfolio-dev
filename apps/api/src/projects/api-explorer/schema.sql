CREATE TABLE api_explorer.customers (
  id         integer PRIMARY KEY,
  name       text NOT NULL,
  email      text NOT NULL UNIQUE,
  company    text NOT NULL,
  country    text NOT NULL,
  tier       text NOT NULL CHECK (tier IN ('free', 'pro', 'enterprise')),
  created_at timestamptz NOT NULL
);

CREATE TABLE api_explorer.products (
  id       integer PRIMARY KEY,
  name     text NOT NULL,
  category text NOT NULL,
  price    numeric(8, 2) NOT NULL
);

CREATE TABLE api_explorer.orders (
  id          integer PRIMARY KEY,
  customer_id integer NOT NULL REFERENCES api_explorer.customers,
  status      text NOT NULL CHECK (status IN ('pending', 'paid', 'shipped', 'delivered', 'cancelled')),
  total       numeric(10, 2) NOT NULL,
  placed_at   timestamptz NOT NULL
);

CREATE TABLE api_explorer.order_items (
  id         integer PRIMARY KEY,
  order_id   integer NOT NULL REFERENCES api_explorer.orders,
  product_id integer NOT NULL REFERENCES api_explorer.products,
  quantity   integer NOT NULL,
  unit_price numeric(8, 2) NOT NULL
);

CREATE INDEX orders_customer ON api_explorer.orders (customer_id, placed_at DESC);
CREATE INDEX order_items_order ON api_explorer.order_items (order_id);
