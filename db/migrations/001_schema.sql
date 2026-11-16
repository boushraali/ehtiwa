-- احتواء | Ehtiwa — core schema
-- Every family-owned row carries family_id; isolation is enforced by RLS (002_rls.sql).

create extension if not exists citext;

-- ───────────── Families & accounts ─────────────
create table families (
  id          uuid primary key default gen_random_uuid(),
  -- Public pseudonym shown in the community (e.g. «أسرة نور»). Never a child's name.
  pseudonym   text not null check (char_length(pseudonym) between 2 and 40),
  avatar      text not null default '🌱' check (char_length(avatar) <= 8),
  created_at  timestamptz not null default now()
);

create table family_settings (
  family_id          uuid primary key references families(id) on delete cascade,
  community_enabled  boolean not null default true,
  stories_enabled    boolean not null default true,
  updated_at         timestamptz not null default now()
);

create table users (
  id             uuid primary key default gen_random_uuid(),
  family_id      uuid not null references families(id) on delete cascade,
  email          citext not null unique,
  password_hash  text not null,
  display_name   text not null check (char_length(display_name) between 1 and 60),
  role           text not null default 'parent' check (role in ('parent', 'admin')),
  created_at     timestamptz not null default now(),
  last_login_at  timestamptz
);
create index users_family_idx on users(family_id);

create table sessions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id) on delete cascade,
  token_hash  bytea not null unique,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null
);
create index sessions_user_idx on sessions(user_id);

-- ───────────── Children ─────────────
create table children (
  id           uuid primary key default gen_random_uuid(),
  family_id    uuid not null references families(id) on delete cascade,
  -- A nickname for the family's own UI. Never sent to AI providers or shown publicly.
  nickname     text not null check (char_length(nickname) between 1 and 30),
  birth_year   int not null check (birth_year between 2005 and 2100),
  birth_month  int check (birth_month between 1 and 12),
  interests    text[] not null default '{}',
  avatar       text not null default '🧒' check (char_length(avatar) <= 8),
  created_at   timestamptz not null default now()
);
create index children_family_idx on children(family_id);

-- ───────────── Activities ─────────────
create table activities (
  id                uuid primary key default gen_random_uuid(),
  family_id         uuid references families(id) on delete cascade,   -- null = shared library
  source            text not null check (source in ('library', 'generated', 'custom')),
  slug              text unique,
  activity_type     text not null,
  title             text not null,
  age_min           int not null,
  age_max           int not null,
  difficulty        text not null check (difficulty in ('easy', 'medium', 'advanced')),
  duration_minutes  int not null check (duration_minutes between 1 and 240),
  location          text not null check (location in ('indoor', 'outdoor', 'either')),
  interests         text[] not null default '{}',
  content           jsonb not null,
  ai_provider       text,
  ai_model          text,
  saved             boolean not null default false,
  created_at        timestamptz not null default now(),
  check ((source = 'library') = (family_id is null))
);
create index activities_family_idx on activities(family_id, created_at desc);
create index activities_library_idx on activities(activity_type) where family_id is null;

create table activity_runs (
  id              uuid primary key default gen_random_uuid(),
  family_id       uuid not null references families(id) on delete cascade,
  activity_id     uuid references activities(id) on delete set null,
  -- Snapshot so history survives deleting a generated activity.
  activity_title  text not null,
  activity_type   text not null,
  status          text not null default 'in_progress' check (status in ('in_progress', 'completed', 'cancelled')),
  started_at      timestamptz not null default now(),
  completed_at    timestamptz
);
create index runs_family_idx on activity_runs(family_id, started_at desc);

create table run_children (
  run_id     uuid not null references activity_runs(id) on delete cascade,
  child_id   uuid not null references children(id) on delete cascade,
  family_id  uuid not null references families(id) on delete cascade,
  primary key (run_id, child_id)
);

create table survey_responses (
  run_id         uuid primary key references activity_runs(id) on delete cascade,
  family_id      uuid not null references families(id) on delete cascade,
  duration       text check (duration in ('lt15', '15_30', '30_60', 'gt60')),
  feeling        text check (feeling in ('happy', 'excited', 'calm', 'tired', 'not_enjoyed', 'other')),
  engagement     text check (engagement in ('high', 'medium', 'low')),
  participation  text check (participation in ('full', 'partial', 'encouraged', 'none')),
  note           text check (char_length(note) <= 500),
  created_at     timestamptz not null default now()
);
create index survey_family_idx on survey_responses(family_id);

-- ───────────── Memories (private by default) ─────────────
create table memories (
  id           uuid primary key default gen_random_uuid(),
  family_id    uuid not null references families(id) on delete cascade,
  run_id       uuid unique references activity_runs(id) on delete cascade,
  caption      text check (char_length(caption) <= 500),
  photo_key    text,
  archived     boolean not null default false,
  story_until  timestamptz,
  created_at   timestamptz not null default now()
);
create index memories_family_idx on memories(family_id, created_at desc);

