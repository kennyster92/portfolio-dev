-- Cantons with their own municipal finance statistics. Each publishes a different
-- set of indicators, so the indicator list is kept per canton.
CREATE TABLE municipal_finance.cantons (
  code     char(2) PRIMARY KEY,
  name     text NOT NULL,
  position smallint NOT NULL,
  source   text NOT NULL
);

CREATE TABLE municipal_finance.municipalities (
  bfs             integer PRIMARY KEY,  -- official municipality number, unique in Switzerland
  canton          char(2) NOT NULL REFERENCES municipal_finance.cantons,
  name            text NOT NULL,
  district        text NOT NULL,
  region          text NOT NULL,
  population      integer NOT NULL,
  population_year smallint NOT NULL
);
CREATE INDEX ON municipal_finance.municipalities (canton);

CREATE TABLE municipal_finance.indicators (
  canton     char(2) NOT NULL REFERENCES municipal_finance.cantons,
  key        text NOT NULL,     -- the same key means the same concept in every canton
  position   smallint NOT NULL,
  name       text NOT NULL,
  name_local text NOT NULL,     -- as the canton calls it
  unit       text NOT NULL,     -- '%', 'CHF', 'index' or 'factor'
  decimals   smallint NOT NULL,
  note       text NOT NULL,
  first_year smallint NOT NULL,
  last_year  smallint NOT NULL,
  PRIMARY KEY (canton, key)
);

-- One value per municipality and year. A municipality without accounts for a year has no row.
CREATE TABLE municipal_finance.indicator_values (
  canton    char(2) NOT NULL,
  indicator text NOT NULL,
  year      smallint NOT NULL,
  bfs       integer NOT NULL REFERENCES municipal_finance.municipalities,
  value     numeric(10, 2) NOT NULL,
  PRIMARY KEY (canton, indicator, year, bfs),
  FOREIGN KEY (canton, indicator) REFERENCES municipal_finance.indicators
);
CREATE INDEX ON municipal_finance.indicator_values (bfs, indicator, year);

-- The official figure for the canton as a whole, where the source publishes one.
CREATE TABLE municipal_finance.canton_values (
  canton    char(2) NOT NULL,
  indicator text NOT NULL,
  year      smallint NOT NULL,
  value     numeric(10, 2) NOT NULL,
  PRIMARY KEY (canton, indicator, year),
  FOREIGN KEY (canton, indicator) REFERENCES municipal_finance.indicators
);

-- Switzerland: cantonal, municipal and church tax as a share of gross income, for
-- model households at fixed income levels (tax year 2018).
CREATE TABLE municipal_finance.ch_municipalities (
  bfs    integer PRIMARY KEY,
  name   text NOT NULL,
  canton char(2) NOT NULL
);
CREATE INDEX ON municipal_finance.ch_municipalities (canton);

CREATE TABLE municipal_finance.ch_tax_burden (
  profile    text NOT NULL,
  income     integer NOT NULL,   -- gross employment income in CHF
  bfs        integer NOT NULL REFERENCES municipal_finance.ch_municipalities,
  burden_pct numeric(6, 3) NOT NULL,
  PRIMARY KEY (profile, income, bfs)
);
CREATE INDEX ON municipal_finance.ch_tax_burden (bfs, profile);

-- Direct federal tax for the same households; it is the same in every municipality.
CREATE TABLE municipal_finance.ch_federal_tax (
  profile    text NOT NULL,
  income     integer NOT NULL,
  burden_pct numeric(6, 3) NOT NULL,
  PRIMARY KEY (profile, income)
);
