// Grants the reviewer (admin) role to an existing account: npm run admin:create -- someone@example.com
// Uses DATABASE_ADMIN_URL (owner), so it is never reachable from the web app.
import pg from "pg";

const email = process.argv[2];
const url = process.env.DATABASE_ADMIN_URL;
if (!email || !url) {
  console.error("Usage: npm run admin:create -- <email>   (requires DATABASE_ADMIN_URL)");
  process.exit(1);
}
const client = new pg.Client({ connectionString: url, ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: true } : undefined });
await client.connect();
const res = await client.query("update users set role = 'admin' where email = $1 returning id", [email]);
await client.end();
if (!res.rowCount) {
  console.error("No account with that email. Register first, then run this again.");
  process.exit(1);
}
console.log("Reviewer role granted.");
