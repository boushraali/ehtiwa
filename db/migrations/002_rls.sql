-- Row-level security. The runtime role (ehtiwa_app) is NOT the table owner and NOT a
-- superuser, so every query is filtered by these policies.
--
-- Per-transaction context (set with set_config(..., true) by server/src/db.ts):
--   app.ctx        'family' | 'admin' | 'system'
--   app.family_id  the caller's family
--   app.user_id    the caller's user
-- 'system' is used only by server code paths that must work without a signed-in family
-- (registration, login/session lookup, background moderation, report auto-hide).

create schema if not exists app;

create or replace function app.family_id() returns uuid
  language sql stable as $$ select nullif(current_setting('app.family_id', true), '')::uuid $$;
create or replace function app.user_id() returns uuid
  language sql stable as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;
create or replace function app.ctx() returns text
  language sql stable as $$ select coalesce(nullif(current_setting('app.ctx', true), ''), 'none') $$;
create or replace function app.is_admin() returns boolean
  language sql stable as $$ select app.ctx() = 'admin' $$;
create or replace function app.is_system() returns boolean
  language sql stable as $$ select app.ctx() = 'system' $$;
create or replace function app.is_member() returns boolean
  language sql stable as $$ select app.family_id() is not null and app.ctx() in ('family', 'admin') $$;

alter table families          enable row level security;
alter table family_settings   enable row level security;
alter table users             enable row level security;
alter table sessions          enable row level security;
alter table children          enable row level security;
alter table activities        enable row level security;
alter table activity_runs     enable row level security;
alter table run_children      enable row level security;
alter table survey_responses  enable row level security;
alter table memories          enable row level security;
alter table points_ledger     enable row level security;
alter table posts             enable row level security;
alter table comments          enable row level security;
alter table post_likes        enable row level security;
alter table follows           enable row level security;
alter table blocks            enable row level security;
alter table reports           enable row level security;
alter table moderation_log    enable row level security;
alter table monthly_reports   enable row level security;

-- families: only pseudonym + avatar live here, which are public by design.
create policy families_read   on families for select using (app.is_member() or app.is_system());
create policy families_insert on families for insert with check (app.is_system());
create policy families_update on families for update using (id = app.family_id()) with check (id = app.family_id());
create policy families_delete on families for delete using (id = app.family_id());

create policy settings_own on family_settings for all
  using (family_id = app.family_id() or app.is_system())
  with check (family_id = app.family_id() or app.is_system());

create policy users_self on users for all
  using (id = app.user_id() or app.is_system())
  with check (id = app.user_id() or app.is_system());

create policy sessions_self on sessions for all
  using (user_id = app.user_id() or app.is_system())
  with check (user_id = app.user_id() or app.is_system());

-- Strictly family-private tables.
create policy children_own on children for all
  using (family_id = app.family_id()) with check (family_id = app.family_id());
create policy runs_own on activity_runs for all
  using (family_id = app.family_id()) with check (family_id = app.family_id());
create policy run_children_own on run_children for all
  using (family_id = app.family_id()) with check (family_id = app.family_id());
create policy survey_own on survey_responses for all
  using (family_id = app.family_id()) with check (family_id = app.family_id());
create policy points_own on points_ledger for all
  using (family_id = app.family_id()) with check (family_id = app.family_id());
create policy blocks_own on blocks for all
  using (family_id = app.family_id()) with check (family_id = app.family_id());
create policy monthly_reports_own on monthly_reports for all
  using (family_id = app.family_id()) with check (family_id = app.family_id());

-- Activities: shared library is readable by members; family activities are private.
create policy activities_read on activities for select
  using ((family_id is null and app.is_member()) or family_id = app.family_id());
create policy activities_write on activities for insert with check (family_id = app.family_id());
create policy activities_update on activities for update using (family_id = app.family_id()) with check (family_id = app.family_id());
create policy activities_delete on activities for delete using (family_id = app.family_id());

