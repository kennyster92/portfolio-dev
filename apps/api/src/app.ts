import Fastify from "fastify";
import { ZodError } from "zod";
import { registerAuth } from "./auth.ts";
import { query } from "./db.ts";
import { projects } from "./projects/index.ts";

export async function buildApp() {
  const app = Fastify({
    logger: { level: process.env.LOG_LEVEL ?? "info" },
    // Behind the shell's nginx: take the client address from X-Forwarded-For.
    trustProxy: true,
  });

  // Invalid query strings or params (Zod) are the caller's mistake: 400 with details.
  app.setErrorHandler((err: Error & { statusCode?: number }, request, reply) => {
    if (err instanceof ZodError) {
      return reply.status(400).send({
        statusCode: 400,
        error: "Bad Request",
        issues: err.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
      });
    }
    const statusCode = err.statusCode && err.statusCode >= 400 ? err.statusCode : 500;
    if (statusCode >= 500) {
      request.log.error(err);
      return reply.status(statusCode).send({ statusCode, error: "Internal Server Error" });
    }
    return reply.status(statusCode).send({ statusCode, error: err.message });
  });

  app.setNotFoundHandler((request, reply) =>
    reply.status(404).send({ statusCode: 404, error: `No route ${request.method} ${request.url.split("?")[0]}` }),
  );

  // Collected as routes register, to list them at /api.
  const endpoints: Record<string, string[]> = {};
  app.addHook("onRoute", (route) => {
    const project = projects.find((p) => route.url.startsWith(`/api/${p.id}/`));
    const methods = [route.method].flat().filter((m) => m !== "HEAD");
    if (!project || methods.length === 0) return;
    (endpoints[project.id] ??= []).push(`${methods.join("|")} ${route.url}`);
  });

  // Everything registered from here on needs a token, unless marked public.
  await registerAuth(app);

  app.get("/api/health", { config: { public: true } }, async () => {
    await query("SELECT 1");
    return { status: "ok" };
  });

  app.get("/api", async () => {
    const state = await query("SELECT project, row_count, seeded_at FROM public.seed_state");
    return {
      projects: projects.map((p) => {
        const seeded = state.find((s) => s.project === p.id);
        return {
          id: p.id,
          basePath: `/api/${p.id}`,
          rows: seeded?.rowCount ?? 0,
          seededAt: seeded?.seededAt ?? null,
          endpoints: endpoints[p.id] ?? [],
        };
      }),
    };
  });

  for (const project of projects) {
    app.register(project.routes, { prefix: `/api/${project.id}` });
  }

  return app;
}
