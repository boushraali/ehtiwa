-- Block vs. mute, one report per family per target, one post per run,
-- and a public points cache. (Runtime-role grants live in db/grants.sql.)

alter table blocks add column kind text not null default 'block' check (kind in ('block', 'mute'));
-- Post owners must be able to check "did this family block me?" via the system context.
drop policy blocks_own on blocks;
create policy blocks_own on blocks for all
  using (family_id = app.family_id() or app.is_system())
  with check (family_id = app.family_id());

create unique index reports_once_idx on reports(reporter_family_id, target_type, target_id);
create unique index posts_run_once_idx on posts(run_id) where run_id is not null;

-- Public level: only the totals are exposed (the ledger itself stays private).
alter table families add column points_total int not null default 0;
alter table families add column completed_total int not null default 0;

create or replace function app.bump_family_points() returns trigger
  language plpgsql security definer set search_path = public, app as $$
begin
  update families
     set points_total = points_total + new.points,
         completed_total = completed_total + case when new.reason = 'activity_completed' then 1 else 0 end
   where id = new.family_id;
  return new;
end $$;
create trigger points_cache after insert on points_ledger
  for each row execute function app.bump_family_points();
