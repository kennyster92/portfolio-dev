# Developer Portfolio — Shell + Microfrontends

A personal developer portfolio built as a **microfrontend platform**. A lightweight React
**shell** renders the portfolio (hero, project grid, skills, contact) and loads each
**mini project** — a small, independently built app that showcases one skill — at runtime
via [Module Federation](https://module-federation.io/).

**Stack:** React 19 · TypeScript · Vite 8 · Tailwind CSS 4 · React Router · Module Federation (`@module-federation/vite`) · pnpm workspaces · Fastify · PostgreSQL

---

## Project structure

```
portfolio-dev/
├── apps/
│   └── shell/                  # Host app: layout, routing, theming, remote loading
│       ├── index.html          # Applies the saved theme before first paint (no flash)
│       ├── vite.config.ts      # Federation host, React/ReactDOM shared as singletons
│       ├── .env.example        # Per-environment remote URL overrides
│       └── src/
│           ├── main.tsx        # Entry: ThemeProvider + global styles
│           ├── App.tsx         # Routes
│           ├── config/
│           │   └── profile.ts  # Your name, role, links, skills — edit this
│           ├── projects/
│           │   └── registry.ts # List of mini projects and where their remotes live
│           ├── mfe/            # Microfrontend runtime
│           │   ├── loadRemote.ts    # Registers + loads remotes, with caching
│           │   ├── RemoteApp.tsx    # Suspense / error boundary / retry wrapper
│           │   └── ErrorBoundary.tsx
│           ├── pages/          # HomePage, ProjectPage, NotFoundPage
│           ├── components/     # Layout, ProjectCard, StatusBadge, ThemeToggle
│           ├── lib/theme.tsx   # Light/dark theme context
│           └── styles/index.css# Tailwind + design tokens
│   └── api/                    # Backend: one API per mini project, on PostgreSQL
│       └── src/
│           ├── server.ts       # Entry: wait for the database, seed, listen
│           ├── seed.ts         # Creates and fills each project's schema
│           └── projects/<id>/  # schema.sql, seed.ts, routes.ts per mini project
├── packages/
│   └── mfe-contract/           # Shared TypeScript contract between shell and remotes
├── projects/
│   ├── _template/              # Starter for a new mini project (not built)
│   └── README.md               # How to add a mini project
├── docker/
│   ├── Dockerfile              # Multi-stage build for any workspace → nginx
│   ├── api.Dockerfile          # The API (apps/api)
│   └── nginx/                  # shell.conf (gateway + SPA), remote.conf (static)
├── docker-compose.yml          # Whole system: shell, one container per mini project, API, Postgres
├── package.json                # Root scripts
├── pnpm-workspace.yaml         # Workspaces: apps/*, projects/*, packages/*
└── tsconfig.base.json          # Shared compiler options
```

| Folder | Role |
| --- | --- |
| `apps/` | Deployable applications: the `shell` (host) and the `api` (backend for the mini projects). |
| `projects/` | One folder per mini project. Each is its own Vite app and federation **remote**, built and deployed independently. |
| `packages/` | Code shared at build time. `@portfolio/mfe-contract` defines the types both sides agree on. |

---

## How the shell works

### Routing — `src/App.tsx`

```
/                       → HomePage     (hero, project grid, skills, contact)
/projects/:projectId/*  → ProjectPage  (mounts the project's remote)
*                       → NotFoundPage
```

All routes render inside `Layout` (sticky header, theme toggle, footer). The project
route ends in a splat (`/*`), so a remote can own its own nested routes under its
`basePath`.

### Project registry — `src/projects/registry.ts`

The single source of truth for what the portfolio shows. Each entry is a
`ProjectManifest`:

```ts
{
  id: "task-board",                 // URL slug → /projects/task-board
  title: "Task Board",
  summary: "Drag-and-drop kanban …",
  tags: ["React", "DnD", "State"],
  status: "live" | "wip" | "planned",
  remote: {                         // omit while the project is only planned
    name: "task_board",             // federation name of the remote
    entry: remoteEntry("task-board", 5174),
  },
}
```

`remoteEntry(id, port)` resolves to `http://localhost:<port>/remoteEntry.js` in
development and to the same-origin path `/remotes/<id>/remoteEntry.js` in production
builds (served through the shell's nginx, see [Deployment](#deployment)). Setting
`VITE_REMOTE_<ID>` (for example `VITE_REMOTE_TASK_BOARD`) at build time overrides
both, for instance to load a remote from a CDN. Projects without a `remote` show an "Under construction" placeholder.

### Runtime remote loading — `src/mfe/`

Remotes are **not** declared in `vite.config.ts`. The shell is a federation host with
`remotes: {}` and registers remotes on demand, so adding a project never touches the
shell's build config.

- **`loadRemote.ts`** — `loadMicroFrontend(remote)` calls `registerRemotes` the first
  time a remote is used, then `loadRemote("<name>/App")`. Results are cached per
  module, and failed loads are evicted from the cache so a retry fetches again. It also
  checks that the module has a default export.
- **`RemoteApp.tsx`** — wraps the remote in an `ErrorBoundary` and `Suspense`. While
  loading it shows a skeleton. On failure it shows the error with a **Retry** button,
  which remounts the boundary. React 19's `use()` unwraps the load promise, and the
  remote is rendered as `<App basePath={…} theme={…} />`.

### Shared contract — `packages/mfe-contract`

```ts
interface MicroFrontendProps {
  basePath: string;          // e.g. "/projects/task-board"
  theme: "light" | "dark";   // the shell's current theme
}
type MicroFrontendModule = { default: ComponentType<MicroFrontendProps> };
```

Every remote exposes `./App` whose default export matches this contract. `react` and
`react-dom` are shared **singletons**, so the shell and all remotes run on one React
instance.

### Theming and design tokens

- `lib/theme.tsx` keeps the theme in React context, toggles the `dark` class on
  `<html>` and persists the choice to `localStorage`. An inline script in `index.html`
  applies it before first paint to avoid a flash.
- `styles/index.css` defines design tokens with Tailwind 4's `@theme`
  (`--color-bg`, `--color-fg`, `--color-surface`, `--color-accent`, …) and
  overrides them under `.dark`.
- Remotes use the same token names and load **only Tailwind utilities** (no reset,
  no `:root` theme). A mounted remote therefore inherits the shell's fonts, colors and
  dark mode instead of overriding them. See [`projects/README.md`](projects/README.md#styling).

### Personal content — `src/config/profile.ts`

Name, role, tagline, location, email, social links and skill groups shown by the shell.

---

## Backend API — `apps/api`

One Fastify service backs all mini projects. Each project has its own folder, its own
Postgres schema and its own route group, so the APIs stay independent of each other:

```
apps/api/src/projects/<id>/
├── schema.sql   # tables of the Postgres schema <id with underscores>
├── seed.ts      # generates the project's data
└── routes.ts    # endpoints, mounted at /api/<id>/
```

| Project | Generated data | Endpoints under `/api/<id>` |
| --- | --- | --- |
| `globe-3d` | 250,000 animal observations with GPS positions: 83 species in 8 animal groups, 33 regions | `/observations` (box, group, species and date filters; column arrays per group), `/observations/:id`, `/aggregate` (grid cells per group), `/timeline`, `/groups`, `/species`, `/regions`, `/stats` |
| `component-library` | 5,000 employees | `/employees` (paging, sorting, filters), `/employees/:id`, `/options/:field` (searchable select) |
| `task-board` | 6 boards, 3,000 tasks, 8,000 comments, 24 users | `/boards`, `/boards/:id` (columns with cards), `/tasks`, `/tasks/:id`, `/users` |
| `search-catalogue` | 20,000 products | `/products` (full-text search, facets, highlighting), `/products/:id`, `/suggest` |
| `municipal-finance` | Real open data: finance indicators per year for the municipalities of Zurich (160; 7 indicators, 1990–2026), Ticino (106; 8 indicators, 2010–2026) and Bern (335; 8 indicators, 2012–2026), and the 2018 tax burden of 4 model households at 24 income levels in 2,222 Swiss municipalities | `/cantons`, `/cantons/:canton/indicators`, `/cantons/:canton/municipalities` (ranking), `/cantons/:canton/summary`, `/municipalities/:bfs`, `…/series`, `…/peers`, `/ch/meta`, `/ch/municipalities`, `/ch/compare`, `/ch/curve`, `/ch/ranking` |

`GET /api` lists every endpoint with the row count of each project, and `GET /api/health`
checks the database connection. Every route except `/api/health` and the login needs an
access token (see [Authentication](#authentication)). Query parameters are documented next to each route in
`routes.ts`; an invalid one returns `400` with the offending field.

- **Conventions.** JSON keys are camelCase. Lists take `page` and `pageSize` (max 200)
  and return `{ items, total, page, pageSize, pageCount }`; most also take `sort` and
  `order`. Multi-value filters are comma-separated (`department=Design,Legal`).
- **Read-only.** Every project endpoint is a `GET`; nothing can be changed through them.
- **Search.** `search-catalogue` uses Postgres full-text search (a generated `tsvector`
  column with a GIN index). `titleHighlight` and `snippet` contain `<mark>` tags around
  the matches.

### Authentication

Callers log in with an account and send the returned JWT with every request:

```ts
const login = await fetch("/api/auth/login", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email, password }),
});
const { accessToken, expiresIn } = await login.json(); // expiresIn: seconds, 3600 by default

const res = await fetch("/api/task-board/boards", {
  headers: { Authorization: `Bearer ${accessToken}` },
});
```

| Route | |
| --- | --- |
| `POST /api/auth/login` | `{ email, password }` → `{ accessToken, tokenType: "Bearer", expiresIn }`. `401` for wrong credentials, `403` for a disabled account, `429` after 10 attempts per minute. |
| `GET /api/auth/me` | The account behind the token. |
| anything else without a valid token | `401`. Log in again when a token has expired; there is no refresh token. |

- **Accounts** are stored in the `auth.accounts` table with a scrypt password hash. The
  seeder never touches that schema, so reseeding keeps them.
- **The configured account.** On start the API creates the account named by
  `API_ACCOUNT_EMAIL` / `API_ACCOUNT_PASSWORD`, or updates its password when the variable
  changed. In development these default to `demo@example.com` / `demo-password-123` and
  `JWT_SECRET` to a fixed development value. With `NODE_ENV=production` (the Docker
  image) all three must be set, or the API exits with an error.
- **Enabled flag.** A disabled account cannot log in, and tokens it already holds stop
  working on the next request: the account is checked on every call.
- **Tokens** are signed with HS256 and `JWT_SECRET`. Changing the secret invalidates
  every token.

```bash
pnpm --filter api account list
pnpm --filter api account add someone@example.com      # prints a generated password once
pnpm --filter api account disable someone@example.com
pnpm --filter api account enable someone@example.com
# on the server: docker compose exec api node src/accounts.ts list
```

A mini project that logs in from the browser has to ship the credentials in its
JavaScript, where any visitor can read them. The token then keeps out anonymous scripts
and crawlers, but not someone who opens the dev tools; that needs a login form where
visitors enter credentials themselves.

### Seeding

On start the API creates each project's schema and fills it, about 580,000 rows in
about 25 seconds on the first run. Later starts skip projects whose data is up to date and
rebuild only those whose `schema.sql` or `seed.ts` changed. The data is generated with a
fixed seed, so every run produces the same names, products and tasks; timestamps are
relative to the moment of seeding.

`municipal-finance` is the exception: it loads real figures from the `.tsv` files in
`apps/api/src/projects/municipal-finance/data/`, built from the finance statistics of the
cantons of Zurich, Ticino and Bern and from the Federal Tax Administration. `data/build.py`
downloads the sources and rebuilds the files (it needs Python with `openpyxl` and `xlrd`);
bump `DATA_VERSION` in its `seed.ts` afterwards so running databases are reseeded. The
cantons share indicator keys where the concept is the same (`tax_rate`, `tax_capacity`,
`net_assets`, …), but each has its own list, years and definitions: see
`/cantons/:canton/indicators`.

```bash
pnpm seed                       # bring the data up to date without starting the API
pnpm seed --force               # regenerate everything
pnpm seed --force task-board    # regenerate one project
SEED_SCALE=0.1 pnpm seed        # a tenth of the rows (2 doubles them)
```

### Calling it from a mini project

Use a path on the page's own origin; it works in dev and in production without CORS:

```ts
const res = await fetch("/api/search-catalogue/products?q=desk&category=Furniture", {
  headers: { Authorization: `Bearer ${accessToken}` },
});
```

In development the Vite dev servers (shell and every mini project) forward `/api` to
`localhost:4000`. In production the shell's nginx forwards it to the `api` container.

### Adding an API for a new mini project

1. Create `apps/api/src/projects/<id>/` with `schema.sql`, `seed.ts`, `routes.ts` and
   an `index.ts` (copy an existing folder).
2. Add it to the list in `apps/api/src/projects/index.ts`.

---

## Getting started

Requires Node 24+, pnpm and Docker (for the database).

```bash
pnpm install
pnpm dev          # shell only → http://localhost:5173
pnpm db           # start Postgres on localhost:5432 (set DB_PORT to change)
pnpm dev:all      # shell + every mini project + API (http://localhost:4000/api)
pnpm build        # build all workspaces
pnpm typecheck
```

The API reads `PORT`, `DATABASE_URL`, `SEED_SCALE` and the auth settings from the environment or from
`apps/api/.env` (see `apps/api/.env.example`). Node runs its TypeScript sources directly,
so it has no build step.

## Adding a mini project

```bash
cp -r projects/_template projects/task-board
```

1. In `projects/task-board/package.json`, set `"name"` to `task-board`.
2. In `projects/task-board/vite.config.ts`, set `NAME` to `task_board` and pick a unique `PORT`.
3. In `apps/shell/src/projects/registry.ts`, add a `remote` block to the entry and set its `status`.
4. Run `pnpm install`, then `pnpm dev:all`.
5. To deploy it, add an `mfe-task-board` service to `docker-compose.yml` (a commented example is in the file).

Full details are in [`projects/README.md`](projects/README.md).

## Deployment

The whole system runs with Docker Compose. The shell joins an external Docker network
called `web`, shared with the server's Caddy, so create it once per machine:

```bash
docker network create web
```

On the server, no host ports are published. Caddy reaches the shell over `web`:

```bash
docker compose up -d --build
docker compose down
```

Locally, add the override that publishes the shell on a host port:

```bash
docker compose -f docker-compose.yml -f docker-compose.local.yml up -d --build   # → http://localhost:3010 (set PORT to change)
```

```
                    ┌──────────────── docker network ────────────────┐
Caddy ── web net ──▶│ shell (nginx)                                  │
                    │  /              → shell build (SPA fallback)   │
                    │  /remotes/<id>/ → proxy ──▶ mfe-<id> (nginx)   │
                    │  /api/          → proxy ──▶ api ──▶ db         │
                    └────────────────────────────────────────────────┘
```

- **`shell`** is the only public container. nginx serves the shell's build, falls back
  to `index.html` for deep links, and forwards `/remotes/<id>/…` to the container named
  `mfe-<id>`. It uses Docker's DNS at request time, so remotes can be added or
  restarted without touching the shell, and a stopped remote just shows the shell's
  "failed to load" card with a Retry button.
- **`mfe-<id>`** containers each serve one mini project's static build. Mini projects
  are built with `base: /remotes/<id>/`, so everything loads from one origin and no CORS
  setup is needed.
- **`api`** serves `/api/…` for all mini projects and **`db`** is its Postgres. Neither
  is published; the database keeps its data in the `db-data` volume. Its password
  defaults to `portfolio` and can be set with `POSTGRES_PASSWORD` before the first start
  (Postgres only reads it when the volume is created).
- **Required before deploying:** set `JWT_SECRET`, `API_ACCOUNT_EMAIL` and
  `API_ACCOUNT_PASSWORD` in the stack's environment (see
  [Authentication](#authentication)). Without them the `api` container exits on start;
  the shell and the mini projects still run.
- **`docker/Dockerfile`** is shared by all services: the `APP` build arg picks the
  workspace to build and `NGINX_CONF` picks the server config. Dependencies are fetched
  from the lockfile in a separate layer, so source edits don't re-download packages.
- Hashed files under `/assets/` are cached for a year. `index.html` and
  `remoteEntry.js` are always revalidated, so a redeploy shows up immediately.

### Public URL — https://dev.kevinceni.ch

One Caddy serves every site on the server. It runs as its own Compose project, owns ports
80/443 and the certificates, and reaches each site by name over the `web` network:

```
dev.kevinceni.ch ── Caddy :443 ──(web network)──▶ portfolio-shell:80 (nginx)
```

1. DNS: an `A` record for `dev.kevinceni.ch` pointing at the server's public IP.
2. Shared Caddy, e.g. `/srv/caddy/docker-compose.yml`:

   ```yaml
   services:
     caddy:
       image: caddy:2
       restart: unless-stopped
       ports: ["80:80", "443:443", "443:443/udp"]
       volumes:
         - ./Caddyfile:/etc/caddy/Caddyfile:ro
         - caddy_data:/data        # certificates
         - caddy_config:/config
       networks: [web]
   volumes: { caddy_data: {}, caddy_config: {} }
   networks: { web: { external: true } }
   ```

3. Site block in the Caddyfile. Caddy issues the HTTPS certificate on its own:

   ```caddy
   dev.kevinceni.ch {
       reverse_proxy portfolio-shell:80
   }
   ```

   `portfolio-shell` is the shell's alias on the `web` network (set in `docker-compose.yml`).
   Don't use `localhost:3010` here: inside the Caddy container, `localhost` is Caddy itself.
4. Reload: `docker exec <caddy> caddy reload --config /etc/caddy/Caddyfile`.

Other sites follow the same pattern: join `web`, give the entry service a unique alias,
publish no ports, and add a site block.

To redeploy a single mini project without touching the shell:

```bash
docker compose up -d --build mfe-task-board
```
