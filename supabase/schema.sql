-- Lavender database tables. Paste this into Supabase > SQL Editor > New query, then press Run.
-- Row Level Security is ON with no policies, so the public "publishable" key can
-- read or write nothing. Only the website's server (with the secret key) can.

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('parent', 'tutor')),
  full_name text not null default '' check (char_length(full_name) <= 80),
  -- Tutors start as 'pending'. Change to 'approved' in the Table Editor to let them teach.
  tutor_status text check (tutor_status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);

-- Profile details filled in on the "My profile" page.
alter table public.profiles add column if not exists whatsapp text check (char_length(whatsapp) <= 20);
alter table public.profiles add column if not exists time_zone text check (char_length(time_zone) <= 64);
alter table public.profiles add column if not exists subjects text[] not null default '{}';
alter table public.profiles add column if not exists grades text[] not null default '{}';
alter table public.profiles add column if not exists bio text check (char_length(bio) <= 600);

create table if not exists public.children (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid not null references public.profiles (id) on delete cascade,
  first_name text not null check (char_length(first_name) between 1 and 40),
  grade text not null check (grade in ('K','1','2','3','4','5','6','7','8','9','10','11','12')),
  created_at timestamptz not null default now()
);

create index if not exists children_parent_idx on public.children (parent_id);

-- Lesson reports for parents. The tutor writes notes, the AI drafts the report,
-- the tutor checks it and sends it. One report per lesson.
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  event_id text not null unique check (char_length(event_id) between 5 and 1024),
  tutor_id uuid references public.profiles (id) on delete set null,
  parent_id uuid references public.profiles (id) on delete cascade,
  child_name text not null check (char_length(child_name) <= 40),
  grade text not null,
  subject text not null,
  lesson_start timestamptz not null,
  is_demo boolean not null default true,
  notes jsonb not null default '{}'::jsonb,
  content jsonb not null default '{}'::jsonb,
  status text not null default 'draft' check (status in ('draft', 'sent')),
  -- Invite link for parents without an account: only a hash of the code is stored.
  claim_hash text unique,
  claim_expires timestamptz,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

create index if not exists reports_parent_idx on public.reports (parent_id);

alter table public.profiles enable row level security;
alter table public.children enable row level security;
alter table public.reports enable row level security;

-- Make sure the public roles cannot touch these tables directly.
revoke all on public.profiles from anon, authenticated;
revoke all on public.children from anon, authenticated;
revoke all on public.reports from anon, authenticated;

-- The website's server (secret key = service_role) needs these. Newer Supabase
-- projects no longer grant them automatically for tables made in the SQL Editor.
grant usage on schema public to service_role;
grant select, insert, update, delete on public.profiles to service_role;
grant select, insert, update, delete on public.children to service_role;
grant select, insert, update, delete on public.reports to service_role;