-- Memories: private. Two narrow exceptions for photos attached to a post:
--   * reviewers (admin ctx) may read a memory whose photo awaits/has had human review;
--   * members may read a memory whose photo was approved on a publicly visible post.
create policy memories_own on memories for all
  using (family_id = app.family_id()) with check (family_id = app.family_id());
create policy memories_review on memories for select
  using (app.is_admin() and exists (
    select 1 from posts p where p.memory_id = memories.id and p.include_photo));
create policy memories_public_photo on memories for select
  using (app.is_member() and exists (
    select 1 from posts p
    where p.memory_id = memories.id and p.include_photo and p.photo_status = 'approved'
      and p.text_status = 'approved' and not p.hidden_by_report and not p.hidden_by_admin));

-- Posts: owners see their own in any state; other members only approved & not hidden.
create policy posts_read on posts for select using (
  family_id = app.family_id() or app.is_admin() or app.is_system()
  or (app.is_member() and text_status = 'approved' and not hidden_by_report and not hidden_by_admin));
create policy posts_insert on posts for insert with check (family_id = app.family_id());
create policy posts_update on posts for update
  using (family_id = app.family_id() or app.is_admin() or app.is_system());
create policy posts_delete on posts for delete using (family_id = app.family_id() or app.is_admin());

create policy comments_read on comments for select using (
  family_id = app.family_id() or app.is_admin() or app.is_system()
  or (app.is_member() and text_status = 'approved' and not hidden_by_report and not hidden_by_admin
      and exists (select 1 from posts p where p.id = comments.post_id)));
create policy comments_insert on comments for insert with check (family_id = app.family_id());
create policy comments_update on comments for update
  using (family_id = app.family_id() or app.is_admin() or app.is_system());
create policy comments_delete on comments for delete using (family_id = app.family_id() or app.is_admin());

create policy likes_read on post_likes for select using (app.is_member());
create policy likes_write on post_likes for insert with check (family_id = app.family_id());
create policy likes_delete on post_likes for delete using (family_id = app.family_id());

create policy follows_read on follows for select using (app.is_member());
create policy follows_write on follows for insert with check (follower_id = app.family_id());
create policy follows_delete on follows for delete using (follower_id = app.family_id());

create policy reports_insert on reports for insert with check (reporter_family_id = app.family_id());
create policy reports_read on reports for select using (reporter_family_id = app.family_id() or app.is_admin() or app.is_system());
create policy reports_update on reports for update using (app.is_admin());

create policy modlog_write on moderation_log for insert with check (app.is_admin() or app.is_system());
create policy modlog_read on moderation_log for select using (app.is_admin());

-- ───────────── Guards: owners can never approve their own content ─────────────
create or replace function app.guard_moderated() returns trigger language plpgsql as $$
begin
  if app.is_admin() or app.is_system() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.text_status := 'pending_review';
    new.hidden_by_report := false;
    new.hidden_by_admin := false;
    new.moderation_attempts := 0;
    if tg_table_name = 'posts' then
      new.photo_status := case when new.include_photo then 'pending_human' else 'none' end;
      new.published_at := null;
    end if;
    return new;
  end if;
  -- UPDATE by the owner: moderation columns are frozen.
  if new.text_status is distinct from old.text_status
     or new.hidden_by_report is distinct from old.hidden_by_report
     or new.hidden_by_admin is distinct from old.hidden_by_admin
     or new.moderation_attempts is distinct from old.moderation_attempts then
    raise exception 'moderation fields are read-only' using errcode = '42501';
  end if;
  if tg_table_name = 'posts' then
    if new.photo_status is distinct from old.photo_status
       or new.published_at is distinct from old.published_at
       or new.include_photo is distinct from old.include_photo
       -- memory_id may only become NULL (the family deleted the memory/photo).
       or (new.memory_id is distinct from old.memory_id and new.memory_id is not null) then
      raise exception 'moderation fields are read-only' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

create trigger posts_guard before insert or update on posts
  for each row execute function app.guard_moderated();
create trigger comments_guard before insert or update on comments
  for each row execute function app.guard_moderated();
