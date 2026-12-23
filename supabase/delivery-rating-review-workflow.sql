-- Internal admin workflow for investigating and resolving customer delivery feedback.
create table if not exists public.delivery_rating_reviews (
  id uuid primary key default gen_random_uuid(),
  rating_id uuid not null unique references public.delivery_ratings(id) on delete cascade,
  status text not null default 'open' check (status in ('open','in_progress','resolved','dismissed')),
  admin_response text,
  resolution_note text,
  admin_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint delivery_rating_reviews_response_length check (admin_response is null or char_length(admin_response) <= 1000),
  constraint delivery_rating_reviews_resolution_length check (resolution_note is null or char_length(resolution_note) <= 2000)
);
create index if not exists delivery_rating_reviews_status_updated_idx
  on public.delivery_rating_reviews(status, updated_at desc);
alter table public.delivery_rating_reviews enable row level security;
revoke all on public.delivery_rating_reviews from anon, authenticated;
grant all on public.delivery_rating_reviews to service_role;
