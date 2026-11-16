// Local development database without Docker: downloads/starts a real PostgreSQL
// (embedded-postgres) on port 5433 with data in .data/pg. Ctrl+C to stop.
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { migrate } from "./migrate";

const dataDir = resolve(".data/pg");
const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: "postgres",
  password: "postgres",
  port: 5433,
  persistent: true,
});

const fresh = !existsSync(dataDir);
if (fresh) await pg.initialise();
try {
  await pg.start();
} catch (e) {
  // Most often: another `npm run dev:db` is already running on 5433. Keep the dev stack going.
  console.warn("Could not start PostgreSQL (already running on port 5433?):", (e as Error).message.split("\n")[0]);
  process.exit(0);
}
if (fresh) {
  // The cluster may default to the Windows code page (and a UTF-8 cluster cannot be
  // initialised under a non-ASCII folder path), so create the app database explicitly as UTF-8.
  const client = pg.getPgClient();
  await client.connect();
  await client.query("create database ehtiwa with encoding 'UTF8' lc_collate 'C' lc_ctype 'C' template template0");
  await client.end();
}
console.log("PostgreSQL is running on localhost:5433 (database: ehtiwa, user: postgres).");

// Apply migrations automatically in development (idempotent).
const adminUrl = process.env.DATABASE_ADMIN_URL ?? "postgres://postgres:postgres@localhost:5433/ehtiwa";
const appPassword = process.env.DB_APP_PASSWORD ?? "change-me-locally";
try {
  await migrate(adminUrl, appPassword);
  console.log("Database is ready.");
} catch (e) {
  console.error("Migration failed:", (e as Error).message);
}

const stop = async () => {
  await pg.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
