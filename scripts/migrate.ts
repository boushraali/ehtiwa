// Applies db/migrations/*.sql in order, ensures the runtime role, re-applies grants,
// and upserts the curated activity library. Runs with DATABASE_ADMIN_URL (owner).
import pg from "pg";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { LIBRARY } from "../shared/library";

const APP_ROLE = "ehtiwa_app";

function findDbDir(): string {
  for (const candidate of [resolve("db"), resolve("/app/db")]) if (existsSync(join(candidate, "migrations"))) return candidate;
  throw new Error("db/migrations directory not found (run from the project root).");
}

export async function migrate(adminUrl: string, appPassword: string, opts: { ssl?: boolean; log?: boolean } = {}) {
  const log = opts.log === false ? () => {} : (m: string) => console.log(m);
  const dbDir = findDbDir();
  const client = new pg.Client({ connectionString: adminUrl, ssl: opts.ssl ? { rejectUnauthorized: true } : undefined });
  await client.connect();
  try {
    const enc = (await client.query("show server_encoding")).rows[0].server_encoding;
    if (enc !== "UTF8") throw new Error(`Database encoding is ${enc}; Ehtiwa requires UTF8 (create the database with ENCODING 'UTF8').`);

    // 1) Runtime role: login, no superuser, no BYPASSRLS.
    const { rowCount } = await client.query("select 1 from pg_roles where rolname = $1", [APP_ROLE]);
    const pw = client.escapeLiteral(appPassword);
    // Defaults are NOSUPERUSER/NOBYPASSRLS; stating them explicitly can be refused on managed
    // PostgreSQL where the admin isn't a superuser, so rely on the defaults and verify below.
    if (!rowCount) {
      await client.query(`create role ${APP_ROLE} login password ${pw}`);
      log(`created role ${APP_ROLE}`);
    } else {
      await client.query(`alter role ${APP_ROLE} with login password ${pw}`);
    }
    const role = (await client.query("select rolsuper, rolbypassrls from pg_roles where rolname = $1", [APP_ROLE])).rows[0];
    if (role.rolsuper || role.rolbypassrls) throw new Error(`${APP_ROLE} must not be superuser or BYPASSRLS — row-level security would be ignored.`);

    // 2) Migrations.
    await client.query("create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())");
    const applied = new Set((await client.query("select name from schema_migrations")).rows.map((r) => r.name as string));
    const files = readdirSync(join(dbDir, "migrations")).filter((f) => f.endsWith(".sql")).sort();
    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = readFileSync(join(dbDir, "migrations", file), "utf8");
      await client.query("begin");
      try {
        await client.query(sql);
        await client.query("insert into schema_migrations(name) values ($1)", [file]);
        await client.query("commit");
        log(`applied ${file}`);
      } catch (e) {
        await client.query("rollback");
        throw new Error(`migration ${file} failed: ${(e as Error).message}`);
      }
    }

    // 3) Grants (idempotent).
    await client.query(readFileSync(join(dbDir, "grants.sql"), "utf8"));

    // 4) Library seed (idempotent upsert by slug).
    for (const item of LIBRARY) {
      const c = item.content;
      await client.query(
        `insert into activities (family_id, source, slug, activity_type, title, age_min, age_max, difficulty, duration_minutes, location, interests, content, saved)
         values (null, 'library', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, true)
         on conflict (slug) do update set activity_type = excluded.activity_type, title = excluded.title,
           age_min = excluded.age_min, age_max = excluded.age_max, difficulty = excluded.difficulty,
           duration_minutes = excluded.duration_minutes, location = excluded.location,
           interests = excluded.interests, content = excluded.content`,
        [item.slug, c.activityType, c.title, c.ageRange.min, c.ageRange.max, c.difficulty, c.durationMinutes, c.location, item.interests, JSON.stringify(c)],
      );
    }
    log(`library: ${LIBRARY.length} activities`);
  } finally {
    await client.end();
  }
}

const isMain = process.argv[1] && /migrate\.(ts|mjs|js)$/.test(process.argv[1]);
if (isMain) {
  const adminUrl = process.env.DATABASE_ADMIN_URL;
  const appPassword = process.env.DB_APP_PASSWORD;
  if (!adminUrl || !appPassword) {
    console.error("DATABASE_ADMIN_URL and DB_APP_PASSWORD are required.");
    process.exit(1);
  }
  migrate(adminUrl, appPassword, { ssl: process.env.DATABASE_SSL === "true" })
    .then(() => console.log("migrations complete"))
    .catch((e) => {
      console.error(e.message);
      process.exit(1);
    });
}
