-- Reference library: books the platform team uploads so generated activities can be grounded
-- in their content. Admin-only: families never read these tables directly; the server
-- retrieves relevant passages in the system context and sends only those to the model.

create table reference_books (
  id                 uuid primary key default gen_random_uuid(),
  title              text not null check (length(title) between 2 and 200),
  publisher          text,
  age_min            int not null default 3 check (age_min between 1 and 18),
  age_max            int not null default 6 check (age_max between 1 and 18),
  file_key           text not null,
  file_bytes         int not null check (file_bytes > 0),
  page_count         int not null check (page_count > 0),
  -- uploaded → (text layer ok) ready | needs_ocr → processing → ready | failed
  status             text not null default 'uploaded'
                     check (status in ('uploaded', 'needs_ocr', 'processing', 'ready', 'failed')),
  pages_text_layer   int not null default 0,
  pages_ocr          int not null default 0,
  pages_pending      int not null default 0,
  pages_duplicate    int not null default 0,
  chunk_count        int not null default 0,
  ocr_model          text,
  error              text,
  created_by         uuid references users(id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check (age_min <= age_max)
);

-- One row per usable page (text layer or OCR). Kept so an interrupted OCR run resumes
-- without paying for pages that were already transcribed.
create table reference_pages (
  book_id     uuid not null references reference_books(id) on delete cascade,
  page        int not null check (page > 0),
  section     text,
  text        text not null,
  method      text not null check (method in ('text_layer', 'ocr')),
  duplicate_of int,
  primary key (book_id, page)
);

-- Searchable passages. Each passage stays within one page so citations are exact.
create table reference_chunks (
  id        uuid primary key default gen_random_uuid(),
  book_id   uuid not null references reference_books(id) on delete cascade,
  ordinal   int not null,
  page      int not null,
  section   text,
  text      text not null,
  unique (book_id, ordinal)
);
create index reference_chunks_book_idx on reference_chunks(book_id);

alter table reference_books enable row level security;
alter table reference_pages enable row level security;
alter table reference_chunks enable row level security;
create policy reference_books_staff on reference_books for all
  using (app.is_admin() or app.is_system()) with check (app.is_admin() or app.is_system());
create policy reference_pages_staff on reference_pages for all
  using (app.is_admin() or app.is_system()) with check (app.is_admin() or app.is_system());
create policy reference_chunks_staff on reference_chunks for all
  using (app.is_admin() or app.is_system()) with check (app.is_admin() or app.is_system());
