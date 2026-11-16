-- Re-applied after every migration run (idempotent) so new tables are covered.
-- Least privilege for the runtime role; row access is further limited by RLS.
grant usage on schema public, app to ehtiwa_app;
grant execute on all functions in schema app to ehtiwa_app;
grant select, insert, update, delete on all tables in schema public to ehtiwa_app;
-- Families may rename themselves but never edit their cached totals.
revoke update on families from ehtiwa_app;
grant update (pseudonym, avatar) on families to ehtiwa_app;
-- The audit log is append-only.
revoke update, delete on moderation_log from ehtiwa_app;
revoke all on schema_migrations from ehtiwa_app;
