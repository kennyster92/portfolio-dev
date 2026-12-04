import { buildApp } from "./app.ts";
import { config } from "./config.ts";
import { pool, waitForDb } from "./db.ts";
import { ensureSeeded } from "./seed.ts";

let app: Awaited<ReturnType<typeof buildApp>>;
try {
  await waitForDb();
  app = await buildApp();
  await ensureSeeded({ log: (message) => app.log.info(message) });
  await app.listen({ port: config.port, host: config.host });
} catch (err) {
  console.error(err);
  process.exit(1);
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    await app.close();
    await pool.end();
    process.exit(0);
  });
}
