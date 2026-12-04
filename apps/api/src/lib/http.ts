/** An error Fastify turns into a response with this status code. */
export function httpError(statusCode: number, message: string) {
  return Object.assign(new Error(message), { statusCode });
}

export function notFound(what: string, id: unknown) {
  return httpError(404, `${what} ${id} not found`);
}
