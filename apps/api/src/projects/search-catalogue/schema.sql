-- Trigram index support, for the "contains" matching behind suggestions.
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;

CREATE TABLE search_catalogue.products (
  id           integer PRIMARY KEY,
  sku          text NOT NULL UNIQUE,
  title        text NOT NULL,
  description  text NOT NULL,
  brand        text NOT NULL,
  category     text NOT NULL,
  product_type text NOT NULL,
  color        text NOT NULL,
  tags         text[] NOT NULL,
  price        numeric(8, 2) NOT NULL,
  rating       numeric(2, 1) NOT NULL,
  review_count integer NOT NULL,
  stock        integer NOT NULL,
  created_at   timestamptz NOT NULL,
  -- Full-text document, kept up to date by Postgres. Weights rank a title match
  -- above a brand/category match, and those above a description match.
  search tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('english', title), 'A') ||
    setweight(to_tsvector('english', brand || ' ' || category || ' ' || product_type), 'B') ||
    setweight(to_tsvector('english', description), 'C')
  ) STORED
);
