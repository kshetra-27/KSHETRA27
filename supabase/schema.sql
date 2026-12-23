-- KSHETRA27 production foundation schema
-- Customer order creation and payment writes will be handled by authenticated server-side functions.
create extension if not exists pgcrypto;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create type public.account_role as enum ('customer','shop_owner','rider','admin');
create type public.order_status as enum ('placed','accepted','packed','assigned','picked_up','in_transit','delivered','cancelled');
create type public.trip_status as enum ('planned','assigned','started','completed','cancelled');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default 'New customer',
  phone text unique,
  role public.account_role not null default 'customer',
  created_at timestamptz not null default now()
);

create table public.shops (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id),
  name text not null,
  area text not null check (area in ('Allagadda','Ahobilam')),
  address text,
  phone text,
  is_active boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  name text not null,
  category text not null,
  unit text not null,
  price_paise integer not null check (price_paise >= 0),
  stock_quantity integer not null default 0 check (stock_quantity >= 0),
  image_url text,
  is_available boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.trips (
  id uuid primary key default gen_random_uuid(),
  rider_id uuid references public.profiles(id),
  origin_area text not null check (origin_area in ('Allagadda','Ahobilam')),
  destination_area text not null check (destination_area in ('Allagadda','Ahobilam')),
  scheduled_at timestamptz,
  status public.trip_status not null default 'planned',
  rider_payout_paise integer check (rider_payout_paise >= 0),
  created_at timestamptz not null default now(),
  constraint trips_different_areas check (origin_area <> destination_area)
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles(id),
  shop_id uuid references public.shops(id),
  trip_id uuid references public.trips(id),
  order_type text not null check (order_type in ('grocery','parcel')),
  status public.order_status not null default 'placed',
  pickup_area text not null check (pickup_area in ('Allagadda','Ahobilam')),
  delivery_area text not null check (delivery_area in ('Allagadda','Ahobilam')),
  delivery_address text not null,
  customer_phone text not null,
  subtotal_paise integer not null default 0 check (subtotal_paise >= 0),
  delivery_fee_paise integer not null default 0 check (delivery_fee_paise >= 0),
  total_paise integer not null default 0 check (total_paise >= 0),
  payment_status text not null default 'pending' check (payment_status in ('pending','paid','failed','refunded','cash_on_delivery')),
  notes text,
  created_at timestamptz not null default now()
);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id),
  item_name text not null,
  unit text not null,
  quantity integer not null check (quantity > 0),
  unit_price_paise integer not null check (unit_price_paise >= 0)
);

create table public.trip_assignments (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  order_id uuid not null unique references public.orders(id) on delete cascade,
  assigned_at timestamptz not null default now()
);

create index shops_owner_idx on public.shops(owner_id);
create index products_shop_idx on public.products(shop_id);
create index trips_rider_idx on public.trips(rider_id, scheduled_at);
create index orders_customer_idx on public.orders(customer_id, created_at desc);
create index orders_shop_idx on public.orders(shop_id, created_at desc);
create index orders_trip_idx on public.orders(trip_id);
create index order_items_order_idx on public.order_items(order_id);
create index trip_assignments_trip_idx on public.trip_assignments(trip_id);

alter table public.profiles enable row level security;
alter table public.shops enable row level security;
alter table public.products enable row level security;
alter table public.trips enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.trip_assignments enable row level security;

-- Profiles: users may read/update their own profile; role changes are server-admin only.
create policy profile_select_self on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
create policy profile_update_self on public.profiles
  for update to authenticated using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

create or replace function private.prevent_self_role_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
     and (select auth.uid()) = old.id
     and new.role is distinct from old.role then
    raise exception 'Account role changes require administrator approval';
  end if;
  return new;
end;
$$;

create trigger profiles_role_guard before update on public.profiles
for each row execute function private.prevent_self_role_change();

-- Auth signup trigger: always assigns the customer role; never trusts user-editable metadata for roles.
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, phone, role)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data->>'full_name',''), 'New customer'),
    new.phone,
    'customer'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function private.handle_new_user() from public, anon, authenticated;
revoke all on function private.prevent_self_role_change() from public, anon, authenticated;

create trigger on_auth_user_created after insert on auth.users
for each row execute function private.handle_new_user();

-- Public catalogue: only active shops and available products.
create policy active_shops_public_read on public.shops
  for select to anon, authenticated using (is_active = true);
create policy owner_read_own_shops on public.shops
  for select to authenticated using (owner_id = (select auth.uid()));
create policy owner_create_shop on public.shops
  for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.role = 'shop_owner'
    )
  );
create policy owner_update_own_shops on public.shops
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy available_products_public_read on public.products
  for select to anon, authenticated using (
    is_available = true and exists (
      select 1 from public.shops s
      where s.id = shop_id and s.is_active = true
    )
  );
create policy owner_manage_products on public.products
  for all to authenticated
  using (
    exists (
      select 1 from public.shops s
      where s.id = shop_id and s.owner_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.shops s
      where s.id = shop_id and s.owner_id = (select auth.uid())
    )
  );

-- Orders are read-only from browser clients for now.
-- Order creation, pricing validation, payment updates and status transitions must use server-side functions.
create policy customer_read_own_orders on public.orders
  for select to authenticated using (customer_id = (select auth.uid()));
create policy shop_owner_read_orders on public.orders
  for select to authenticated using (
    exists (
      select 1 from public.shops s
      where s.id = shop_id and s.owner_id = (select auth.uid())
    )
  );
create policy rider_read_assigned_orders on public.orders
  for select to authenticated using (
    exists (
      select 1 from public.trips t
      where t.id = trip_id and t.rider_id = (select auth.uid())
    )
  );

create policy customer_read_own_order_items on public.order_items
  for select to authenticated using (
    exists (
      select 1 from public.orders o
      where o.id = order_id and o.customer_id = (select auth.uid())
    )
  );
create policy shop_owner_read_order_items on public.order_items
  for select to authenticated using (
    exists (
      select 1 from public.orders o
      join public.shops s on s.id = o.shop_id
      where o.id = order_id and s.owner_id = (select auth.uid())
    )
  );
create policy rider_read_assigned_order_items on public.order_items
  for select to authenticated using (
    exists (
      select 1 from public.orders o
      join public.trips t on t.id = o.trip_id
      where o.id = order_id and t.rider_id = (select auth.uid())
    )
  );

create policy rider_read_own_trips on public.trips
  for select to authenticated using (rider_id = (select auth.uid()));
create policy customer_read_trip_assignments on public.trip_assignments
  for select to authenticated using (
    exists (
      select 1 from public.orders o
      where o.id = order_id and o.customer_id = (select auth.uid())
    )
  );
create policy rider_read_trip_assignments on public.trip_assignments
  for select to authenticated using (
    exists (
      select 1 from public.trips t
      where t.id = trip_id and t.rider_id = (select auth.uid())
    )
  );

-- Explicit minimum table grants; RLS remains the row-level security boundary.
grant usage on schema public to anon, authenticated;
grant select on public.shops, public.products to anon, authenticated;
grant select on public.profiles, public.trips, public.orders, public.order_items, public.trip_assignments to authenticated;
grant update on public.profiles to authenticated;
grant insert, update on public.shops to authenticated;
grant select, insert, update, delete on public.products to authenticated;
