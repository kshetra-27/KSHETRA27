-- KSHETRA27 initial Supabase schema
-- Apply only after connecting the project's Supabase backend.
create extension if not exists pgcrypto;

create type public.account_role as enum ('customer','shop_owner','rider','admin');
create type public.order_status as enum ('placed','accepted','packed','assigned','picked_up','in_transit','delivered','cancelled');
create type public.trip_status as enum ('planned','assigned','started','completed','cancelled');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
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
  created_at timestamptz not null default now()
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

create index products_shop_idx on public.products(shop_id);
create index orders_customer_idx on public.orders(customer_id, created_at desc);
create index orders_status_idx on public.orders(status);
create index trips_rider_idx on public.trips(rider_id, scheduled_at);

alter table public.profiles enable row level security;
alter table public.shops enable row level security;
alter table public.products enable row level security;
alter table public.trips enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.trip_assignments enable row level security;

-- Profiles: users can view/update their own profile.
create policy "profile_select_self" on public.profiles for select using (auth.uid() = id);
create policy "profile_update_self" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);

-- Prevent users from changing their own role through the public API.
create or replace function public.prevent_self_role_change()
returns trigger language plpgsql security definer set search_path = public as $
begin
  if auth.uid() is not null and auth.uid() = old.id and new.role <> old.role then
    raise exception 'Account role changes require administrator approval';
  end if;
  return new;
end;
$;
create trigger profiles_role_guard before update on public.profiles
for each row execute function public.prevent_self_role_change();

-- Create a customer profile automatically at sign-up. Role is never read from user metadata.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $
begin
  insert into public.profiles (id, full_name, phone, role)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name','New customer'),
          new.phone, 'customer')
  on conflict (id) do nothing;
  return new;
end;
$;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- Public catalogue shows only active shops and available products.
create policy "active_shops_public_read" on public.shops for select using (is_active = true);
create policy "available_products_public_read" on public.products for select using (
  is_available = true and exists (select 1 from public.shops s where s.id = shop_id and s.is_active = true)
);

-- Shop owners manage only shops they own and products in those shops.
create policy "owner_read_own_shops" on public.shops for select using (owner_id = auth.uid());
create policy "owner_update_own_shops" on public.shops for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "owner_manage_products" on public.products for all using (
  exists (select 1 from public.shops s where s.id = shop_id and s.owner_id = auth.uid())
) with check (
  exists (select 1 from public.shops s where s.id = shop_id and s.owner_id = auth.uid())
);

-- Customers can create orders and read their own orders/items.
create policy "customer_create_orders" on public.orders for insert with check (customer_id = auth.uid());
create policy "customer_read_own_orders" on public.orders for select using (customer_id = auth.uid());
create policy "customer_read_own_order_items" on public.order_items for select using (
  exists (select 1 from public.orders o where o.id = order_id and o.customer_id = auth.uid())
);
create policy "customer_create_order_items" on public.order_items for insert with check (
  exists (select 1 from public.orders o where o.id = order_id and o.customer_id = auth.uid())
);

-- Riders can read their assigned trips and the orders attached to them.
create policy "rider_read_own_trips" on public.trips for select using (rider_id = auth.uid());
create policy "rider_read_assigned_orders" on public.orders for select using (
  exists (select 1 from public.trips t where t.id = trip_id and t.rider_id = auth.uid())
);

-- Admin privileges are intentionally assigned server-side; do not expose a service key in the website.
