-- Customer ratings for completed KSHETRA27 deliveries.
create table if not exists public.delivery_ratings (
 id uuid primary key default gen_random_uuid(),
 order_id uuid unique references public.orders(id) on delete set null,
 parcel_id uuid unique references public.parcel_requests(id) on delete set null,
 customer_id uuid not null references public.profiles(id),
 rider_id uuid not null references public.profiles(id),
 trip_id uuid not null references public.trips(id),
 rider_rating smallint not null check (rider_rating between 1 and 5),
 service_rating smallint not null check (service_rating between 1 and 5),
 feedback text check (feedback is null or length(feedback)<=500),
 created_at timestamptz not null default now(),
 constraint delivery_rating_one_booking check ((order_id is not null)::int + (parcel_id is not null)::int = 1)
);
create index if not exists delivery_ratings_rider_idx on public.delivery_ratings(rider_id,created_at desc);
create index if not exists delivery_ratings_customer_idx on public.delivery_ratings(customer_id,created_at desc);
alter table public.delivery_ratings enable row level security;
revoke all on public.delivery_ratings from anon,authenticated;
grant select on public.delivery_ratings to authenticated;
drop policy if exists delivery_rating_customer_read on public.delivery_ratings;
create policy delivery_rating_customer_read on public.delivery_ratings for select to authenticated using (customer_id=(select auth.uid()));
-- Writes are accepted only by the customer-delivery-rating Edge Function after checking the immutable delivery proof.
