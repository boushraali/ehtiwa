import { buildApp } from "./app";
import { config } from "./config";
import { closePool } from "./db";
import { purgeExpiredSessions } from "./auth";
import { startModerationWorker } from "./moderation";
import { getLlm } from "./ai/provider";
import { getModerator } from "./moderation";
import { resetInterruptedRuns } from "./reference/pipeline";

const c = config();
const app = await buildApp();

// Report service status by name only — never print secrets.
app.log.info(
  { ai: getLlm() ? `${getLlm()!.provider}:${getLlm()!.model}` : "not configured", moderation: getModerator()?.name ?? "not configured (human review only)", storage: c.STORAGE_DRIVER },
  "service status",
);

await resetInterruptedRuns();
const stopWorker = startModerationWorker();
const housekeeping = setInterval(() => void purgeExpiredSessions().catch(() => {}), 6 * 3600 * 1000);
housekeeping.unref();

await app.listen({ port: c.PORT, host: "0.0.0.0" });

const shutdown = async () => {
  stopWorker();
  await app.close();
  await closePool();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
