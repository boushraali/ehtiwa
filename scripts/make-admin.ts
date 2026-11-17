// Grants a staff role to an existing account (server-side only):
//   npm run admin:create -- someone@example.com             → admin (everything, incl. reference library)
//   npm run admin:create -- someone@example.com moderator   → community review only
//   npm run admin:create -- someone@example.com parent      → revoke staff access
// Uses DATABASE_ADMIN_URL (owner), so it is never reachable from the web app.
import pg from "pg";

const email = process.argv[2];
const role = process.argv[3] ?? "admin";
const url = process.env.DATABASE_ADMIN_URL;
if (!email || !url || !["admin", "moderator", "parent"].includes(role)) {
  console.error("Usage: npm run admin:create -- <email> [admin|moderator|parent]   (requires DATABASE_ADMIN_URL)");
  process.exit(1);
}
const client = new pg.Client({ connectionString: url, ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: true } : undefined });
await client.connect();
const res = await client.query("update users set role = $2 where email = $1 returning id", [email, role]);
// A role change takes effect immediately: existing sessions are re-read on every request.
await client.end();
if (!res.rowCount) {
  console.error("No account with that email. Register first, then run this again.");
  process.exit(1);
}
console.log(`Role set to ${role}.`);