-- ───────────── Points (one award per completed run) ─────────────
create table points_ledger (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null references families(id) on delete cascade,
  run_id      uuid unique references activity_runs(id) on delete set null,
  points      int not null check (points > 0),
  reason      text not null default 'activity_completed',
  created_at  timestamptz not null default now()
);
create index points_family_idx on points_ledger(family_id);

-- ───────────── Community ─────────────
create table posts (
  id                    uuid primary key default gen_random_uuid(),
  family_id             uuid not null references families(id) on delete cascade,
  run_id                uuid references activity_runs(id) on delete set null,
  memory_id             uuid references memories(id) on delete set null,
  caption               text not null check (char_length(caption) between 1 and 500),
  activity_type         text,
  age_band              text check (age_band in ('2-4', '5-7', '8-10', '11-14')),
  duration_bucket       text check (duration_bucket in ('lt15', '15_30', '30_60', 'gt60')),
  include_photo         boolean not null default false,
  photo_status          text not null default 'none' check (photo_status in ('none', 'pending_human', 'approved', 'rejected')),
  text_status           text not null default 'pending_review' check (text_status in ('pending_review', 'approved', 'needs_review', 'rejected')),
  hidden_by_report      boolean not null default false,
  hidden_by_admin       boolean not null default false,
  moderation_attempts   int not null default 0,
  consent_confirmed_at  timestamptz not null,
  created_at            timestamptz not null default now(),
  published_at          timestamptz
);
create index posts_feed_idx on posts(published_at desc) where text_status = 'approved';
create index posts_family_idx on posts(family_id, created_at desc);
create index posts_queue_idx on posts(text_status, photo_status);

create table comments (
  id                   uuid primary key default gen_random_uuid(),
  post_id              uuid not null references posts(id) on delete cascade,
  family_id            uuid not null references families(id) on delete cascade,
  body                 text not null check (char_length(body) between 1 and 300),
  text_status          text not null default 'pending_review' check (text_status in ('pending_review', 'approved', 'needs_review', 'rejected')),
  hidden_by_report     boolean not null default false,
  hidden_by_admin      boolean not null default false,
  moderation_attempts  int not null default 0,
  created_at           timestamptz not null default now()
);
create index comments_post_idx on comments(post_id, created_at);

create table post_likes (
  post_id     uuid not null references posts(id) on delete cascade,
  family_id   uuid not null references families(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (post_id, family_id)
);

create table follows (
  follower_id  uuid not null references families(id) on delete cascade,
  followed_id  uuid not null references families(id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (follower_id, followed_id),
  check (follower_id <> followed_id)
);

create table blocks (
  family_id          uuid not null references families(id) on delete cascade,
  blocked_family_id  uuid not null references families(id) on delete cascade,
  created_at         timestamptz not null default now(),
  primary key (family_id, blocked_family_id),
  check (family_id <> blocked_family_id)
);

-- ───────────── Safety: reports & moderation log ─────────────
create table reports (
  id                  uuid primary key default gen_random_uuid(),
  reporter_family_id  uuid references families(id) on delete set null,
  target_type         text not null check (target_type in ('post', 'comment')),
  target_id           uuid not null,
  reason              text not null check (reason in ('personal_info', 'bullying', 'inappropriate', 'photo_without_consent', 'other')),
  details             text check (char_length(details) <= 500),
  child_safety        boolean not null default false,
  status              text not null default 'open' check (status in ('open', 'resolved')),
  decision            text check (decision in ('upheld', 'dismissed')),
  action_taken        text,
  reviewer_note       text check (char_length(reviewer_note) <= 1000),
  reviewed_by         uuid references users(id) on delete set null,
  reviewed_at         timestamptz,
  created_at          timestamptz not null default now()
);
create index reports_open_idx on reports(status, created_at);

-- Minimal audit trail: no content is copied here, only status transitions.
create table moderation_log (
  id                  uuid primary key default gen_random_uuid(),
  target_type         text not null check (target_type in ('post', 'comment', 'photo', 'report')),
  target_id           uuid not null,
  actor               text not null check (actor in ('auto', 'human')),
  actor_user_id       uuid references users(id) on delete set null,
  from_status         text,
  to_status           text,
  action              text not null,
  flagged_categories  text[] not null default '{}',
  created_at          timestamptz not null default now()
);
create index moderation_log_target_idx on moderation_log(target_type, target_id);

-- ───────────── Monthly reports (AI wording cache) ─────────────
create table monthly_reports (
  id            uuid primary key default gen_random_uuid(),
  family_id     uuid not null references families(id) on delete cascade,
  month         date not null,
  child_id      uuid references children(id) on delete cascade,
  metrics_hash  text not null,
  summary       jsonb not null,
  ai_model      text not null,
  created_at    timestamptz not null default now()
);
create unique index monthly_reports_unique on monthly_reports(family_id, month, coalesce(child_id, '00000000-0000-0000-0000-000000000000'::uuid));
