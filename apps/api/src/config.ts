const env = process.env;

export const config = {
  port: Number(env.PORT ?? 4000),
  // Local only by default; the Docker image sets HOST=0.0.0.0.
  host: env.HOST ?? "127.0.0.1",
  databaseUrl: env.DATABASE_URL ?? "postgres://portfolio:portfolio@localhost:5432/portfolio",
  /** Multiplies every dataset's row count. */
  seedScale: Number(env.SEED_SCALE ?? 1),
};

if (!(config.seedScale > 0)) throw new Error("SEED_SCALE must be a positive number");
