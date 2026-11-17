// Vercel serverless entry: one Fastify instance per warm function instance.
// The SPA is served by Vercel's CDN (dist/client); this function only answers /api/*.
// Background jobs (moderation retries, long OCR runs for reference books) do not run here —
// see README «النشر على Vercel».
import type { IncomingMessage, ServerResponse } from "node:http";
import { buildApp } from "./app";

const ready = buildApp().then(async (app) => {
  await app.ready();
  return app;
});

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const app = await ready;
  app.server.emit("request", req, res);
}
