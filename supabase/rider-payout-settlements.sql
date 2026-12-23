create table if not exists public.rider_payouts (
 id uuid primary key default gen_random_uuid(),
 trip_id uuid not null unique references public.trips(id) on delete restrict,
 rider_id uuid not null references public.profiles(id) on delete restrict,
 amount_paise integer not null check (amount_paise > 0),
 status text not null default 'pending' check (status in ('pending','paid')),
 paid_at timestamptz,
 payment_reference text check (payment_reference is null or char_length(payment_reference) <= 120),
 admin_note text check (admin_note is null or char_length(admin_note) <= 500),
 recorded_by uuid references public.profiles(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint rider_payout_paid_fields check (
   (status = 'pending' and paid_at is null and recorded_by is null)
   or (status = 'paid' and paid_at is not null and recorded_by is not null)
 )
);
create index if not exists rider_payouts_rider_created_idx on public.rider_payouts(rider_id, created_at desc);
create index if not exists rider_payouts_status_created_idx on public.rider_payouts(status, created_at desc);
alter table public.rider_payouts enable row level security;
revoke all on public.rider_payouts from public, anon, authenticated;
grant all on public.rider_payouts to service_role;
create or replace function public.create_rider_payout_on_trip_completion()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
 if new.status = 'completed' and old.status is distinct from 'completed'
    and new.rider_id is not null and coalesce(new.rider_payout_paise,0) > 0 then
   insert into public.rider_payouts(trip_id,rider_id,amount_paise)
   values(new.id,new.rider_id,new.rider_payout_paise)
   on conflict (trip_id) do nothing;
 end if;
 return new;
end;
$$;
revoke all on function public.create_rider_payout_on_trip_completion() from public, anon, authenticated;
drop trigger if exists trips_create_rider_payout on public.trips;
create trigger trips_create_rider_payout after update of status on public.trips
for each row execute function public.create_rider_payout_on_trip_completion();
insert into public.rider_payouts(trip_id,rider_id,amount_paise)
select id,rider_id,rider_payout_paise from public.trips
where status='completed' and rider_id is not null and coalesce(rider_payout_paise,0)>0
on conflict (trip_id) do nothing;
