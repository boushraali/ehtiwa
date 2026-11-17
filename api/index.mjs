// Vercel function for every /api/* request (see vercel.json rewrites).
// The server is pre-bundled by `npm run build:server` into dist/server/vercel.mjs.
export { default } from "../dist/server/vercel.mjs";
