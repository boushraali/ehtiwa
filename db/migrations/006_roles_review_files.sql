-- Roles: 'moderator' reviews the community only; 'admin' also manages the reference library.
-- Review decisions are stored on the item (shown to its owner) and in the audit log.
-- Reference books may also be DOCX or TXT.

-- ───────────── Roles & security context ─────────────
alter table users drop constraint if exists users_role_check;
alter table users add constraint users_role_check check (role in ('parent', 'moderator', 'admin'));

-- app.ctx may now also be 'moderator'. is_admin() keeps its meaning for the community
-- policies ("a reviewer"); reference-library policies switch to is_platform_admin().
create or replace function app.is_admin() returns boolean
  language sql stable as $$ select app.ctx() in ('admin', 'moderator') $$;
create or replace function app.is_platform_admin() returns boolean
  language sql stable as $$ select app.ctx() = 'admin' $$;
create or replace function app.is_member() returns boolean
  language sql stable as $$ select app.family_id() is not null and app.ctx() in ('family', 'admin', 'moderator') $$;
grant execute on function app.is_platform_admin() to ehtiwa_app;

drop policy reference_books_staff on reference_books;
drop policy reference_pages_staff on reference_pages;
drop policy reference_chunks_staff on reference_chunks;
create policy reference_books_staff on reference_books for all
  using (app.is_platform_admin() or app.is_system()) with check (app.is_platform_admin() or app.is_system());
create policy reference_pages_staff on reference_pages for all
  using (app.is_platform_admin() or app.is_system()) with check (app.is_platform_admin() or app.is_system());
create policy reference_chunks_staff on reference_chunks for all
  using (app.is_platform_admin() or app.is_system()) with check (app.is_platform_admin() or app.is_system());

-- ───────────── Review decision on the item ─────────────
alter table posts
  add column review_reason       text check (char_length(review_reason) <= 500),
  add column reviewed_by         uuid references users(id) on delete set null,
  add column reviewed_at         timestamptz,
  add column photo_review_reason text check (char_length(photo_review_reason) <= 500),
  add column photo_reviewed_by   uuid references users(id) on delete set null,
  add column photo_reviewed_at   timestamptz;
alter table comments
  add column review_reason text check (char_length(review_reason) <= 500),
  add column reviewed_by   uuid references users(id) on delete set null,
  add column reviewed_at   timestamptz;

alter table moderation_log add column reason text check (char_length(reason) <= 500);

-- Owners can never touch moderation or review fields (extends 002's guard).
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
    new.review_reason := null;
    new.reviewed_by := null;
    new.reviewed_at := null;
    if tg_table_name = 'posts' then
      new.photo_status := case when new.include_photo then 'pending_human' else 'none' end;
      new.published_at := null;
      new.photo_review_reason := null;
      new.photo_reviewed_by := null;
      new.photo_reviewed_at := null;
    end if;
    return new;
  end if;
  if new.text_status is distinct from old.text_status
     or new.hidden_by_report is distinct from old.hidden_by_report
     or new.hidden_by_admin is distinct from old.hidden_by_admin
     or new.moderation_attempts is distinct from old.moderation_attempts
     or new.review_reason is distinct from old.review_reason
     or new.reviewed_by is distinct from old.reviewed_by
     or new.reviewed_at is distinct from old.reviewed_at then
    raise exception 'moderation fields are read-only' using errcode = '42501';
  end if;
  if tg_table_name = 'posts' then
    if new.photo_status is distinct from old.photo_status
       or new.published_at is distinct from old.published_at
       or new.include_photo is distinct from old.include_photo
       or new.photo_review_reason is distinct from old.photo_review_reason
       or new.photo_reviewed_by is distinct from old.photo_reviewed_by
       or new.photo_reviewed_at is distinct from old.photo_reviewed_at
       or (new.memory_id is distinct from old.memory_id and new.memory_id is not null) then
      raise exception 'moderation fields are read-only' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

-- ───────────── Reference files: PDF, DOCX or TXT ─────────────
alter table reference_books add column file_type text not null default 'pdf' check (file_type in ('pdf', 'docx', 'txt'));
