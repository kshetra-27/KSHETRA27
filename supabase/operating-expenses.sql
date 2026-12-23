create table if not exists public.operating_expenses (
 id uuid primary key default gen_random_uuid(),
 expense_date date not null default (now() at time zone 'Asia/Kolkata')::date,
 category text not null check (category in ('fuel','maintenance','other')),
 amount_paise integer not null check (amount_paise > 0),
 note text not null check (char_length(note) between 2 and 300),
 created_by uuid not null references public.profiles(id),
 created_at timestamptz not null default now()
);
create index if not exists operating_expenses_expense_date_idx on public.operating_expenses(expense_date desc);
alter table public.operating_expenses enable row level security;
revoke all on public.operating_expenses from anon, authenticated;
grant all on public.operating_expenses to service_role;
