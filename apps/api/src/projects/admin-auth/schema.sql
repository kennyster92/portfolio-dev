CREATE TABLE admin_auth.roles (
  id          integer PRIMARY KEY,
  name        text NOT NULL UNIQUE,
  description text NOT NULL,
  permissions text[] NOT NULL
);

CREATE TABLE admin_auth.users (
  id            integer PRIMARY KEY,
  name          text NOT NULL,
  email         text NOT NULL UNIQUE,
  role_id       integer NOT NULL REFERENCES admin_auth.roles,
  status        text NOT NULL CHECK (status IN ('active', 'invited', 'suspended')),
  mfa_enabled   boolean NOT NULL,
  -- Null until the first login (invited users).
  last_login_at timestamptz,
  created_at    timestamptz NOT NULL
);

CREATE TABLE admin_auth.audit_log (
  id          integer PRIMARY KEY,
  actor_id    integer NOT NULL REFERENCES admin_auth.users,
  action      text NOT NULL,
  target_type text NOT NULL,
  target_id   integer,
  ip          inet NOT NULL,
  success     boolean NOT NULL,
  created_at  timestamptz NOT NULL
);

CREATE INDEX users_role ON admin_auth.users (role_id);
CREATE INDEX audit_log_created ON admin_auth.audit_log (created_at DESC);
CREATE INDEX audit_log_actor ON admin_auth.audit_log (actor_id, created_at DESC);
