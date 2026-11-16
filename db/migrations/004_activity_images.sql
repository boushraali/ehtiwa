-- AI-generated visuals for activities: coloring pages and blocks reference images.
-- Private to the family that generated them (works for library activities too).

create table activity_images (
  id            uuid primary key default gen_random_uuid(),
  family_id     uuid not null references families(id) on delete cascade,
  activity_id   uuid not null references activities(id) on delete cascade,
  kind          text not null check (kind in ('coloring', 'blocks')),
  storage_key   text not null,
  mime          text not null check (mime in ('image/png', 'image/webp')),
  width         int not null,
  height        int not null,
  bytes         int not null check (bytes > 0 and bytes <= 15 * 1024 * 1024),
  provider      text not null,
  model         text not null,
  created_at    timestamptz not null default now(),
  unique (family_id, activity_id)
);
create index activity_images_family_idx on activity_images(family_id);

alter table activity_images enable row level security;
create policy activity_images_own on activity_images for all
  using (family_id = app.family_id()) with check (family_id = app.family_id());

-- One row per billed image request (successful or not), for the per-family daily cap. No content stored.
create table image_generation_log (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null references families(id) on delete cascade,
  created_at  timestamptz not null default now()
);
create index image_generation_log_idx on image_generation_log(family_id, created_at desc);
alter table image_generation_log enable row level security;
create policy image_generation_log_own on image_generation_log for all
  using (family_id = app.family_id()) with check (family_id = app.family_id());
