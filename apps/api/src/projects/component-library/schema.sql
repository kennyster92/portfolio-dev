CREATE TABLE component_library.employees (
  id          integer PRIMARY KEY,
  first_name  text NOT NULL,
  last_name   text NOT NULL,
  email       text NOT NULL UNIQUE,
  department  text NOT NULL,
  job_title   text NOT NULL,
  country     text NOT NULL,
  city        text NOT NULL,
  salary      integer NOT NULL,
  start_date  date NOT NULL,
  status      text NOT NULL CHECK (status IN ('active', 'on_leave', 'terminated')),
  remote      boolean NOT NULL,
  performance smallint NOT NULL CHECK (performance BETWEEN 1 AND 5)
);

CREATE INDEX employees_department ON component_library.employees (department);
CREATE INDEX employees_start_date ON component_library.employees (start_date);
